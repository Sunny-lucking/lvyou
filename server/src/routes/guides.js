import { Router } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import {
  readDb,
  getGuide,
  insertGuide,
  updateGuideStats,
  deleteGuide,
  deleteCommentsByGuide,
  toggleFavorite,
  getUsers,
  getRecentEvents,
  getCommentCounts,
  recordEvent,
  newId,
  UPLOAD_DIR,
} from '../db.js';
import { MODE_META } from '../lib/geo.js';
import { rankGuides } from '../lib/recommend.js';
import { requireAuth } from '../lib/auth.js';
import { asyncRoute } from '../lib/async-route.js';

export const guidesApi = Router();

const summary = (g) => ({
  id: g.id,
  title: g.title,
  excerpt: g.excerpt,
  city: g.city,
  scene: g.scene,
  cover: g.cover || g.images?.[0] || null,
  imageCount: (g.images?.length || 0) || (g.cover ? 1 : 0),
  tags: g.tags || [],
  author: g.author,
  stats: g.stats,
  duration: g.duration || '',
  budget: g.budget,
  bestSeason: g.bestSeason,
  route: g.route
    ? {
        mode: g.route.mode,
        modes: g.route.modes || null,
        stopCount: g.route.stops?.length || 0,
      }
    : null,
  createdAt: g.createdAt,
  ...(g.reason ? { reason: g.reason } : {}),
});

/** 作者信息以用户表为准，改了昵称/头像后旧攻略也跟着变 */
function withAuthor(users, guide) {
  const authorId = guide.author?.id || guide.authorId;
  if (!authorId) return guide;
  const user = users.find((u) => u.id === authorId);
  if (!user) return guide;
  return {
    ...guide,
    author: {
      id: user.id,
      name: user.name,
      avatarColor: user.avatarColor,
      avatar: user.avatar || null,
      bio: user.bio || '',
    },
  };
}

function heat(g) {
  const s = g.stats || {};
  return (s.likes || 0) * 2 + (s.collects || 0) * 3 + Math.round((s.views || 0) / 40);
}

guidesApi.get(
  '/guides',
  asyncRoute(async (req, res) => {
    const { q = '', tag = '', city = '', author = '', sort = 'hot' } = req.query;
    const db = await readDb();
    let list = db.guides.slice();

    const kw = String(q).trim().toLowerCase();
    if (kw) {
      list = list.filter((g) =>
        [g.title, g.excerpt, g.content, g.city, ...(g.tags || [])]
          .join(' ')
          .toLowerCase()
          .includes(kw),
      );
    }
    if (tag) list = list.filter((g) => (g.tags || []).includes(tag));
    if (city) list = list.filter((g) => g.city === city);
    if (author) list = list.filter((g) => (g.author?.id || g.authorId) === author);

    if (sort === 'recommend') {
      const [events, commentCounts] = await Promise.all([
        getRecentEvents(req.user?.id),
        getCommentCounts(),
      ]);
      list = rankGuides({
        guides: list,
        user: req.user || null,
        events,
        commentCounts,
        limit: Math.max(1, Number(req.query.limit) || 12),
      });
    } else {
      list.sort((a, b) =>
        sort === 'new'
          ? new Date(b.createdAt) - new Date(a.createdAt)
          : heat(b) - heat(a),
      );
    }

    const total = list.length;
    const limit = Math.max(0, Number(req.query.limit) || 0);
    const offset = Math.max(0, Number(req.query.offset) || 0);
    if (limit > 0) list = list.slice(offset, offset + limit);
    else if (offset > 0) list = list.slice(offset);

    res.json({
      total,
      items: list.map((g) => summary(withAuthor(db.users, g))),
      offset,
      limit,
      hasMore: limit > 0 ? offset + list.length < total : false,
    });
  }),
);

guidesApi.get(
  '/guides/:id',
  asyncRoute(async (req, res) => {
    const guide = await getGuide(req.params.id);
    if (!guide) return res.status(404).json({ error: '攻略不存在' });
    const users = await getUsers();
    res.json(withAuthor(users, guide));

    // 浏览量异步累加，不阻塞响应
    updateGuideStats(req.params.id, {
      views: (guide.stats?.views || 0) + 1,
    }).catch((err) => console.error('[guides] 浏览量更新失败:', err.message));

    // 登录用户的浏览行为进入推荐画像
    if (req.user) {
      recordEvent(req.user.id, 'view', { guideId: guide.id }).catch((err) =>
        console.error('[recommend] 浏览埋点失败:', err.message),
      );
    }
  }),
);

