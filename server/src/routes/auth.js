import { Router } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { updateUser, UPLOAD_DIR, getUserByEmail } from '../db.js';
import {
  normalizeEmail,
  isValidEmail,
  normalizePhone,
  isValidPhone,
  issueCode,
  revokeCode,
  checkSendRate,
  verifyCode,
  findOrCreateUser,
  findOrCreateUserByPhone,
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
import { hasPnvsOneClick, hasPnvsSms } from '../config.js';
import {
  PnvsError,
  getH5AuthToken,
  getPhoneBySpToken,
  sendSmsVerifyCode,
  checkSmsVerifyCode,
} from '../lib/aliyun-pnvs.js';
import { mergeAccounts } from '../lib/account-merge.js';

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
    if (isBadRecipientMailError(err)) {
      return res.status(400).json({ error: '该邮箱不存在或地址拼写有误，请检查邮箱地址后重试' });
    }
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

/* ---------------- 手机号登录（阿里云号码认证：H5 一键登录 + 短信验证码） ---------------- */

/** 邮件服务商返回「收件人不存在」类错误（如 QQ 邮箱 550 non-existent account） */
function isBadRecipientMailError(err) {
  const msg = String(err?.message || '');
  if (/non-existent account|recipient address|mailbox (not found|unavailable|does not exist)|user not found|no such user|recipient.*not exist/i.test(msg)) {
    return true;
  }
  return /\b550\b/.test(msg) && /recipient|account|mailbox|user/i.test(msg);
}

function pnvsFail(res, err) {
  if (err instanceof PnvsError) {
    return res.status(err.status || 502).json({ error: err.message, code: err.code || undefined });
  }
  return res.status(502).json({ error: err?.message || '阿里云认证服务异常' });
}

/** 获取 H5 一键登录鉴权 token（accessToken + jwtToken） */
authApi.post('/auth/oneclick/token', async (req, res) => {
  if (!hasPnvsOneClick()) return res.status(503).json({ error: '一键登录尚未配置' });
  try {
    res.json(await getH5AuthToken());
  } catch (err) {
    pnvsFail(res, err);
  }
});

/** H5 一键登录：用 SDK 返回的 spToken 换手机号，首次登录自动注册并建立会话 */
authApi.post('/auth/oneclick/login', async (req, res) => {
  if (!hasPnvsOneClick()) return res.status(503).json({ error: '一键登录尚未配置' });
  const spToken = typeof req.body?.spToken === 'string' ? req.body.spToken.trim() : '';
  if (!spToken) return res.status(400).json({ error: '缺少一键登录凭证，请重试' });
  try {
    const mobile = await getPhoneBySpToken(spToken);
    if (!isValidPhone(mobile)) {
      return res.status(400).json({ error: '获取到的手机号格式异常，请改用短信验证码登录' });
    }
    const user = await findOrCreateUserByPhone(mobile);
    const token = await issueSession(user.id);
    res.cookie(SESSION_COOKIE, token, sessionCookieOptions(req));
    res.json({ token, user: publicUser(user) });
  } catch (err) {
    pnvsFail(res, err);
  }
});

/** 发送短信验证码（登录 / 注册） */
authApi.post('/auth/phone/code', async (req, res) => {
  if (!hasPnvsSms()) return res.status(503).json({ error: '短信登录尚未配置' });
  const phone = normalizePhone(req.body?.phone);
  if (!isValidPhone(phone)) return res.status(400).json({ error: '请输入正确的 11 位手机号' });
  const rateCheck = checkSendRate(`sms:${phone}`, '手机号');
  if (!rateCheck.ok) return res.status(429).json({ error: rateCheck.error });
  try {
    const result = await sendSmsVerifyCode(phone);
    res.json({
      ok: true,
      phone,
      ttl: 300,
      sent: true,
      ...(result.devCode ? { devCode: result.devCode } : {}),
    });
  } catch (err) {
    pnvsFail(res, err);
  }
});

/** 短信验证码登录 / 注册：手机号首次登录自动创建账号 */
authApi.post('/auth/phone/login', async (req, res) => {
  if (!hasPnvsSms()) return res.status(503).json({ error: '短信登录尚未配置' });
  const phone = normalizePhone(req.body?.phone);
  const code = String(req.body?.code || '').trim();
  if (!isValidPhone(phone)) return res.status(400).json({ error: '请输入正确的 11 位手机号' });
  if (!/^\d{4,8}$/.test(code)) return res.status(400).json({ error: '请输入短信验证码' });
  try {
    const passed = await checkSmsVerifyCode(phone, code);
    if (!passed) return res.status(400).json({ error: '验证码不正确或已过期' });
    const user = await findOrCreateUserByPhone(phone);
    const token = await issueSession(user.id);
    res.cookie(SESSION_COOKIE, token, sessionCookieOptions(req));
    res.json({ token, user: publicUser(user) });
  } catch (err) {
    pnvsFail(res, err);
  }
});

/* ---------------- 绑定 / 更换邮箱（手机号注册的账号可在这里绑定邮箱） ---------------- */

/** 给待绑定的邮箱发送验证码（手机号新账号绑定已注册邮箱时，验证后会自动合并原账号数据） */
authApi.post('/auth/bind-email/code', requireAuth, async (req, res) => {
  const email = normalizeEmail(req.body?.email);
  if (!isValidEmail(email)) return res.status(400).json({ error: '请输入正确的邮箱地址' });
  if (email === req.user.email) return res.status(400).json({ error: '当前账号已绑定这个邮箱' });
  const owner = await getUserByEmail(email);
  if (owner && owner.id !== req.user.id) {
    // 已有账号的邮箱：只有「还未绑定邮箱的手机号账号」才能走合并绑定
    if (req.user.email) return res.status(409).json({ error: '该邮箱已被其他账号绑定' });
    if (owner.system) return res.status(409).json({ error: '该邮箱已绑定系统账号，无法合并' });
    if (owner.phone && owner.phone !== req.user.phone) {
      return res.status(409).json({ error: '该邮箱对应的账号已绑定其他手机号，无法合并' });
    }
  }

  const key = `bind:${email}`;
  const rateCheck = checkSendRate(key);
  if (!rateCheck.ok) return res.status(429).json({ error: rateCheck.error });

  const mailEnabled = isMailConfigured();
  const code = issueCode(key, { log: !mailEnabled });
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
    console.log(`[auth] 绑定邮箱验证码已发送 -> ${email} (${info.messageId})`);
    res.json({ ok: true, email, ttl: 600, sent: true });
  } catch (err) {
    revokeCode(key);
    console.error('[auth] 绑定邮箱验证码发送失败', err.message);
    if (isBadRecipientMailError(err)) {
      return res.status(400).json({ error: '该邮箱不存在或地址拼写有误，请检查邮箱地址后重试' });
    }
    res.status(502).json({ error: '验证码邮件发送失败，请稍后重试' });
  }
});

