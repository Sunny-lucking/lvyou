import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './config.js';
import { query, transaction } from './mysql.js';

export const DATA_DIR = path.join(ROOT, 'server', 'data');
export const UPLOAD_DIR = path.join(ROOT, 'server', 'uploads');

export function ensureDirs() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  const keep = path.join(UPLOAD_DIR, '.gitkeep');
  if (!fs.existsSync(keep)) fs.writeFileSync(keep, '');
}

export function newId(prefix = 'g') {
  const time = Date.now().toString(36);
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${time}${rand}`;
}

/** JSON 列统一在这里序列化和反序列化 */
export function toJson(value, fallback = []) {
  return JSON.stringify(value ?? fallback);
}

export function fromJson(value, fallback = null) {
  if (value === null || value === undefined) return fallback;
  if (typeof value === 'object') return value;
  try {
    const parsed = JSON.parse(value);
    return parsed === null ? fallback : parsed;
  } catch {
    return fallback;
  }
}

/* ------------------------------------------------------------------ *
 * 行 <-> 业务对象映射：对外仍然保持原 JSON 数据的字段结构
 * ------------------------------------------------------------------ */

export function userFromRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    email: row.email ?? null,
    phone: row.phone ?? null,
    name: row.name,
    avatarColor: row.avatar_color,
    avatar: row.avatar || null,
    bio: row.bio || '',
    system: Boolean(row.is_system),
    favorites: fromJson(row.favorites, []),
    following: fromJson(row.following, []),
    createdAt: row.created_at,
  };
}

export function guideFromRow(row) {
  if (!row) return null;
  const images = fromJson(row.images, []);
  return {
    id: row.id,
    title: row.title,
    excerpt: row.excerpt || '',
    content: row.content || '',
    city: row.city,
    scene: row.scene,
    // 没有单独设置封面时，用图集第一张兜底
    cover: row.cover || images[0] || null,
    images,
    tags: fromJson(row.tags, []),
    budget: row.budget || '',
    bestSeason: row.best_season || '',
    duration: row.duration || '',
    author: fromJson(row.author, null),
    authorId: row.author_id || null,
    stats: fromJson(row.stats, { likes: 0, collects: 0, views: 0 }),
    route: fromJson(row.route, null),
    status: row.status,
    sourceUrl: row.source_url || null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function messageFromRow(row) {
  return {
    id: row.id,
    senderId: row.sender_id,
    text: row.text || '',
    ...(row.audio ? { audio: fromJson(row.audio, null) } : {}),
    ...(row.image ? { image: fromJson(row.image, null) } : {}),
    ...(row.sticker ? { sticker: row.sticker } : {}),
    createdAt: row.created_at,
    readBy: fromJson(row.read_by, []),
  };
}

function conversationFromRow(row, messages = []) {
  return {
    id: row.id,
    members: [row.member_a, row.member_b],
    messages,
    createdAt: row.created_at,
  };
}

function aiChatFromRow(row) {
  return {
    id: row.id,
    userId: row.user_id,
    title: row.title,
    messages: fromJson(row.messages, []),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/* ------------------------------------------------------------------ *
 * 读取：一次性加载各表，组装成与原 db.json 相同的快照结构
 * ------------------------------------------------------------------ */

export async function loadSnapshot() {
  const [guideRows, userRows, sessionRows, convRows, messageRows, aiRows, statRows] =
    await Promise.all([
      query('SELECT * FROM guides ORDER BY created_at DESC'),
      query('SELECT * FROM users ORDER BY created_at ASC'),
      query('SELECT token, user_id, expires_at FROM sessions'),
      query('SELECT * FROM conversations'),
      query('SELECT * FROM messages ORDER BY conversation_id, seq'),
      query('SELECT * FROM ai_chats ORDER BY created_at DESC'),
      query('SELECT stat_key, value FROM app_stats'),
    ]);

  const messagesByConversation = new Map();
  for (const row of messageRows) {
    if (!messagesByConversation.has(row.conversation_id)) messagesByConversation.set(row.conversation_id, []);
    messagesByConversation.get(row.conversation_id).push(messageFromRow(row));
  }

  const sessions = {};
  for (const row of sessionRows) {
    sessions[row.token] = { userId: row.user_id, expiresAt: Number(row.expires_at) };
  }

  const stats = {};
  for (const row of statRows) stats[row.stat_key] = fromJson(row.value, {});

  return {
    version: 1,
    guides: guideRows.map(guideFromRow),
    users: userRows.map(userFromRow),
    sessions,
    conversations: convRows.map((row) =>
      conversationFromRow(row, messagesByConversation.get(row.id) || []),
    ),
    aiChats: aiRows.map(aiChatFromRow),
    stats,
  };
}

/** 兼容原来的读取入口；现在返回 Promise，调用方需要 await */
export async function readDb() {
  return loadSnapshot();
}

export async function countGuides() {
  const rows = await query('SELECT COUNT(*) AS n FROM guides');
  return Number(rows[0]?.n || 0);
}

/* ------------------------------------------------------------------ *
 * 攻略
 * ------------------------------------------------------------------ */

const GUIDE_COLUMNS = [
  'id',
  'title',
  'excerpt',
  'content',
  'city',
  'scene',
  'cover',
  'images',
  'tags',
  'budget',
  'best_season',
  'duration',
  'author_id',
  'author',
  'stats',
  'route',
  'status',
  'source_url',
  'created_at',
  'updated_at',
];

function guideValues(g) {
  return [
    g.id,
    g.title || '',
    g.excerpt || '',
    g.content || '',
    g.city || '未标注',
    g.scene || 'city',
    g.cover || (Array.isArray(g.images) ? g.images[0] : null) || null,
    toJson(g.images || [], '[]'),
    toJson(g.tags || [], '[]'),
    g.budget || '',
    g.bestSeason || '',
    g.duration || '',
    g.author?.id || g.authorId || null,
    g.author ? toJson(g.author, null) : null,
    toJson(g.stats || { likes: 0, collects: 0, views: 0 }, '{}'),
    g.route ? toJson(g.route, null) : null,
    g.status || 'published',
    g.sourceUrl || null,
    g.createdAt || new Date().toISOString(),
    g.updatedAt || g.createdAt || new Date().toISOString(),
  ];
}

const GUIDE_UPDATES = GUIDE_COLUMNS.filter((c) => c !== 'id')
  .map((c) => `\`${c}\`=VALUES(\`${c}\`)`)
  .join(', ');

