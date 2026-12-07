import { Router } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { readDb, mutate, newId, UPLOAD_DIR } from '../db.js';
import { MODE_META } from '../lib/geo.js';
import { requireAuth } from '../lib/auth.js';

export const guidesApi = Router();

const summary = (g) => ({
  id: g.id,
  title: g.title,
  excerpt: g.excerpt,
  city: g.city,
  scene: g.scene,
  cover: g.cover || null,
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
});

/** 作者信息以用户表为准，改了昵称/头像后旧攻略也跟着变 */
function withAuthor(db, guide) {
  const authorId = guide.author?.id;
  if (!authorId) return guide;
  const user = (db.users || []).find((u) => u.id === authorId);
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

guidesApi.get('/guides', (req, res) => {
  const { q = '', tag = '', city = '', author = '', sort = 'hot' } = req.query;
  const db = readDb();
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
  if (author) list = list.filter((g) => g.author?.id === author);

  list.sort((a, b) =>
    sort === 'new'
      ? new Date(b.createdAt) - new Date(a.createdAt)
      : heat(b) - heat(a),
  );

  const total = list.length;
  const limit = Math.max(0, Number(req.query.limit) || 0);
  const offset = Math.max(0, Number(req.query.offset) || 0);
  if (limit > 0) list = list.slice(offset, offset + limit);
  else if (offset > 0) list = list.slice(offset);

  res.json({
    total,
    items: list.map((g) => summary(withAuthor(db, g))),
    offset,
    limit,
    hasMore: limit > 0 ? offset + list.length < total : false,
  });
});

guidesApi.get('/guides/:id', (req, res) => {
  const db = readDb();
  const guide = db.guides.find((g) => g.id === req.params.id);
  if (!guide) return res.status(404).json({ error: '攻略不存在' });
  res.json(withAuthor(db, guide));
  // 浏览量异步累加，不阻塞响应
  mutate((d) => {
    const g = d.guides.find((x) => x.id === req.params.id);
    if (g) g.stats = { ...g.stats, views: (g.stats?.views || 0) + 1 };
  });
});

guidesApi.post('/guides', requireAuth, (req, res) => {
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

  mutate((db) => {
    db.guides.unshift(guide);
  });

  res.status(201).json(withAuthor(readDb(), guide));
});

guidesApi.post('/guides/:id/like', (req, res) => {
  const delta = req.body?.liked === false ? -1 : 1;
  const result = mutate((db) => {
    const g = db.guides.find((x) => x.id === req.params.id);
    if (!g) return null;
    g.stats = { ...g.stats, likes: Math.max(0, (g.stats?.likes || 0) + delta) };
    return g.stats;
  });
  if (!result) return res.status(404).json({ error: '攻略不存在' });
  res.json({ stats: result });
});

/** 收藏 / 取消收藏（存在用户身上） */
guidesApi.post('/guides/:id/favorite', requireAuth, (req, res) => {
  const on = req.body?.on !== false;
  const guide = readDb().guides.find((g) => g.id === req.params.id);
  if (!guide) return res.status(404).json({ error: '攻略不存在' });

  const favorites = mutate((db) => {
    const user = db.users.find((u) => u.id === req.user.id);
    if (!user) return [];
    user.favorites ||= [];
    const i = user.favorites.indexOf(guide.id);
    if (on && i < 0) user.favorites.unshift(guide.id);
    if (!on && i >= 0) user.favorites.splice(i, 1);
    return user.favorites;
  });

  res.json({ favorites });
});

guidesApi.delete('/guides/:id', requireAuth, (req, res) => {
  const target = readDb().guides.find((g) => g.id === req.params.id);
  if (!target) return res.status(404).json({ error: '攻略不存在' });
  if (target.author?.id !== req.user.id) {
    return res.status(403).json({ error: '只能删除自己发布的攻略' });
  }

  const removed = mutate((db) => {
    const i = db.guides.findIndex((g) => g.id === req.params.id);
    if (i < 0) return null;
    return db.guides.splice(i, 1)[0];
  });
  if (!removed) return res.status(404).json({ error: '攻略不存在' });

  // 顺手清掉这篇攻略上传的图片，避免 uploads 目录越积越多
  const files = [...(removed.images || []), removed.cover].filter(Boolean);
  for (const url of files) {
    if (typeof url !== 'string' || !url.startsWith('/uploads/')) continue;
    const file = path.join(UPLOAD_DIR, path.basename(url));
    try {
      if (fs.existsSync(file)) fs.unlinkSync(file);
    } catch {
      /* 文件删不掉不影响主流程 */
    }
  }

  res.json({ ok: true, id: removed.id });
});

guidesApi.get('/tags', (req, res) => {
  const db = readDb();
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
});
