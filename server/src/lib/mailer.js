import nodemailer from 'nodemailer';
import { CONFIG } from '../config.js';

let transporter = null;

export function isMailConfigured() {
  const m = CONFIG.mail;
  return Boolean(m.host && m.user && m.pass && m.from);
}

function getTransporter() {
  if (transporter) return transporter;
  const m = CONFIG.mail;

  transporter = nodemailer.createTransport({
    host: m.host,
    port: m.port,
    secure: m.secure, // 465 用 true；587/25 用 false
    auth: { user: m.user, pass: m.pass },
    pool: true,
    maxConnections: 1,
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
    tls: { rejectUnauthorized: false },
  });

  return transporter;
}

function esc(str) {
  return String(str).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
}

function renderHtml(code, ttlMinutes) {
  return `<!doctype html>
<html lang="zh-CN"><body style="margin:0;padding:0;background:#f6f6f8;">
  <div style="max-width:520px;margin:0 auto;padding:32px 20px;font-family:-apple-system,'PingFang SC','Microsoft YaHei',sans-serif;">
    <div style="display:flex;align-items:center;gap:8px;margin-bottom:22px;">
      <span style="display:inline-block;width:34px;height:34px;border-radius:10px;background:#ff2b4e;color:#fff;font-size:18px;font-weight:700;line-height:34px;text-align:center;">行</span>
      <span style="font-size:17px;font-weight:700;color:#1b1b1f;">培歌行</span>
    </div>
    <div style="background:#fff;border-radius:16px;padding:26px 22px;border:1px solid #eeeef2;">
      <p style="margin:0 0 6px;font-size:14px;color:#4b4b53;">你的登录验证码</p>
      <p style="margin:0;font-size:34px;font-weight:800;letter-spacing:8px;color:#ff2b4e;">${esc(code)}</p>
      <p style="margin:16px 0 0;font-size:13px;line-height:1.7;color:#7a7a84;">
        验证码 ${ttlMinutes} 分钟内有效，只能使用一次。<br />
        如果不是你本人操作，忽略这封邮件即可，账号不会被登录。
      </p>
    </div>
    <p style="margin:18px 0 0;font-size:12px;color:#9b9ba4;text-align:center;">
      这封邮件由培歌行自动发送，请勿直接回复。
    </p>
  </div>
</body></html>`;
}

function renderText(code, ttlMinutes) {
  return `你的培歌行登录验证码：${code}

${ttlMinutes} 分钟内有效，只能使用一次。
如果不是你本人操作，忽略这封邮件即可。
`;
}

/**
 * 发送登录验证码
 * @returns {Promise<{messageId?: string, accepted?: string[]}>}
 */
export async function sendVerifyCode(to, code, ttlMinutes = 10) {
  const m = CONFIG.mail;
  const info = await getTransporter().sendMail({
    from: `"${m.fromName}" <${m.from}>`,
    to,
    ...(m.replyTo ? { replyTo: m.replyTo } : {}),
    subject: `${code} 是你的培歌行登录验证码`,
    text: renderText(code, ttlMinutes),
    html: renderHtml(code, ttlMinutes),
    headers: { 'X-Entity-Ref-ID': `${Date.now()}` },
  });

  return { messageId: info.messageId, accepted: info.accepted };
}
