import { Router } from 'express';
import crypto from 'node:crypto';
import { CONFIG, hasAmap, hasAi } from '../config.js';
import { getConversation, getGuide, getUserById, fromJson } from '../db.js';
import { query } from '../mysql.js';
import { asyncRoute } from '../lib/async-route.js';

/**
 * 只读数据后台：所有接口都需要独立的 admin token，与普通用户会话完全隔离。
 * 密码来自 ADMIN_PASSWORD；不配置时整个后台保持关闭状态。
 */
export const adminApi = Router();

const SESSION_MS = Math.max(1, CONFIG.admin.sessionHours) * 3600 * 1000;
const SECRET = crypto
  .createHash('sha256')
  .update(`peigexing-admin|${CONFIG.admin.password}`)
  .digest();

const failedLogins = new Map();
const MAX_FAILS = 10;
const LOCK_MS = 15 * 60 * 1000;

function adminEnabled() {
  return Boolean(CONFIG.admin.password);
}

function sign(payload) {
  return crypto.createHmac('sha256', SECRET).update(payload).digest('base64url');
}

function issueToken() {
  const payload = Buffer.from(
    JSON.stringify({ exp: Date.now() + SESSION_MS, v: 1 }),
  ).toString('base64url');
  return `${payload}.${sign(payload)}`;
}

function verifyToken(token) {
  const [payload, signature] = String(token || '').split('.');
  if (!payload || !signature) return false;
  const expected = sign(payload);
  const a = Buffer.from(signature);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return false;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString());
    return Number(data.exp) > Date.now();
  } catch {
    return false;
  }
}

function requireAdmin(req, res, next) {
  if (!adminEnabled()) {
    return res.status(503).json({ error: '后台未启用：请先配置 ADMIN_PASSWORD', code: 'ADMIN_DISABLED' });
  }
  const header = String(req.headers.authorization || '');
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (!verifyToken(token)) {
    return res.status(401).json({ error: '管理员登录已过期，请重新登录', code: 'ADMIN_UNAUTHORIZED' });
  }
  next();
}

function pageOf(query) {
  const limit = Math.min(Math.max(Number(query.limit) || 20, 1), 50);
  const offset = Math.max(Number(query.offset) || 0, 0);
  return { limit, offset };
}

function dayKeys(n = 7) {
  const out = [];
  const today = new Date();
  for (let i = n - 1; i >= 0; i -= 1) {
    const d = new Date(today.getTime() - i * 86400000);
    out.push(d.toISOString().slice(0, 10));
  }
  return out;
}

