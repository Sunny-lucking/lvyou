import { Router } from 'express';
import {
  recordEvent,
  readDb,
  getUsers,
  getViewHistory,
  clearViewHistory,
} from '../db.js';
import { requireAuth } from '../lib/auth.js';
import { asyncRoute } from '../lib/async-route.js';

export const recommendApi = Router();

const ALLOWED = new Set(['view', 'like', 'favorite', 'comment', 'tag', 'search', 'follow']);

/** 前端主动埋点（浏览/点赞/收藏/评论/关注已由服务端自动记录） */
recommendApi.post(
  '/recommend/event',
  requireAuth,
  asyncRoute(async (req, res) => {
    const type = String(req.body?.type || '').trim().toLowerCase();
    if (!ALLOWED.has(type)) return res.status(400).json({ error: '未知的行为类型' });

    const value = req.body?.value === undefined || req.body?.value === null
      ? null
      : String(req.body.value).slice(0, 128);
    const guideId = req.body?.guideId ? String(req.body.guideId).slice(0, 64) : null;
    if (!value && !guideId) return res.status(400).json({ error: '缺少行为内容' });

    await recordEvent(req.user.id, type, { guideId, value });
    res.json({ ok: true });
  }),
);

/** 浏览记录：按攻略去重，最近浏览的排前面 */
recommendApi.get(
  '/recommend/history',
  requireAuth,
  asyncRoute(async (req, res) => {
    const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 100));
    const history = await getViewHistory(req.user.id, limit);
    if (!history.length) return res.json({ items: [] });

    const [{ guides }, users] = await Promise.all([readDb(), getUsers()]);
    const byId = new Map(guides.map((g) => [g.id, g]));

    const items = history
      .map(({ guideId, viewedAt }) => {
        const g = byId.get(guideId);
        if (!g) return null; // 攻略已删除的记录不展示
        let author = g.author || null;
        const u = users.find((x) => x.id === (g.author?.id || g.authorId));
        if (u) {
          author = {
            id: u.id,
            name: u.name,
            avatarColor: u.avatarColor,
            avatar: u.avatar || null,
            bio: u.bio || '',
          };
        }
        return {
          id: g.id,
          title: g.title,
          excerpt: g.excerpt,
          city: g.city,
          scene: g.scene,
          cover: g.cover || g.images?.[0] || null,
          tags: g.tags || [],
          author,
          stats: g.stats,
          createdAt: g.createdAt,
          viewedAt,
        };
      })
      .filter(Boolean);

    res.json({ items });
  }),
);

/** 清空浏览记录 */
recommendApi.delete(
  '/recommend/history',
  requireAuth,
  asyncRoute(async (req, res) => {
    const removed = await clearViewHistory(req.user.id);
    res.json({ ok: true, removed });
  }),
);
