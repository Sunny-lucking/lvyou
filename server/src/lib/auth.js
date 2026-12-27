import crypto from 'node:crypto';
import {
  getSession,
  insertSession,
  deleteSession,
  getUserById,
  getUserByEmail,
  getUserByPhone,
  upsertUsers,
  newId,
} from '../db.js';

const CODE_TTL = 10 * 60 * 1000; // 验证码 10 分钟
const SESSION_TTL = 30 * 24 * 3600 * 1000; // 登录 30 天

/** 三站共享的会话 Cookie 名（Path=/，供 /gold/、/wodi/ 共用） */
export const SESSION_COOKIE = 'p_session';

/** 解析 Cookie 请求头 */
export function parseCookies(header = '') {
  const out = {};
  for (const part of String(header || '').split(';')) {
    const idx = part.indexOf('=');
    if (idx < 0) continue;
    const key = part.slice(0, idx).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(part.slice(idx + 1).trim());
    } catch {
      out[key] = part.slice(idx + 1).trim();
    }
  }
  return out;
}

/** 从请求中提取会话 token：共享 Cookie 优先（三站统一登录态），其次 Bearer（脚本 / 旧客户端兼容） */
export function tokenFromRequest(req) {
  const cookie = parseCookies(req.headers.cookie)[SESSION_COOKIE] || '';
  if (cookie) return cookie;
  const header = req.headers.authorization || '';
  if (header.startsWith('Bearer ')) {
    const token = header.slice(7).trim();
    if (token) return token;
  }
  return '';
}

/** 共享 Cookie 属性：线上 HTTPS 自动 Secure，本地 HTTP 不加 Secure */
export function sessionCookieOptions(req) {
  const host = String(req.headers.host || '');
  const isLocal = /^(localhost|127\.0\.0\.1|\[::1\])(:|$)/i.test(host);
  const forwardedProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
  const secure = process.env.COOKIE_SECURE
    ? process.env.COOKIE_SECURE !== '0'
    : !isLocal || forwardedProto === 'https';
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure,
    path: '/',
    maxAge: SESSION_TTL,
  };
}

/** email -> { code, expiresAt, tries } */
const codes = new Map();

const COLORS = ['#ff2b4e', '#f97316', '#0ea5e9', '#16a34a', '#7c3aed', '#e11d48', '#0d9488'];

export function normalizeEmail(input) {
  return String(input || '').trim().toLowerCase();
}

export function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
}

/** 中国大陆手机号：去掉空格、连字符和 +86 前缀 */
export function normalizePhone(input) {
  let digits = String(input || '').replace(/\D/g, '');
  if (digits.length === 13 && digits.startsWith('86')) digits = digits.slice(2);
  return digits;
}

export function isValidPhone(phone) {
  return /^1[3-9]\d{9}$/.test(phone);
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

export function checkSendRate(email, label = '邮箱') {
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
    return { ok: false, error: `这个${label}获取验证码太频繁了，请一小时后再试` };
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

export async function findOrCreateUser(email) {
  let user = await getUserByEmail(email);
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
      following: [],
      createdAt: new Date().toISOString(),
    };
    await upsertUsers([user]);
  }
  return user;
}

/** 手机号登录：不存在则自动注册一个手机号账号（邮箱为空，后续可在「我的」里绑定邮箱） */
export async function findOrCreateUserByPhone(phone) {
  let user = await getUserByPhone(phone);
  if (!user) {
    user = {
      id: newId('u'),
      email: null,
      phone,
      name: `旅友${phone.slice(-4)}`,
      avatarColor: colorFor(phone),
      avatar: null,
      bio: '旅行记录者',
      favorites: [],
      following: [],
      createdAt: new Date().toISOString(),
    };
    await upsertUsers([user]);
  }
  return user;
}

export async function issueSession(userId) {
  const token = crypto.randomBytes(24).toString('hex');
  await insertSession(token, userId, Date.now() + SESSION_TTL);
  return token;
}

export async function userFromToken(token) {
  if (!token) return null;
  const session = await getSession(token);
  if (!session) return null;
  if (session.expiresAt < Date.now()) {
    await deleteSession(token);
    return null;
  }
  return getUserById(session.userId);
}

export async function destroySession(token) {
  if (!token) return;
  await deleteSession(token);
}

export function publicUser(user) {
  if (!user) return null;
  return {
    id: user.id,
    email: user.email,
    phone: user.phone || null,
    name: user.name,
    avatarColor: user.avatarColor,
    avatar: user.avatar || null,
    bio: user.bio || '',
    favorites: user.favorites || [],
    following: user.following || [],
  };
}

/** 解析 Authorization: Bearer <token> 或共享 Cookie */
export async function authMiddleware(req, res, next) {
  try {
    const token = tokenFromRequest(req);
    req.token = token;
    req.user = await userFromToken(token);
    next();
  } catch (err) {
    next(err);
  }
}

export function requireAuth(req, res, next) {
  if (!req.user) {
    return res.status(401).json({ error: '请先登录', code: 'UNAUTHORIZED' });
  }
  next();
}