export async function upsertGuides(guides) {
  if (!guides.length) return;
  const sql = `INSERT INTO guides (${GUIDE_COLUMNS.map((c) => `\`${c}\``).join(',')}) VALUES (${GUIDE_COLUMNS.map(() => '?').join(',')}) ON DUPLICATE KEY UPDATE ${GUIDE_UPDATES}`;
  for (const guide of guides) await query(sql, guideValues(guide));
}

export async function insertGuide(guide) {
  await upsertGuides([guide]);
  return guide;
}

export async function getGuide(id) {
  const rows = await query('SELECT * FROM guides WHERE id=? LIMIT 1', [id]);
  return guideFromRow(rows[0]);
}

export async function deleteGuide(id) {
  const result = await query('DELETE FROM guides WHERE id=?', [id]);
  return result.affectedRows > 0;
}

export async function deleteGuidesByIds(ids) {
  if (!ids.length) return 0;
  const placeholders = ids.map(() => '?').join(',');
  const result = await query(`DELETE FROM guides WHERE id IN (${placeholders})`, ids);
  return result.affectedRows;
}

export async function getGuideIdsByPrefix(prefix) {
  const rows = await query('SELECT id FROM guides WHERE id LIKE ?', [`${prefix}%`]);
  return rows.map((r) => r.id);
}

export async function updateGuideStats(id, patch) {
  const guide = await getGuide(id);
  if (!guide) return null;
  const stats = { ...(guide.stats || {}), ...patch };
  await query('UPDATE guides SET stats=? WHERE id=?', [toJson(stats, '{}'), id]);
  return stats;
}

/* ------------------------------------------------------------------ *
 * 用户
 * ------------------------------------------------------------------ */

const USER_COLUMNS = [
  'id',
  'email',
  'phone',
  'name',
  'avatar_color',
  'avatar',
  'bio',
  'is_system',
  'favorites',
  'following',
  'created_at',
];

const USER_UPDATES = USER_COLUMNS.filter((c) => c !== 'id')
  .map((c) => `\`${c}\`=VALUES(\`${c}\`)`)
  .join(', ');