guidesApi.post(
  '/guides',
  requireAuth,
  asyncRoute(async (req, res) => {
    const body = req.body || {};
    const title = String(body.title || '').trim();
    const content = String(body.content || '').trim();
    const stops = (body.route?.stops || []).filter(
      (s) => s && s.name && Number.isFinite(Number(s.lng)) && Number.isFinite(Number(s.lat)),
    );

    const errors = [];
    if (title.length < 4) errors.push('标题至少 4 个字');
    if (title.length > 60) errors.push('标题不要超过 60 个字');
    if (content.length < 20) errors.push('正文至少 20 个字');
    if (stops.length < 2) errors.push('路线至少需要 2 个地点（地图和通行时间依赖它）');
    if (errors.length) return res.status(400).json({ error: errors[0], errors });

    const id = newId('g');
    const fallbackMode = MODE_META[body.route?.mode] ? body.route.mode : 'walking';
    const rawModes = Array.isArray(body.route?.modes) ? body.route.modes : [];
    const modes = Array.from({ length: Math.max(0, stops.length - 1) }, (_, i) =>
      MODE_META[rawModes[i]] ? rawModes[i] : fallbackMode,
    );

    // 最多 20 张图，第一张即封面
    const images = (Array.isArray(body.images) ? body.images : [])
      .filter((u) => typeof u === 'string' && u.trim())
      .slice(0, 20);
    const cover = images[0] || body.cover || null;

    const guide = {
      id,
      title,
      excerpt: String(body.excerpt || content.replace(/[#>*\-\n]/g, ' ').trim()).slice(0, 80),
      content,
      city: String(body.city || stops[0]?.city || '未标注').trim(),
      scene: body.scene || 'city',
      cover,
      images,
      tags: (Array.isArray(body.tags) ? body.tags : []).slice(0, 6),
      budget: body.budget || '',
      bestSeason: body.bestSeason || '',
      duration: body.duration || '',
      author: {
        id: req.user.id,
        name: req.user.name || req.user.email.split('@')[0],
        avatarColor: req.user.avatarColor || '#ff2e4d',
        avatar: req.user.avatar || null,
        bio: req.user.bio || '旅行记录者',
      },
      stats: { likes: 0, collects: 0, views: 0 },
      route: {
        mode: fallbackMode,
        modes,
        stops: stops.map((s) => ({
          name: String(s.name).slice(0, 30),
          lng: Number(s.lng),
          lat: Number(s.lat),
          note: s.note ? String(s.note).slice(0, 40) : '',
        })),
      },
      status: 'published',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    await insertGuide(guide);

    res.status(201).json(withAuthor(await getUsers(), guide));
  }),
);

guidesApi.post(
  '/guides/:id/like',
  asyncRoute(async (req, res) => {
    const delta = req.body?.liked === false ? -1 : 1;
    const guide = await getGuide(req.params.id);
    if (!guide) return res.status(404).json({ error: '攻略不存在' });
    const stats = await updateGuideStats(req.params.id, {
      likes: Math.max(0, (guide.stats?.likes || 0) + delta),
    });
    if (!stats) return res.status(404).json({ error: '攻略不存在' });
    if (req.user && delta > 0) {
      recordEvent(req.user.id, 'like', { guideId: guide.id }).catch((err) =>
        console.error('[recommend] 点赞埋点失败:', err.message),
      );
    }
    res.json({ stats });
  }),
);

/** 收藏 / 取消收藏（存在用户身上） */
guidesApi.post(
  '/guides/:id/favorite',
  requireAuth,
  asyncRoute(async (req, res) => {
    const on = req.body?.on !== false;
    const guide = await getGuide(req.params.id);
    if (!guide) return res.status(404).json({ error: '攻略不存在' });

    const favorites = await toggleFavorite(req.user.id, guide.id, on);
    if (on) {
      recordEvent(req.user.id, 'favorite', { guideId: guide.id }).catch((err) =>
        console.error('[recommend] 收藏埋点失败:', err.message),
      );
    }
    res.json({ favorites: favorites || [] });
  }),
);

guidesApi.delete(
  '/guides/:id',
  requireAuth,
  asyncRoute(async (req, res) => {
    const target = await getGuide(req.params.id);
    if (!target) return res.status(404).json({ error: '攻略不存在' });
    if (target.author?.id !== req.user.id) {
      return res.status(403).json({ error: '只能删除自己发布的攻略' });
    }

    const removed = await deleteGuide(req.params.id);
    if (!removed) return res.status(404).json({ error: '攻略不存在' });

    // 评论一并删除，顺手清理评论里上传的图片
    const removedComments = await deleteCommentsByGuide(req.params.id).catch(() => []);
    for (const c of removedComments) {
      for (const url of c.images || []) {
        if (typeof url !== 'string' || !url.startsWith('/uploads/')) continue;
        const file = path.join(UPLOAD_DIR, path.basename(url));
        try {
          if (fs.existsSync(file)) fs.unlinkSync(file);
        } catch {
          /* ignore */
        }
      }
    }

    // 顺手清掉这篇攻略上传的图片，避免 uploads 目录越积越多
    const files = [...(target.images || []), target.cover].filter(Boolean);
    for (const url of files) {
      if (typeof url !== 'string' || !url.startsWith('/uploads/')) continue;
      const file = path.join(UPLOAD_DIR, path.basename(url));
      try {
        if (fs.existsSync(file)) fs.unlinkSync(file);
      } catch {
        /* 文件删不掉不影响主流程 */
      }
    }

    res.json({ ok: true, id: target.id });
  }),
);

guidesApi.get(
  '/tags',
  asyncRoute(async (req, res) => {
    const db = await readDb();
    const counter = new Map();
    const cities = new Map();
    for (const g of db.guides) {
      for (const t of g.tags || []) counter.set(t, (counter.get(t) || 0) + 1);
      cities.set(g.city, (cities.get(g.city) || 0) + 1);
    }
    res.json({
      tags: [...counter.entries()]
        .sort((a, b) => b[1] - a[1])
        .map(([name, count]) => ({ name, count })),
      cities: [...cities.entries()]
        .sort((a, b) => b[1] - a[1])
        .map(([name, count]) => ({ name, count })),
    });
  }),
);
