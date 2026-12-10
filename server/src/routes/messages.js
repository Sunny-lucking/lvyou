import { Router } from 'express';
import { mutate, readDb, newId } from '../db.js';
import { requireAuth } from '../lib/auth.js';
import { findUser, publicCard } from '../lib/users.js';

export const messagesApi = Router();

const MAX_MESSAGES = 300;
const MAX_TEXT = 500;

function convOf(db, id) {
  return (db.conversations || []).find((c) => c.id === id) || null;
}

function isMember(conv, userId) {
  return Boolean(conv && Array.isArray(conv.members) && conv.members.includes(userId));
}

function otherOf(conv, meId) {
  return (conv.members || []).find((id) => id !== meId) || null;
}

function lastMessageOf(conv) {
  const list = conv.messages || [];
  return list.length ? list[list.length - 1] : null;
}

function unreadOf(conv, meId) {
  return (conv.messages || []).filter(
    (m) => m.senderId !== meId && !(m.readBy || []).includes(meId),
  ).length;
}

/** 表情：只允许纯 emoji / 符号，最多 8 个字符，禁止夹带文字 */
const EMOJI_ONLY = /^(?:[\p{Extended_Pictographic}\p{Emoji_Component}\u200d\ufe0f\u0020]){1,16}$/u;

function parseSticker(raw) {
  if (typeof raw !== 'string') return null;
  const s = raw.trim();
  if (!s || s.length > 8) return null;
  // 至少含一个图形 emoji，且不含字母数字
  if (!/\p{Extended_Pictographic}/u.test(s)) return null;
  if (/[\p{L}\p{N}]/u.test(s)) return null;
  if (!EMOJI_ONLY.test(s)) return null;
  return s;
}

/** 列表用的会话摘要 */
function summaryOf(db, conv, me) {
  const other = findUser(db, otherOf(conv, me.id));
  const last = lastMessageOf(conv);
  const kind = last?.audio
    ? 'voice'
    : last?.image
      ? 'image'
      : last?.sticker
        ? 'sticker'
        : 'text';
  return {
    id: conv.id,
    other: other ? publicCard(other, me) : null,
    lastText: last?.audio
      ? `[语音] ${last.audio.duration}″`
      : last?.image
        ? '[图片]'
        : last?.sticker
          ? `[表情] ${last.sticker}`
          : last?.text || '',
    lastKind: kind,
    lastSenderId: last?.senderId || null,
    lastAt: last?.createdAt || conv.createdAt,
    unread: unreadOf(conv, me.id),
  };
}

function messageDto(m, meId) {
  return {
    id: m.id,
    text: m.text || '',
    audio: m.audio || null,
    image: m.image || null,
    sticker: m.sticker || null,
    senderId: m.senderId,
    mine: m.senderId === meId,
    createdAt: m.createdAt,
  };
}

/** 我的会话列表 */
messagesApi.get('/conversations', requireAuth, (req, res) => {
  const db = readDb();
  const items = (db.conversations || [])
    .filter((c) => isMember(c, req.user.id))
    .map((c) => summaryOf(db, c, req.user))
    .sort((a, b) => new Date(b.lastAt) - new Date(a.lastAt));

  res.json({
    total: items.length,
    items,
    unreadTotal: items.reduce((sum, c) => sum + c.unread, 0),
  });
});

/** 和某人开始（或继续）私信，返回会话 id */
messagesApi.post('/conversations', requireAuth, (req, res) => {
  const targetId = String(req.body?.userId || '');
  if (!targetId) return res.status(400).json({ error: '缺少 userId' });
  if (targetId === req.user.id) return res.status(400).json({ error: '不能给自己发私信' });

  const result = mutate((db) => {
    const target = findUser(db, targetId);
    if (!target) return null;

    const existing = (db.conversations || []).find(
      (c) =>
        c.members.length === 2 &&
        c.members.includes(req.user.id) &&
        c.members.includes(targetId),
    );
    if (existing) {
      // 进来就算已读
      for (const m of existing.messages || []) {
        if (m.senderId === targetId) {
          m.readBy ||= [];
          if (!m.readBy.includes(req.user.id)) m.readBy.push(req.user.id);
        }
      }
      return existing;
    }

    const conv = {
      id: newId('c'),
      members: [req.user.id, targetId],
      messages: [],
      createdAt: new Date().toISOString(),
    };
    db.conversations.push(conv);
    return conv;
  });

  if (!result) return res.status(404).json({ error: '用户不存在' });
  res.status(201).json({ id: result.id });
});