function userValues(u) {
  return [
    u.id,
    u.email ?? null,
    u.phone ?? null,
    u.name || '',
    u.avatarColor ?? null,
    u.avatar ?? null,
    u.bio || '',
    u.system ? 1 : 0,
    toJson(u.favorites || [], '[]'),
    toJson(u.following || [], '[]'),
    u.createdAt || new Date().toISOString(),
  ];
}

export async function upsertUsers(users) {
  if (!users.length) return;
  const sql = `INSERT INTO users (${USER_COLUMNS.map((c) => `\`${c}\``).join(',')}) VALUES (${USER_COLUMNS.map(() => '?').join(',')}) ON DUPLICATE KEY UPDATE ${USER_UPDATES}`;
  for (const user of users) await query(sql, userValues(user));
}

export async function getUserById(id) {
  const rows = await query('SELECT * FROM users WHERE id=? LIMIT 1', [id]);
  return userFromRow(rows[0]);
}

export async function getUserByEmail(email) {
  if (!email) return null;
  const rows = await query('SELECT * FROM users WHERE email=? LIMIT 1', [email]);
  return userFromRow(rows[0]);
}

export async function getUserByPhone(phone) {
  if (!phone) return null;
  const rows = await query('SELECT * FROM users WHERE phone=? LIMIT 1', [phone]);
  return userFromRow(rows[0]);
}

export async function getUsers() {
  const rows = await query('SELECT * FROM users ORDER BY created_at ASC');
  return rows.map(userFromRow);
}

const USER_PATCH_COLUMNS = {
  name: 'name',
  bio: 'bio',
  avatar: 'avatar',
  avatarColor: 'avatar_color',
  email: 'email',
  phone: 'phone',
  system: 'is_system',
  favorites: 'favorites',
  following: 'following',
};

export async function updateUser(id, patch) {
  const entries = Object.entries(patch).filter(([key]) => USER_PATCH_COLUMNS[key]);
  if (!entries.length) return getUserById(id);
  const sets = entries.map(([key]) => `\`${USER_PATCH_COLUMNS[key]}\`=?`);
  const values = entries.map(([key, value]) => {
    if (key === 'favorites' || key === 'following') return toJson(value || [], '[]');
    if (key === 'system') return value ? 1 : 0;
    return value;
  });
  await query(`UPDATE users SET ${sets.join(', ')} WHERE id=?`, [...values, id]);
  return getUserById(id);
}

export async function toggleFavorite(userId, guideId, on) {
  return transaction(async (conn) => {
    const [rows] = await conn.execute('SELECT favorites FROM users WHERE id=? LIMIT 1', [userId]);
    if (!rows.length) return null;
    const favorites = fromJson(rows[0].favorites, []);
    const i = favorites.indexOf(guideId);
    if (on && i < 0) favorites.unshift(guideId);
    if (!on && i >= 0) favorites.splice(i, 1);
    await conn.execute('UPDATE users SET favorites=? WHERE id=?', [toJson(favorites, '[]'), userId]);
    return favorites;
  });
}

