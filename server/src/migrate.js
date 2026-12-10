import fs from 'node:fs';
import path from 'node:path';
import { query, ensureSchema } from './mysql.js';
import { DATA_DIR, toJson, upsertUsers, upsertGuides } from './db.js';

const DB_FILE = path.join(DATA_DIR, 'db.json');
if (!fs.existsSync(DB_FILE)) {
  console.log(`未找到旧数据文件 ${DB_FILE}，跳过迁移。`);
  process.exit(0);
}

const old = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
await ensureSchema();

if (old.users?.length) {
  await upsertUsers(old.users);
  console.log(`[migrate] 用户 ${old.users.length} 条`);
}

if (old.guides?.length) {
  await upsertGuides(old.guides);
  console.log(`[migrate] 攻略 ${old.guides.length} 篇`);
}

let sessionCount = 0;
for (const [token, session] of Object.entries(old.sessions || {})) {
  await query(
    `INSERT INTO sessions (token, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE user_id=VALUES(user_id), expires_at=VALUES(expires_at)`,
    [token, session.userId, Number(session.expiresAt) || 0, new Date().toISOString()],
  );
  sessionCount += 1;
}
if (sessionCount) console.log(`[migrate] 会话 ${sessionCount} 条`);

let conversationCount = 0;
let messageCount = 0;
for (const conv of old.conversations || []) {
  const [a, b] = conv.members || [];
  if (!a || !b) continue;
  await query(
    `INSERT INTO conversations (id, member_a, member_b, created_at) VALUES (?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE created_at=VALUES(created_at)`,
    [conv.id, a, b, conv.createdAt || new Date().toISOString()],
  );
  conversationCount += 1;

  for (const m of conv.messages || []) {
    await query(
      `INSERT INTO messages (id, conversation_id, sender_id, text, audio, image, sticker, read_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         sender_id=VALUES(sender_id), text=VALUES(text), audio=VALUES(audio),
         image=VALUES(image), sticker=VALUES(sticker), read_by=VALUES(read_by),
         created_at=VALUES(created_at)`,
      [
        m.id,
        conv.id,
        m.senderId,
        m.text || '',
        m.audio ? toJson(m.audio, null) : null,
        m.image ? toJson(m.image, null) : null,
        m.sticker || null,
        toJson(m.readBy || [], '[]'),
        m.createdAt || new Date().toISOString(),
      ],
    );
    messageCount += 1;
  }
}
if (conversationCount) console.log(`[migrate] 私信会话 ${conversationCount} 个 / 消息 ${messageCount} 条`);

let aiChatCount = 0;
for (const chat of old.aiChats || []) {
  await query(
    `INSERT INTO ai_chats (id, user_id, title, messages, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       title=VALUES(title), messages=VALUES(messages), updated_at=VALUES(updated_at)`,
    [
      chat.id,
      chat.userId,
      chat.title || '新对话',
      toJson(chat.messages || [], '[]'),
      chat.createdAt || new Date().toISOString(),
      chat.updatedAt || chat.createdAt || new Date().toISOString(),
    ],
  );
  aiChatCount += 1;
}
if (aiChatCount) console.log(`[migrate] AI 对话 ${aiChatCount} 个`);

let statCount = 0;
for (const [key, value] of Object.entries(old.stats || {})) {
  await query(
    `INSERT INTO app_stats (stat_key, value) VALUES (?, ?)
     ON DUPLICATE KEY UPDATE value=VALUES(value)`,
    [key, toJson(value, '{}')],
  );
  statCount += 1;
}
if (statCount) console.log(`[migrate] 统计 ${statCount} 项`);

console.log('\n迁移完成。原 db.json 未修改，可继续保留作为备份。');
process.exit(0);