function num(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

/* ------------------------------ 公共接口 ------------------------------ */

adminApi.get('/admin/config', (req, res) => {
  res.json({ enabled: adminEnabled(), sessionHours: CONFIG.admin.sessionHours });
});

adminApi.post(
  '/admin/login',
  asyncRoute(async (req, res) => {
    if (!adminEnabled()) {
      return res.status(503).json({ error: '后台未启用：请先配置 ADMIN_PASSWORD', code: 'ADMIN_DISABLED' });
    }
    const ip = req.ip || req.socket?.remoteAddress || 'unknown';
    const rec = failedLogins.get(ip);
    if (rec && rec.until > Date.now()) {
      return res.status(429).json({ error: '尝试次数过多，请稍后再试' });
    }

    const password = String(req.body?.password || '');
    const a = Buffer.from(password);
    const b = Buffer.from(CONFIG.admin.password);
    const ok = a.length === b.length && crypto.timingSafeEqual(a, b);
    if (!ok) {
      const next = rec && rec.until <= Date.now() ? { fails: 0, until: 0 } : rec || { fails: 0, until: 0 };
      next.fails += 1;
      if (next.fails >= MAX_FAILS) {
        next.until = Date.now() + LOCK_MS;
        next.fails = 0;
      }
      failedLogins.set(ip, next);
      return res.status(401).json({ error: '密码不正确' });
    }

    failedLogins.delete(ip);
    res.json({ token: issueToken(), expiresAt: Date.now() + SESSION_MS });
  }),
);

/* 以下接口全部需要管理员身份 */
adminApi.use('/admin', requireAdmin);

/* ------------------------------ 总览 ------------------------------ */

adminApi.get(
  '/admin/overview',
  asyncRoute(async (req, res) => {
    const tables = ['guides', 'users', 'comments', 'messages', 'conversations', 'ai_chats', 'sessions'];
    const countEntries = await Promise.all(
      tables.map((t) => query(`SELECT COUNT(*) AS n FROM ${t}`)),
    );
    const counts = Object.fromEntries(tables.map((t, i) => [t, num(countEntries[i][0]?.n)]));

    const activeSessions = await query('SELECT COUNT(*) AS n FROM sessions WHERE expires_at > ?', [
      Date.now(),
    ]);
    const sums = await query(
      `SELECT
         COALESCE(SUM(CAST(COALESCE(JSON_UNQUOTE(JSON_EXTRACT(stats, '$.views')), 0) AS UNSIGNED)), 0) AS views,
         COALESCE(SUM(CAST(COALESCE(JSON_UNQUOTE(JSON_EXTRACT(stats, '$.likes')), 0) AS UNSIGNED)), 0) AS likes,
         COALESCE(SUM(CAST(COALESCE(JSON_UNQUOTE(JSON_EXTRACT(stats, '$.collects')), 0) AS UNSIGNED)), 0) AS collects
       FROM guides`,
    );

    const days = dayKeys(7);
    const trendRows = await Promise.all(
      ['guides', 'users', 'comments', 'messages'].map((table) =>
        query(
          `SELECT LEFT(created_at, 10) AS day, COUNT(*) AS n FROM ${table}
           WHERE created_at >= ? GROUP BY LEFT(created_at, 10)`,
          [days[0]],
        ),
      ),
    );
    const trends = days.map((day, i) => {
      const point = { day: day.slice(5), label: `${Number(day.slice(5, 7))}/${Number(day.slice(8, 10))}` };
      ['guides', 'users', 'comments', 'messages'].forEach((table, j) => {
        point[table] = num(trendRows[j].find((r) => r.day === day)?.n);
      });
      return point;
    });

    const hotRows = await query(
      `SELECT id, title, city, cover, created_at,
         CAST(COALESCE(JSON_UNQUOTE(JSON_EXTRACT(stats, '$.views')), 0) AS UNSIGNED) AS views,
         CAST(COALESCE(JSON_UNQUOTE(JSON_EXTRACT(stats, '$.likes')), 0) AS UNSIGNED) AS likes,
         CAST(COALESCE(JSON_UNQUOTE(JSON_EXTRACT(stats, '$.collects')), 0) AS UNSIGNED) AS collects
       FROM guides ORDER BY likes DESC, views DESC LIMIT 6`,
    );

    const cityRows = await query(
      "SELECT city, COUNT(*) AS n FROM guides WHERE city <> '' GROUP BY city ORDER BY n DESC LIMIT 8",
    );
    const tagRows = await query('SELECT tags FROM guides');
    const tagCount = new Map();
    for (const row of tagRows) {
      for (const tag of fromJson(row.tags, [])) {
        tagCount.set(tag, (tagCount.get(tag) || 0) + 1);
      }
    }
    const tags = [...tagCount.entries()]
      .map(([name, n]) => ({ name, n }))
      .sort((a, b) => b.n - a.n)
      .slice(0, 8);

    const [recentComments, recentUsers, recentGuides] = await Promise.all([
      query(
        `SELECT c.id, c.text, c.created_at, c.guide_id, c.attraction_id, c.user_id,
                u.name AS user_name,
                COALESCE(g.title, CONCAT('景点 · ', a.name), '内容已删除') AS guide_title
         FROM comments c
         LEFT JOIN users u ON u.id = c.user_id
         LEFT JOIN guides g ON g.id = c.guide_id
         LEFT JOIN attractions a ON a.id = c.attraction_id
         ORDER BY c.created_at DESC LIMIT 6`,
      ),
      query('SELECT id, name, email, created_at FROM users ORDER BY created_at DESC LIMIT 6'),
      query('SELECT id, title, city, created_at FROM guides ORDER BY created_at DESC LIMIT 6'),
    ]);

    res.json({
      counts: { ...counts, activeSessions: num(activeSessions[0]?.n) },
      stats: {
        views: num(sums[0]?.views),
        likes: num(sums[0]?.likes),
        collects: num(sums[0]?.collects),
      },
      trends,
      hotGuides: hotRows.map((r) => ({
        id: r.id,
        title: r.title,
        city: r.city,
        cover: r.cover || null,
        views: num(r.views),
        likes: num(r.likes),
        collects: num(r.collects),
        createdAt: r.created_at,
      })),
      cities: cityRows.map((r) => ({ name: r.city, n: num(r.n) })),
      tags,
      recent: {
        comments: recentComments,
        users: recentUsers,
        guides: recentGuides,
      },
    });
  }),
);

/* ------------------------------ 系统状态 ------------------------------ */

adminApi.get(
  '/admin/system',
  asyncRoute(async (req, res) => {
    const rows = await query(
      `SELECT table_name AS name, table_rows AS rows_approx,
              ROUND(data_length / 1024 / 1024, 2) AS data_mb,
              ROUND(index_length / 1024 / 1024, 2) AS index_mb
       FROM information_schema.tables
       WHERE table_schema = ? AND table_name IN ('guides','users','sessions','conversations','messages','ai_chats','comments','app_stats')
       ORDER BY data_length DESC`,
      [CONFIG.mysql.database],
    );
    res.json({
      now: new Date().toISOString(),
      node: process.version,
      uptimeSeconds: Math.round(process.uptime()),
      mysql: { database: CONFIG.mysql.database, host: CONFIG.mysql.host, port: CONFIG.mysql.port },
      services: {
        amap: hasAmap(),
        ai: hasAi(),
        aiModel: hasAi() ? CONFIG.ai.model : 'Mock',
        mail: Boolean(CONFIG.mail.host && CONFIG.mail.user),
        signaling: true,
      },
      tables: rows.map((r) => ({
        name: r.name,
        rows: num(r.rows_approx),
        dataMb: num(r.data_mb),
        indexMb: num(r.index_mb),
      })),
    });
  }),
);

/* ------------------------------ 攻略 ------------------------------ */

adminApi.get(
  '/admin/guides',
  asyncRoute(async (req, res) => {
    const { limit, offset } = pageOf(req.query);
    const q = String(req.query.q || '').trim();
    const city = String(req.query.city || '').trim();
    const status = String(req.query.status || '').trim();
    const sort = req.query.sort === 'hot' ? 'hot' : 'new';
    const where = [];
    const args = [];
    if (q) {
      where.push('(title LIKE ? OR city LIKE ? OR excerpt LIKE ?)');
      args.push(`%${q}%`, `%${q}%`, `%${q}%`);
    }
    if (city) {
      where.push('city = ?');
      args.push(city);
    }
    if (status) {
      where.push('status = ?');
      args.push(status);
    }
    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const order =
      sort === 'hot'
        ? "CAST(COALESCE(JSON_UNQUOTE(JSON_EXTRACT(stats, '$.likes')), 0) AS UNSIGNED) DESC"
        : 'created_at DESC';

    const [rows, total] = await Promise.all([
      query(
        `SELECT id, title, excerpt, city, scene, cover, author_id, stats, status, source_url, created_at, updated_at
         FROM guides ${whereSql} ORDER BY ${order} LIMIT ? OFFSET ?`,
        [...args, limit, offset],
      ),
      query(`SELECT COUNT(*) AS n FROM guides ${whereSql}`, args),
    ]);
    const cities = await query('SELECT city, COUNT(*) AS n FROM guides GROUP BY city ORDER BY n DESC');

    res.json({
      total: num(total[0]?.n),
      items: rows.map((r) => ({
        id: r.id,
        title: r.title,
        excerpt: r.excerpt || '',
        city: r.city,
        scene: r.scene,
        cover: r.cover || null,
        authorId: r.author_id || null,
        stats: fromJson(r.stats, {}),
        status: r.status,
        sourceUrl: r.source_url || null,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
      })),
      cities: cities.map((c) => ({ name: c.city, n: num(c.n) })),
    });
  }),
);

adminApi.get(
  '/admin/guides/:id',
  asyncRoute(async (req, res) => {
    const guide = await getGuide(req.params.id);
    if (!guide) return res.status(404).json({ error: '攻略不存在' });
    res.json({ guide });
  }),
);

/* ------------------------------ 用户 ------------------------------ */

adminApi.get(
  '/admin/users',
  asyncRoute(async (req, res) => {
    const { limit, offset } = pageOf(req.query);
    const q = String(req.query.q || '').trim();
    const whereSql = q ? 'WHERE (name LIKE ? OR email LIKE ? OR id LIKE ?)' : '';
    const args = q ? [`%${q}%`, `%${q}%`, `%${q}%`] : [];
    const [rows, total] = await Promise.all([
      query(
        `SELECT u.id, u.name, u.email, u.avatar_color, u.avatar, u.bio, u.is_system, u.created_at,
                (SELECT COUNT(*) FROM guides g WHERE g.author_id = u.id) AS guide_count,
                JSON_LENGTH(u.favorites) AS favorites_count,
                JSON_LENGTH(u.following) AS following_count,
                (SELECT COUNT(*) FROM users f WHERE JSON_CONTAINS(f.following, JSON_QUOTE(u.id))) AS followers_count
         FROM users u ${whereSql} ORDER BY u.created_at DESC LIMIT ? OFFSET ?`,
        [...args, limit, offset],
      ),
      query(`SELECT COUNT(*) AS n FROM users ${whereSql}`, args),
    ]);
    res.json({
      total: num(total[0]?.n),
      items: rows.map((r) => ({
        id: r.id,
        name: r.name,
        email: r.email || null,
        avatarColor: r.avatar_color,
        avatar: r.avatar || null,
        bio: r.bio || '',
        system: Boolean(r.is_system),
        createdAt: r.created_at,
        guideCount: num(r.guide_count),
        favoritesCount: num(r.favorites_count),
        followingCount: num(r.following_count),
        followersCount: num(r.followers_count),
      })),
    });
  }),
);

adminApi.get(
  '/admin/users/:id',
  asyncRoute(async (req, res) => {
    const user = await getUserById(req.params.id);
    if (!user) return res.status(404).json({ error: '用户不存在' });
    const [guides, followers] = await Promise.all([
      query('SELECT id, title, city, created_at FROM guides WHERE author_id = ? ORDER BY created_at DESC LIMIT 20', [
        req.params.id,
      ]),
      query('SELECT id, name FROM users WHERE JSON_CONTAINS(following, ?)', [JSON.stringify(user.id)]),
    ]);
    res.json({
      user,
      guides,
      followers: followers.map((f) => ({ id: f.id, name: f.name })),
    });
  }),
);

/* ------------------------------ 评论 ------------------------------ */

adminApi.get(
  '/admin/comments',
  asyncRoute(async (req, res) => {
    const { limit, offset } = pageOf(req.query);
    const q = String(req.query.q || '').trim();
    const whereSql = q ? 'WHERE c.text LIKE ?' : '';
    const args = q ? [`%${q}%`] : [];
    const [rows, total] = await Promise.all([
      query(
        `SELECT c.id, c.guide_id, c.attraction_id, c.user_id, c.text, c.images, c.parent_id, c.created_at,
                u.name AS user_name, g.title AS guide_title, a.name AS attraction_name
         FROM comments c
         LEFT JOIN users u ON u.id = c.user_id
         LEFT JOIN guides g ON g.id = c.guide_id
         LEFT JOIN attractions a ON a.id = c.attraction_id
         ${whereSql} ORDER BY c.created_at DESC LIMIT ? OFFSET ?`,
        [...args, limit, offset],
      ),
      query(`SELECT COUNT(*) AS n FROM comments c ${whereSql}`, args),
    ]);
    res.json({
      total: num(total[0]?.n),
      items: rows.map((r) => ({
        id: r.id,
        guideId: r.guide_id || null,
        attractionId: r.attraction_id || null,
        guideTitle: r.guide_title
          || (r.attraction_name ? `景点 · ${r.attraction_name}` : '（内容已删除）'),
        userId: r.user_id,
        userName: r.user_name || r.user_id,
        text: r.text,
        images: fromJson(r.images, []),
        parentId: r.parent_id || null,
        createdAt: r.created_at,
      })),
    });
  }),
);

/* ------------------------------ 私信 ------------------------------ */

adminApi.get(
  '/admin/conversations',
  asyncRoute(async (req, res) => {
    const { limit, offset } = pageOf(req.query);
    const q = String(req.query.q || '').trim();
    const [rows, total, userRows] = await Promise.all([
      query(
        `SELECT c.id, c.member_a, c.member_b, c.created_at,
                (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = c.id) AS message_count,
                (SELECT text FROM messages m WHERE m.conversation_id = c.id ORDER BY seq DESC LIMIT 1) AS last_text,
                (SELECT created_at FROM messages m WHERE m.conversation_id = c.id ORDER BY seq DESC LIMIT 1) AS last_at
         FROM conversations c
         ${q ? 'WHERE c.id LIKE ?' : ''}
         ORDER BY COALESCE((SELECT created_at FROM messages m WHERE m.conversation_id = c.id ORDER BY seq DESC LIMIT 1), c.created_at) DESC
         LIMIT ? OFFSET ?`,
        q ? [`%${q}%`, limit, offset] : [limit, offset],
      ),
      query(`SELECT COUNT(*) AS n FROM conversations ${q ? 'WHERE id LIKE ?' : ''}`, q ? [`%${q}%`] : []),
      query('SELECT id, name FROM users'),
    ]);
    const names = new Map(userRows.map((u) => [u.id, u.name]));
    res.json({
      total: num(total[0]?.n),
      items: rows.map((r) => ({
        id: r.id,
        members: [
          { id: r.member_a, name: names.get(r.member_a) || '已注销用户' },
          { id: r.member_b, name: names.get(r.member_b) || '已注销用户' },
        ],
        messageCount: num(r.message_count),
        lastText: r.last_text || '',
        lastAt: r.last_at || r.created_at,
        createdAt: r.created_at,
      })),
    });
  }),
);

adminApi.get(
  '/admin/conversations/:id',
  asyncRoute(async (req, res) => {
    const conv = await getConversation(req.params.id);
    if (!conv) return res.status(404).json({ error: '会话不存在' });
    const rows = await query('SELECT id, name FROM users');
    const names = Object.fromEntries(rows.map((u) => [u.id, u.name]));
    const messages = conv.messages.slice(-50).map((m) => ({
      id: m.id,
      senderId: m.senderId,
      senderName: names[m.senderId] || '未知用户',
      text: m.text || '',
      audio: m.audio || null,
      image: m.image || null,
      sticker: m.sticker || null,
      createdAt: m.createdAt,
    }));
    res.json({
      conversation: {
        id: conv.id,
        members: conv.members.map((id) => ({ id, name: names[id] || '已注销用户' })),
        createdAt: conv.createdAt,
        messageCount: conv.messages.length,
      },
      messages,
    });
  }),
);

/* ------------------------------ AI 对话 ------------------------------ */

adminApi.get(
  '/admin/ai-chats',
  asyncRoute(async (req, res) => {
    const { limit, offset } = pageOf(req.query);
    const q = String(req.query.q || '').trim();
    const whereSql = q ? 'WHERE (c.title LIKE ? OR u.name LIKE ?)' : '';
    const args = q ? [`%${q}%`, `%${q}%`] : [];
    const [rows, total] = await Promise.all([
      query(
        `SELECT c.id, c.user_id, c.title, c.created_at, c.updated_at,
                JSON_LENGTH(c.messages) AS message_count, u.name AS user_name
         FROM ai_chats c LEFT JOIN users u ON u.id = c.user_id
         ${whereSql} ORDER BY c.updated_at DESC LIMIT ? OFFSET ?`,
        [...args, limit, offset],
      ),
      query(`SELECT COUNT(*) AS n FROM ai_chats c ${whereSql}`, args),
    ]);
    res.json({
      total: num(total[0]?.n),
      items: rows.map((r) => ({
        id: r.id,
        userId: r.user_id,
        userName: r.user_name || '已注销用户',
        title: r.title,
        messageCount: num(r.message_count),
        createdAt: r.created_at,
        updatedAt: r.updated_at,
      })),
    });
  }),
);

adminApi.get(
  '/admin/ai-chats/:id',
  asyncRoute(async (req, res) => {
    const rows = await query(
      `SELECT c.*, u.name AS user_name FROM ai_chats c LEFT JOIN users u ON u.id = c.user_id WHERE c.id = ? LIMIT 1`,
      [req.params.id],
    );
    if (!rows.length) return res.status(404).json({ error: '对话不存在' });
    const row = rows[0];
    const messages = fromJson(row.messages, []).slice(-30).map((m) => ({
      role: m.role,
      content: String(m.content || '').slice(0, 1200),
    }));
    res.json({
      chat: {
        id: row.id,
        userId: row.user_id,
        userName: row.user_name || '已注销用户',
        title: row.title,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
        messages,
      },
    });
  }),
);