export async function toggleFollow(userId, targetId, on) {
  return transaction(async (conn) => {
    const [rows] = await conn.execute('SELECT following FROM users WHERE id=? LIMIT 1', [userId]);
    const [targets] = await conn.execute('SELECT id FROM users WHERE id=? LIMIT 1', [targetId]);
    if (!rows.length || !targets.length) return null;

    const following = fromJson(rows[0].following, []);
    const i = following.indexOf(targetId);
    if (on && i < 0) following.unshift(targetId);
    if (!on && i >= 0) following.splice(i, 1);
    await conn.execute('UPDATE users SET following=? WHERE id=?', [toJson(following, '[]'), userId]);

    const [followers] = await conn.execute(
      'SELECT COUNT(*) AS n FROM users WHERE JSON_CONTAINS(following, ?)',
      [JSON.stringify(targetId)],
    );
    return {
      isFollowing: following.includes(targetId),
      followers: Number(followers[0]?.n || 0),
      following: following.length,
    };
  });
}

export async function followersOf(userId) {
  const rows = await query(
    'SELECT * FROM users WHERE JSON_CONTAINS(following, ?) ORDER BY created_at ASC',
    [JSON.stringify(userId)],
  );
  return rows.map(userFromRow);
}

/* ------------------------------------------------------------------ *
 * 登录会话
 * ------------------------------------------------------------------ */

export async function getSession(token) {
  const rows = await query('SELECT token, user_id, expires_at FROM sessions WHERE token=? LIMIT 1', [token]);
  if (!rows.length) return null;
  return { token: rows[0].token, userId: rows[0].user_id, expiresAt: Number(rows[0].expires_at) };
}

export async function insertSession(token, userId, expiresAt) {
  await query('INSERT INTO sessions (token, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)', [
    token,
    userId,
    expiresAt,
    new Date().toISOString(),
  ]);
  return token;
}

export async function deleteSession(token) {
  if (!token) return;
  await query('DELETE FROM sessions WHERE token=?', [token]);
}

/* ------------------------------------------------------------------ *
 * 私信
 * ------------------------------------------------------------------ */

function pairOf(a, b) {
  return a < b ? [a, b] : [b, a];
}

export async function getConversation(id) {
  const rows = await query('SELECT * FROM conversations WHERE id=? LIMIT 1', [id]);
  if (!rows.length) return null;
  const messages = await query('SELECT * FROM messages WHERE conversation_id=? ORDER BY seq', [id]);
  return conversationFromRow(rows[0], messages.map(messageFromRow));
}

export async function getOrCreateConversation(userId, targetId, now = new Date().toISOString()) {
  const [a, b] = pairOf(userId, targetId);
  return transaction(async (conn) => {
    const [existing] = await conn.execute(
      'SELECT * FROM conversations WHERE member_a=? AND member_b=? LIMIT 1',
      [a, b],
    );
    if (existing.length) {
      await conn.execute(
        'UPDATE messages SET read_by=? WHERE conversation_id=? AND sender_id<>? AND NOT JSON_CONTAINS(read_by, ?)',
        [toJson([userId], '[]'), existing[0].id, userId, JSON.stringify(userId)],
      );
      return conversationFromRow(existing[0]);
    }

    const id = newId('c');
    await conn.execute(
      'INSERT INTO conversations (id, member_a, member_b, created_at) VALUES (?, ?, ?, ?)',
      [id, a, b, now],
    );
    return conversationFromRow({ id, member_a: a, member_b: b, created_at: now });
  });
}

export async function markConversationRead(conversationId, userId) {
  await query(
    'UPDATE messages SET read_by=JSON_ARRAY_APPEND(read_by, "$", ?) WHERE conversation_id=? AND sender_id<>? AND NOT JSON_CONTAINS(read_by, ?)',
    [userId, conversationId, userId, JSON.stringify(userId)],
  );
}

