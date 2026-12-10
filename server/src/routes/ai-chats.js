import { Router } from 'express';
import {
  getAiChats,
  getAiChat,
  insertAiChat,
  updateAiChat,
  deleteAiChat,
  newId,
} from '../db.js';
import { requireAuth } from '../lib/auth.js';
import { asyncRoute } from '../lib/async-route.js';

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
    preview: plainPreview(last?.content || ''),
    updatedAt: conv.updatedAt,
  };
}

/** 会话列表（按更新时间倒序） */
aiChatsApi.get(
  '/ai/conversations',
  requireAuth,
  asyncRoute(async (req, res) => {
    const items = (await getAiChats(req.user.id))
      .map(summaryOf)
      .sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt));
    res.json({ total: items.length, items });
  }),
);

/** 新建会话 */
aiChatsApi.post(
  '/ai/conversations',
  requireAuth,
  asyncRoute(async (req, res) => {
    const now = new Date().toISOString();
    const conv = {
      id: newId('aic'),
      userId: req.user.id,
      title: String(req.body?.title || '新对话').slice(0, MAX_TITLE),
      messages: sanitizeMessages(req.body?.messages),
      createdAt: now,
      updatedAt: now,
    };

    await insertAiChat(conv, MAX_CONVS);

    res.status(201).json({ conversation: { ...conv, ...summaryOf(conv) } });
  }),
);

/** 单个会话详情 */
aiChatsApi.get(
  '/ai/conversations/:id',
  requireAuth,
  asyncRoute(async (req, res) => {
    const conv = await getAiChat(req.user.id, req.params.id);
    if (!conv) return res.status(404).json({ error: '对话不存在' });
    res.json({ conversation: conv });
  }),
);

/** 改名 / 覆盖消息（前端流式结束后调用一次） */
aiChatsApi.patch(
  '/ai/conversations/:id',
  requireAuth,
  asyncRoute(async (req, res) => {
    const body = req.body || {};
    const current = await getAiChat(req.user.id, req.params.id);
    if (!current) return res.status(404).json({ error: '对话不存在' });

    const patch = {};
    if (typeof body.title === 'string' && body.title.trim()) {
      patch.title = body.title.trim().slice(0, MAX_TITLE);
    }
    if (Array.isArray(body.messages)) {
      patch.messages = sanitizeMessages(body.messages);
      // 用户没手动改过标题时，用第一句问题当标题
      if (!body.title && current.title === '新对话') patch.title = titleFrom(patch.messages);
    }
    patch.updatedAt = new Date().toISOString();

    const result = await updateAiChat(req.user.id, req.params.id, patch);
    res.json({ conversation: { ...result, ...summaryOf(result) } });
  }),
);

/** 删除会话 */
aiChatsApi.delete(
  '/ai/conversations/:id',
  requireAuth,
  asyncRoute(async (req, res) => {
    const removed = await deleteAiChat(req.user.id, req.params.id);
    if (!removed) return res.status(404).json({ error: '对话不存在' });
    res.json({ ok: true });
  }),
);
