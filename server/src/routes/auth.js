import { Router } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { mutate, UPLOAD_DIR } from '../db.js';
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

authApi.post('/auth/login', (req, res) => {
  const email = normalizeEmail(req.body?.email);
  const code = req.body?.code;

  if (!isValidEmail(email)) {
    return res.status(400).json({ error: '请输入正确的邮箱地址' });
  }

  const check = verifyCode(email, code);
  if (!check.ok) return res.status(400).json({ error: check.error });

  const user = findOrCreateUser(email);
  const token = issueSession(user.id);

  res.json({ token, user: publicUser(user) });
});

authApi.get('/auth/me', (req, res) => {
  res.json({ user: publicUser(req.user) });
});

authApi.post('/auth/logout', requireAuth, (req, res) => {
  destroySession(req.token);
  res.json({ ok: true });
});

/** 更新昵称 / 简介 / 头像 */
authApi.patch('/auth/profile', requireAuth, (req, res) => {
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

  const updated = mutate((db) => {
    const u = db.users.find((x) => x.id === req.user.id);
    if (!u) return null;
    if (typeof name === 'string') u.name = name;
    if (typeof bio === 'string') u.bio = bio;
    if (avatar !== undefined) u.avatar = avatar;
    return u;
  });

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