/** 校验邮箱验证码并绑定到当前账号；若邮箱已有老账号且当前是手机号新账号，则合并数据并切换到老账号会话 */
authApi.post('/auth/bind-email', requireAuth, async (req, res) => {
  const email = normalizeEmail(req.body?.email);
  if (!isValidEmail(email)) return res.status(400).json({ error: '请输入正确的邮箱地址' });
  if (email === req.user.email) return res.status(400).json({ error: '当前账号已绑定这个邮箱' });

  const key = `bind:${email}`;
  const check = verifyCode(key, req.body?.code);
  if (!check.ok) return res.status(400).json({ error: check.error });

  const owner = await getUserByEmail(email);
  if (owner && owner.id !== req.user.id) {
    if (req.user.email) return res.status(409).json({ error: '该邮箱已被其他账号绑定' });
    if (owner.system) return res.status(409).json({ error: '该邮箱已绑定系统账号，无法合并' });
    if (owner.phone && owner.phone !== req.user.phone) {
      return res.status(409).json({ error: '该邮箱对应的账号已绑定其他手机号，无法合并' });
    }
    try {
      // 手机号新账号的数据并入原邮箱账号，保留原账号 id 与历史数据，并回绑手机号
      const merged = await mergeAccounts({ fromUserId: req.user.id, toUserId: owner.id });
      const token = await issueSession(owner.id);
      res.cookie(SESSION_COOKIE, token, sessionCookieOptions(req));
      return res.json({ user: publicUser(merged), merged: true });
    } catch (err) {
      if (err?.status) return res.status(err.status).json({ error: err.message });
      throw err;
    }
  }

  try {
    const updated = await updateUser(req.user.id, { email });
    if (!updated) return res.status(404).json({ error: '用户不存在' });
    res.json({ user: publicUser(updated) });
  } catch (err) {
    if (err?.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ error: '该邮箱已被其他账号绑定' });
    }
    throw err;
  }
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
