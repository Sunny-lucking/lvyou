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

// 公共免费邮箱不做品牌显示名，避免「品牌名 + 公共邮箱」被判为伪装发件人。
// 换成自有企业域名（如 noreply@yourdomain.com）时会自动保留品牌显示名。
const FREE_MAIL_DOMAINS = new Set([
  'qq.com', 'foxmail.com', '163.com', '126.com', 'yeah.net',
  'gmail.com', 'outlook.com', 'hotmail.com', 'live.com',
  'sina.com', 'sohu.com', '139.com', '189.cn',
]);

function fromHeader(m) {
  const domain = String(m.from || '').split('@')[1]?.toLowerCase() || '';
  if (FREE_MAIL_DOMAINS.has(domain) || !m.fromName) return m.from;
  return `"${m.fromName}" <${m.from}>`;
}

function renderHtml(code, ttlMinutes) {
  return `<!doctype html>
<html lang="zh-CN"><body style="margin:0;padding:0;background:#f6f6f8;">
  <div style="max-width:520px;margin:0 auto;padding:32px 20px;font-family:-apple-system,'PingFang SC','Microsoft YaHei',sans-serif;">
    <div style="background:#fff;border-radius:16px;padding:26px 22px;border:1px solid #eeeef2;">
      <p style="margin:0 0 6px;font-size:14px;color:#4b4b53;">您的验证码</p>
      <p style="margin:0;font-size:34px;font-weight:800;letter-spacing:8px;color:#ff2b4e;">${esc(code)}</p>
      <p style="margin:16px 0 0;font-size:13px;line-height:1.7;color:#7a7a84;">
        请在 ${ttlMinutes} 分钟内使用，此验证码仅可使用一次。<br />
        若非本人操作，请忽略此邮件。
      </p>
    </div>
    <p style="margin:18px 0 0;font-size:12px;color:#9b9ba4;text-align:center;">
      培歌行 · 此邮件由系统自动发送
    </p>
  </div>
</body></html>`;
}

function renderText(code, ttlMinutes) {
  return `您的验证码：${code}

请在 ${ttlMinutes} 分钟内使用，此验证码仅可使用一次。
若非本人操作，请忽略此邮件。

培歌行
`;
}

/**
 * 发送登录验证码
 * @returns {Promise<{messageId?: string, accepted?: string[]}>}
 */
export async function sendVerifyCode(to, code, ttlMinutes = 10) {
  const m = CONFIG.mail;
  const info = await getTransporter().sendMail({
    from: fromHeader(m),
    to,
    ...(m.replyTo ? { replyTo: m.replyTo } : {}),
    subject: `培歌行验证码 ${code}`,
    text: renderText(code, ttlMinutes),
    html: renderHtml(code, ttlMinutes),
    headers: {
      // 明确标记为系统自动邮件，降低被判为营销/钓鱼邮件的概率
      'Auto-Submitted': 'auto-generated',
      'X-Auto-Response-Suppress': 'All',
      'List-Unsubscribe': `<mailto:${m.from}?subject=unsubscribe>`,
    },
  });

  return { messageId: info.messageId, accepted: info.accepted };
}