export async function insertMessage(conversationId, message, maxMessages) {
  return transaction(async (conn) => {
    const [convs] = await conn.execute(
      'SELECT member_a, member_b FROM conversations WHERE id=? LIMIT 1',
      [conversationId],
    );
    if (!convs.length) return null;

    await conn.execute(
      `INSERT INTO messages (id, conversation_id, sender_id, text, audio, image, sticker, read_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        message.id,
        conversationId,
        message.senderId,
        message.text || '',
        message.audio ? toJson(message.audio, null) : null,
        message.image ? toJson(message.image, null) : null,
        message.sticker || null,
        toJson(message.readBy || [], '[]'),
        message.createdAt,
      ],
    );

    await conn.execute(
      `DELETE m FROM messages m
       LEFT JOIN (SELECT seq FROM messages WHERE conversation_id=? ORDER BY seq DESC LIMIT ?) keep
         ON keep.seq = m.seq
       WHERE m.conversation_id=? AND keep.seq IS NULL`,
      [conversationId, maxMessages, conversationId],
    );

    return message;
  });
}

/* ------------------------------------------------------------------ *
 * 攻略评论（文字 + 图片）
 * ------------------------------------------------------------------ */

function commentFromRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    guideId: row.guide_id || null,
    attractionId: row.attraction_id || null,
    userId: row.user_id,
    text: row.text || '',
    images: fromJson(row.images, []),
    parentId: row.parent_id || null,
    replyToUserId: row.reply_to_user_id || null,
    createdAt: row.created_at,
  };
}

export async function getCommentsByGuide(guideId) {
  const rows = await query(
    'SELECT * FROM comments WHERE guide_id=? ORDER BY created_at DESC, id DESC',
    [guideId],
  );
  return rows.map(commentFromRow);
}

export async function getCommentsByAttraction(attractionId) {
  const rows = await query(
    'SELECT * FROM comments WHERE attraction_id=? ORDER BY created_at DESC, id DESC',
    [attractionId],
  );
  return rows.map(commentFromRow);
}

export async function attractionExists(id) {
  const rows = await query('SELECT id FROM attractions WHERE id=? LIMIT 1', [id]);
  return rows.length > 0;
}

export async function getComment(id) {
  const rows = await query('SELECT * FROM comments WHERE id=? LIMIT 1', [id]);
  return commentFromRow(rows[0]) || null;
}

export async function insertComment(comment) {
  await query(
    'INSERT INTO comments (id, guide_id, attraction_id, user_id, text, images, parent_id, reply_to_user_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [
      comment.id,
      comment.guideId || null,
      comment.attractionId || null,
      comment.userId,
      comment.text || '',
      toJson(comment.images || [], '[]'),
      comment.parentId || null,
      comment.replyToUserId || null,
      comment.createdAt,
    ],
  );
  return comment;
}

export async function deleteComment(id) {
  const result = await query('DELETE FROM comments WHERE id=?', [id]);
  return result.affectedRows > 0;
}

/** 删除一条评论；若是主评论则连同其下所有回复一起删除，返回被删的所有行（用于清理图片） */
export async function deleteCommentTree(id) {
  const target = await getComment(id);
  if (!target) return [];
  let replies = [];
  if (!target.parentId) {
    const rows = await query('SELECT * FROM comments WHERE parent_id=?', [id]);
    replies = rows.map(commentFromRow);
    if (replies.length) await query('DELETE FROM comments WHERE parent_id=?', [id]);
  }
  await query('DELETE FROM comments WHERE id=?', [id]);
  return [target, ...replies];
}

/** 删除某篇攻略的全部评论，返回被删的评论（用于顺手清理评论图片文件） */
export async function deleteCommentsByGuide(guideId) {
  const rows = await query('SELECT * FROM comments WHERE guide_id=?', [guideId]);
  if (rows.length) await query('DELETE FROM comments WHERE guide_id=?', [guideId]);
  return rows.map(commentFromRow);
}

/* ------------------------------------------------------------------ *
 * AI 聊天记录
 * ------------------------------------------------------------------ */

export async function getAiChats(userId) {
  const rows = await query('SELECT * FROM ai_chats WHERE user_id=? ORDER BY created_at DESC', [userId]);
  return rows.map(aiChatFromRow);
}

export async function getAiChat(userId, id) {
  const rows = await query('SELECT * FROM ai_chats WHERE id=? AND user_id=? LIMIT 1', [id, userId]);
  return aiChatFromRow(rows[0]);
}

export async function insertAiChat(chat, maxChats) {
  return transaction(async (conn) => {
    await conn.execute(
      'INSERT INTO ai_chats (id, user_id, title, messages, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
      [chat.id, chat.userId, chat.title, toJson(chat.messages || [], '[]'), chat.createdAt, chat.updatedAt],
    );
    await conn.execute(
      `DELETE FROM ai_chats WHERE user_id=? AND id NOT IN (
        SELECT id FROM (SELECT id FROM ai_chats WHERE user_id=? ORDER BY updated_at DESC LIMIT ?) x
      )`,
      [chat.userId, chat.userId, maxChats],
    );
    return chat;
  });
}

export async function updateAiChat(userId, id, patch) {
  const current = await getAiChat(userId, id);
  if (!current) return null;
  const next = { ...current, ...patch };
  await query('UPDATE ai_chats SET title=?, messages=?, updated_at=? WHERE id=? AND user_id=?', [
    next.title,
    toJson(next.messages || [], '[]'),
    next.updatedAt,
    id,
    userId,
  ]);
  return next;
}

export async function deleteAiChat(userId, id) {
  const result = await query('DELETE FROM ai_chats WHERE id=? AND user_id=?', [id, userId]);
  return result.affectedRows > 0;
}

/* ------------------------------------------------------------------ *
 * 推荐行为埋点
 * ------------------------------------------------------------------ */

/** 记录一次用户行为（未登录用户不记录） */
export async function recordEvent(userId, type, { guideId = null, value = null } = {}) {
  if (!userId) return false;
  await query(
    'INSERT INTO user_events (user_id, guide_id, type, value, created_at) VALUES (?, ?, ?, ?, ?)',
    [
      userId,
      guideId ? String(guideId).slice(0, 64) : null,
      String(type).slice(0, 32),
      value === null || value === undefined ? null : String(value).slice(0, 128),
      new Date().toISOString(),
    ],
  );
  return true;
}

/** 读取用户最近的行为，用于构建兴趣画像 */
export async function getRecentEvents(userId, limit = 500) {
  if (!userId) return [];
  const rows = await query(
    'SELECT user_id, guide_id, type, value, created_at FROM user_events WHERE user_id=? ORDER BY id DESC LIMIT ?',
    [userId, Math.min(1000, Math.max(1, Number(limit) || 500))],
  );
  return rows.map((row) => ({
    userId: row.user_id,
    guideId: row.guide_id || null,
    type: row.type,
    value: row.value || null,
    createdAt: row.created_at,
  }));
}

/** 浏览历史：按攻略去重，保留每篇最近一次浏览时间 */
export async function getViewHistory(userId, limit = 100) {
  if (!userId) return [];
  const rows = await query(
    `SELECT guide_id, MAX(created_at) AS viewed_at
       FROM user_events
      WHERE user_id=? AND type='view' AND guide_id IS NOT NULL
      GROUP BY guide_id
      ORDER BY viewed_at DESC
      LIMIT ?`,
    [userId, Math.min(500, Math.max(1, Number(limit) || 100))],
  );
  return rows
    .filter((row) => row.guide_id)
    .map((row) => ({ guideId: row.guide_id, viewedAt: row.viewed_at }));
}

/** 清空某用户的浏览记录 */
export async function clearViewHistory(userId) {
  if (!userId) return 0;
  const result = await query(
    "DELETE FROM user_events WHERE user_id=? AND type='view'",
    [userId],
  );
  return result.affectedRows || 0;
}

/** 每篇攻略的评论数，作为热度信号之一 */
export async function getCommentCounts() {
  const rows = await query('SELECT guide_id, COUNT(*) AS n FROM comments GROUP BY guide_id');
  return Object.fromEntries(rows.map((row) => [row.guide_id, Number(row.n) || 0]));
}