/** 会话详情 + 消息（同时标记已读） */
messagesApi.get('/conversations/:id', requireAuth, (req, res) => {
  const db = readDb();
  const conv = convOf(db, req.params.id);
  if (!isMember(conv, req.user.id)) return res.status(404).json({ error: '会话不存在' });

  const me = req.user;
  const other = findUser(db, otherOf(conv, me.id));
  const messages = (conv.messages || []).map((m) => messageDto(m, me.id));

  // 标记已读
  mutate((d) => {
    const c = d.conversations.find((x) => x.id === req.params.id);
    if (!c) return;
    for (const m of c.messages || []) {
      if (m.senderId !== me.id) {
        m.readBy ||= [];
        if (!m.readBy.includes(me.id)) m.readBy.push(me.id);
      }
    }
  });

  res.json({
    conversation: {
      id: conv.id,
      other: other ? publicCard(other, me) : null,
    },
    messages,
  });
});

/** 发消息：文字 / 语音 / 图片 / 表情（可以组合，比如图片配一句说明） */
messagesApi.post('/conversations/:id/messages', requireAuth, (req, res) => {
  const text = String(req.body?.text || '').trim();
  if (text.length > MAX_TEXT) return res.status(400).json({ error: `消息最多 ${MAX_TEXT} 字` });

  // 语音：只接受本站上传地址，时长 1-120 秒
  const rawAudio = req.body?.audio;
  let audio = null;
  if (rawAudio && typeof rawAudio === 'object') {
    const url = String(rawAudio.url || '').trim();
    if (!/^\/uploads\/[\w.-]+\.(webm|ogg|m4a|mp3|wav|aac)$/i.test(url)) {
      return res.status(400).json({ error: '语音地址不合法' });
    }
    const duration = Math.round(Number(rawAudio.duration) || 0);
    if (duration < 1 || duration > 120) {
      return res.status(400).json({ error: '语音时长需要在 1-120 秒之间' });
    }
    audio = { url, duration };
  }

  // 图片：必须是本站上传的图片，可带宽高用于占位
  const rawImage = req.body?.image;
  let image = null;
  if (rawImage && typeof rawImage === 'object') {
    const url = String(rawImage.url || '').trim();
    if (!/^\/uploads\/[\w.-]+\.(jpg|jpeg|png|webp|gif)$/i.test(url)) {
      return res.status(400).json({ error: '图片地址不合法' });
    }
    const w = Math.round(Number(rawImage.width) || 0);
    const h = Math.round(Number(rawImage.height) || 0);
    image = {
      url,
      width: w > 0 && w < 10000 ? w : null,
      height: h > 0 && h < 10000 ? h : null,
    };
  }

  // 表情贴图：只允许纯 emoji
  let sticker = null;
  if (req.body?.sticker !== undefined && req.body?.sticker !== null) {
    sticker = parseSticker(req.body.sticker);
    if (!sticker) return res.status(400).json({ error: '表情格式不合法' });
  }

  if (!text && !audio && !image && !sticker) {
    return res.status(400).json({ error: '消息不能为空' });
  }

  const result = mutate((db) => {
    const conv = convOf(db, req.params.id);
    if (!isMember(conv, req.user.id)) return null;

    const message = {
      id: newId('m'),
      senderId: req.user.id,
      text,
      ...(audio ? { audio } : {}),
      ...(image ? { image } : {}),
      ...(sticker ? { sticker } : {}),
      createdAt: new Date().toISOString(),
      readBy: [req.user.id],
    };

    conv.messages ||= [];
    conv.messages.push(message);
    if (conv.messages.length > MAX_MESSAGES) {
      conv.messages = conv.messages.slice(-MAX_MESSAGES);
    }
    return message;
  });

  if (!result) return res.status(404).json({ error: '会话不存在' });
  res.status(201).json({ message: messageDto(result, req.user.id) });
});

/** 全部未读数（给底部 Tab 红点用） */
messagesApi.get('/messages/unread', requireAuth, (req, res) => {
  const db = readDb();
  const count = (db.conversations || [])
    .filter((c) => isMember(c, req.user.id))
    .reduce((sum, c) => sum + unreadOf(c, req.user.id), 0);
  res.json({ count });
});
