import crypto from 'node:crypto';
import { readDb, mutate, newId } from '../db.js';

const CODE_TTL = 10 * 60 * 1000; // 验证码 10 分钟
const SESSION_TTL = 30 * 24 * 3600 * 1000; // 登录 30 天

/** email -> { code, expiresAt, tries } */
const codes = new Map();

const COLORS = ['#ff2b4e', '#f97316', '#0ea5e9', '#16a34a', '#7c3aed', '#e11d48', '#0d9488'];

export function normalizeEmail(input) {
  return String(input || '').trim().toLowerCase();
}

export function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
}

export function issueCode(email, { log = true } = {}) {
  const code = String(crypto.randomInt(100000, 1000000));
  codes.set(email, { code, expiresAt: Date.now() + CODE_TTL, tries: 0 });
  if (log) console.log(`[auth] 验证码 ${email} -> ${code}`);
  return code;
}

export function revokeCode(email) {
  codes.delete(email);
}

/* 发送频率限制：同一邮箱 60 秒一次、每小时 5 次 */
const rate = new Map();

export function checkSendRate(email) {
  const now = Date.now();
  const rec = rate.get(email) || { lastAt: 0, count: 0, windowStart: now };

  const wait = 60_000 - (now - rec.lastAt);
  if (rec.lastAt && wait > 0) {
    return { ok: false, error: `请 ${Math.ceil(wait / 1000)} 秒后再获取验证码` };
  }

  if (now - rec.windowStart > 3_600_000) {
    rec.windowStart = now;
    rec.count = 0;
  }
  if (rec.count >= 5) {
    return { ok: false, error: '这个邮箱获取验证码太频繁了，请一小时后再试' };
  }

  rec.count += 1;
  rec.lastAt = now;
  rate.set(email, rec);
  return { ok: true };
}

export function verifyCode(email, input) {
  const rec = codes.get(email);
  if (!rec) return { ok: false, error: '验证码已过期，请重新获取' };
  if (Date.now() > rec.expiresAt) {
    codes.delete(email);
    return { ok: false, error: '验证码已过期，请重新获取' };
  }
  if (rec.tries >= 5) {
    codes.delete(email);
    return { ok: false, error: '尝试次数过多，请重新获取验证码' };
  }
  if (rec.code !== String(input || '').trim()) {
    rec.tries += 1;
    return { ok: false, error: '验证码不正确' };
  }
  codes.delete(email);
  return { ok: true };
}

function colorFor(email) {
  let h = 0;
  for (const ch of email) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return COLORS[h % COLORS.length];
}

export function findOrCreateUser(email) {
  return mutate((db) => {
    let user = db.users.find((u) => u.email === email);
    if (!user) {
      const name = email.split('@')[0].slice(0, 16) || '旅行者';
      user = {
        id: newId('u'),
        email,
        name,
        avatarColor: colorFor(email),
        avatar: null,
        bio: '旅行记录者',
        favorites: [],
        createdAt: new Date().toISOString(),
      };
      db.users.push(user);
    }
    user.favorites ||= [];
    user.following ||= [];
    if (user.avatar === undefined) user.avatar = null;
    return user;
  });
}

export function issueSession(userId) {
  const token = crypto.randomBytes(24).toString('hex');
  mutate((db) => {
    db.sessions[token] = { userId, expiresAt: Date.now() + SESSION_TTL };
  });
  return token;
}

export function userFromToken(token) {
  if (!token) return null;
  const db = readDb();
  const session = db.sessions[token];
  if (!session) return null;
  if (session.expiresAt < Date.now()) {
    mutate((d) => {
      delete d.sessions[token];
    });
    return null;
  }
  return db.users.find((u) => u.id === session.userId) || null;
}

export function destroySession(token) {
  if (!token) return;
  mutate((db) => {
    delete db.sessions[token];
  });
}

export function publicUser(user) {
  if (!user) return null;
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    avatarColor: user.avatarColor,
    avatar: user.avatar || null,
    bio: user.bio || '',
    favorites: user.favorites || [],
    following: user.following || [],
  };
}

/** 解析 Authorization: Bearer <token> */
export function authMiddleware(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  req.token = token;
  req.user = userFromToken(token);
  next();
}

export function requireAuth(req, res, next) {
  if (!req.user) {
    return res.status(401).json({ error: '请先登录', code: 'UNAUTHORIZED' });
  }
  next();
}
