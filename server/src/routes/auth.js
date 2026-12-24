import { Router } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { updateUser, UPLOAD_DIR } from '../db.js';
import {
  normalizeEmail,
  isValidEmail,
  issueCode,
  revokeCode,
  checkSendRate,
  verifyCode,
  findOrCreateUser,
  issueSession,
  destroySession,
  publicUser,
  requireAuth,
  SESSION_COOKIE,
  sessionCookieOptions,
  parseCookies,
  tokenFromRequest,
  userFromToken,
} from '../lib/auth.js';
import { isMailConfigured, sendVerifyCode } from '../lib/mailer.js';

export const authApi = Router();

/**
 * 发送验证码
 * - 配了 SMTP：真的发邮件，接口只回 { sent: true }
 * - 没配 SMTP：演示模式，把验证码直接返回给前端
 */
authApi.post('/auth/code', async (req, res) => {
  const email = normalizeEmail(req.body?.email);
  if (!isValidEmail(email)) {
    return res.status(400).json({ error: '请输入正确的邮箱地址' });
  }

  const rateCheck = checkSendRate(email);
  if (!rateCheck.ok) {
    return res.status(429).json({ error: rateCheck.error });
  }

  const mailEnabled = isMailConfigured();
  const code = issueCode(email, { log: !mailEnabled });

  if (!mailEnabled) {
    return res.json({
      ok: true,
      email,
      ttl: 600,
      devCode: code,
      hint: '演示模式：没有接邮件服务，验证码直接显示在页面上',
    });
  }

  try {
    const info = await sendVerifyCode(email, code);
    console.log(`[auth] 验证码邮件已发送 -> ${email} (${info.messageId})`);
    return res.json({ ok: true, email, ttl: 600, sent: true });
  } catch (err) {
    revokeCode(email);
    console.error('[auth] 验证码邮件发送失败:', err.message);
    return res.status(502).json({
      error: '验证码邮件发送失败，请稍后重试；如果一直失败请联系管理员检查 SMTP 配置',
    });
  }
});

authApi.post('/auth/login', async (req, res) => {
  const email = normalizeEmail(req.body?.email);
  const code = req.body?.code;

  if (!isValidEmail(email)) {
    return res.status(400).json({ error: '请输入正确的邮箱地址' });
  }

  const check = verifyCode(email, code);
  if (!check.ok) return res.status(400).json({ error: check.error });

  const user = await findOrCreateUser(email);
  const token = await issueSession(user.id);

  // 三站共享登录态：Path=/ 让 /gold/、/wodi/ 自动带上这张会话 Cookie
  res.cookie(SESSION_COOKIE, token, sessionCookieOptions(req));
  res.json({ token, user: publicUser(user) });
});

authApi.get('/auth/me', (req, res) => {
  res.json({ user: publicUser(req.user) });
});

/** 供同机游戏后端内网验票（仅 loopback 可调用，可选共享密钥） */
authApi.get('/auth/verify', async (req, res) => {
  const remote = String(req.socket.remoteAddress || '');
  const isLoopback = /^(127\.|::1$|::ffff:127\.)/.test(remote);
  const secret = (process.env.AUTH_INTERNAL_SECRET || '').trim();
  const secretOk = !secret || req.headers['x-internal-token'] === secret;
  if (!isLoopback || !secretOk) {
    return res.status(403).json({ error: '禁止访问' });
  }
  const token = tokenFromRequest(req);
  const user = token ? await userFromToken(token) : null;
  if (!user) {
    return res.status(401).json({ error: '请先登录', code: 'UNAUTHORIZED' });
  }
  res.json({ user: publicUser(user) });
});

authApi.post('/auth/logout', async (req, res) => {
  // Cookie 与 Bearer 可能指向不同会话（旧客户端同时携带），一起销毁，避免遗漏残留会话
  const tokens = new Set();
  if (req.token) tokens.add(req.token);
  const cookieToken = parseCookies(req.headers.cookie)[SESSION_COOKIE];
  if (cookieToken) tokens.add(cookieToken);
  const header = req.headers.authorization || '';
  if (header.startsWith('Bearer ')) {
    const bearer = header.slice(7).trim();
    if (bearer) tokens.add(bearer);
  }
  await Promise.all([...tokens].map((token) => destroySession(token)));
  res.clearCookie(SESSION_COOKIE, {
    path: '/',
    sameSite: 'lax',
    secure: sessionCookieOptions(req).secure,
  });
  res.json({ ok: true });
});

/** 更新昵称 / 简介 / 头像 */
authApi.patch('/auth/profile', requireAuth, async (req, res) => {
  const rawName = req.body?.name;
  const rawBio = req.body?.bio;
  const rawAvatar = req.body?.avatar;

  const name = typeof rawName === 'string' ? rawName.trim() : undefined;
  const bio = typeof rawBio === 'string' ? rawBio.trim() : undefined;

  if (typeof name === 'string' && (name.length < 1 || name.length > 16)) {
    return res.status(400).json({ error: '昵称需要 1-16 个字' });
  }
  if (typeof bio === 'string' && bio.length > 60) {
    return res.status(400).json({ error: '简介最多 60 个字' });
  }

  let avatar;
  if (typeof rawAvatar === 'string' && rawAvatar.trim()) {
    const value = rawAvatar.trim();
    // 只接受本站上传或 http(s) 图片地址
    if (!/^\/uploads\/[\w.-]+$/.test(value) && !/^https?:\/\//.test(value)) {
      return res.status(400).json({ error: '头像地址不合法' });
    }
    avatar = value;
  } else if (rawAvatar === null || rawAvatar === '') {
    avatar = null;
  }

  const previousAvatar = req.user.avatar || null;

  const patch = {};
  if (typeof name === 'string') patch.name = name;
  if (typeof bio === 'string') patch.bio = bio;
  if (avatar !== undefined) patch.avatar = avatar;
  const updated = await updateUser(req.user.id, patch);

  if (!updated) return res.status(404).json({ error: '用户不存在' });

  // 换头像时把旧图片删掉，避免 uploads 里堆垃圾
  if (
    avatar !== undefined &&
    previousAvatar &&
    previousAvatar !== avatar &&
    previousAvatar.startsWith('/uploads/')
  ) {
    try {
      const file = path.join(UPLOAD_DIR, path.basename(previousAvatar));
      if (fs.existsSync(file)) fs.unlinkSync(file);
    } catch {
      /* 删不掉不影响主流程 */
    }
  }

  res.json({ user: publicUser(updated) });
});
