import { Router } from 'express';
import { mutate, readDb, newId } from '../db.js';
import { requireAuth } from '../lib/auth.js';

export const aiChatsApi = Router();

const MAX_CONVS = 60; // 每个用户最多保留的会话数
const MAX_MSGS = 100; // 单个会话最多保留的消息条数
const MAX_TITLE = 40;

/** 只保留前端需要的字段，避免把奇怪的东西存进库 */
function sanitizeMessages(input) {
  if (!Array.isArray(input)) return [];
  return input
    .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
    .slice(-MAX_MSGS)
    .map((m) => ({
      role: m.role,
      content: m.content.slice(0, 8000),
      sources: Array.isArray(m.sources)
        ? m.sources
            .filter((s) => s && typeof s.id === 'string')
            .slice(0, 6)
            .map((s) => ({
              id: String(s.id),
              title: String(s.title || '').slice(0, 120),
              city: String(s.city || '').slice(0, 30),
            }))
        : undefined,
      thinking: typeof m.thinking === 'string' ? m.thinking.slice(0, 4000) : undefined,
    }));
}

function titleFrom(messages, fallback = '新对话') {
  const first = messages.find((m) => m.role === 'user');
  const text = (first?.content || '').replace(/\s+/g, ' ').trim();
  if (!text) return fallback;
  return text.slice(0, MAX_TITLE);
}

/** 预览文本：去掉 markdown 记号，只留纯文字 */
function plainPreview(text = '') {
  return String(text)
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/^#{1,6}\s*/gm, '')
    .replace(/\*\*|__|`/g, '')
    .replace(/^\s*[-*+]\s+/gm, '')
    .replace(/^\s*>\s?/gm, '')
    .replace(/\|/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function summaryOf(conv) {
  const last = conv.messages?.[conv.messages.length - 1];
  return {
    id: conv.id,
    title: conv.title,
    count: conv.messages?.length || 0,
    preview: plainPreview(last?.content).slice(0, 60),
    updatedAt: conv.updatedAt,
  };
}

const mine = (db, userId) => (db.aiChats || []).filter((c) => c.userId === userId);

function findMine(db, userId, id) {
  return (db.aiChats || []).find((c) => c.id === id && c.userId === userId) || null;
}

/** 会话列表（按更新时间倒序） */
aiChatsApi.get('/ai/conversations', requireAuth, (req, res) => {
  const db = readDb();
  const items = mine(db, req.user.id)
    .map(summaryOf)
    .sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt));
  res.json({ total: items.length, items });
});

/** 新建会话 */
aiChatsApi.post('/ai/conversations', requireAuth, (req, res) => {
  const now = new Date().toISOString();
  const conv = {
    id: newId('aic'),
    userId: req.user.id,
    title: String(req.body?.title || '新对话').slice(0, MAX_TITLE),
    messages: sanitizeMessages(req.body?.messages),
    createdAt: now,
    updatedAt: now,
  };
  if (!conv.messages.length) conv.messages = [];

  mutate((db) => {
    db.aiChats ||= [];
    db.aiChats.push(conv);
    // 超出上限时删掉最旧的
    const all = mine(db, req.user.id).sort(
      (a, b) => new Date(b.updatedAt) - new Date(a.updatedAt),
    );
    if (all.length > MAX_CONVS) {
      const drop = new Set(all.slice(MAX_CONVS).map((c) => c.id));
      db.aiChats = db.aiChats.filter((c) => !drop.has(c.id));
    }
  });

  res.status(201).json({ conversation: { ...conv, ...summaryOf(conv) } });
});

/** 单个会话详情 */
aiChatsApi.get('/ai/conversations/:id', requireAuth, (req, res) => {
  const db = readDb();
  const conv = findMine(db, req.user.id, req.params.id);
  if (!conv) return res.status(404).json({ error: '对话不存在' });
  res.json({ conversation: conv });
});

/** 改名 / 覆盖消息（前端流式结束后调用一次） */
aiChatsApi.patch('/ai/conversations/:id', requireAuth, (req, res) => {
  const body = req.body || {};
  const result = mutate((db) => {
    const conv = findMine(db, req.user.id, req.params.id);
    if (!conv) return null;

    if (typeof body.title === 'string' && body.title.trim()) {
      conv.title = body.title.trim().slice(0, MAX_TITLE);
    }
    if (Array.isArray(body.messages)) {
      conv.messages = sanitizeMessages(body.messages);
      // 用户没手动改过标题时，用第一句问题当标题
      if (!body.title && conv.title === '新对话') conv.title = titleFrom(conv.messages);
    }
    conv.updatedAt = new Date().toISOString();
    return conv;
  });

  if (!result) return res.status(404).json({ error: '对话不存在' });
  res.json({ conversation: { ...result, ...summaryOf(result) } });
});

/** 删除会话 */
aiChatsApi.delete('/ai/conversations/:id', requireAuth, (req, res) => {
  const removed = mutate((db) => {
    const before = db.aiChats?.length || 0;
    db.aiChats = (db.aiChats || []).filter(
      (c) => !(c.id === req.params.id && c.userId === req.user.id),
    );
    return before !== db.aiChats.length;
  });
  if (!removed) return res.status(404).json({ error: '对话不存在' });
  res.json({ ok: true });
});
