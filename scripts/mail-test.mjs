/**
 * 测试 SMTP 配置：npm run mail:test -- 你的邮箱@qq.com
 * 会读取根目录 .env，发一封真实测试邮件，并把失败原因翻译成人话。
 */
import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import nodemailer from 'nodemailer';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
for (const file of ['.env', '.env.local']) {
  dotenv.config({ path: path.join(root, file), override: false, quiet: true });
}

const to = process.argv[2] || process.env.SMTP_USER || '';
const cfg = {
  host: (process.env.SMTP_HOST || '').trim(),
  port: Number(process.env.SMTP_PORT || 465),
  secure: String(process.env.SMTP_SECURE ?? 'true').toLowerCase() !== 'false',
  user: (process.env.SMTP_USER || '').trim(),
  pass: (process.env.SMTP_PASS || '').trim(),
  from: (process.env.MAIL_FROM || process.env.SMTP_USER || '').trim(),
  fromName: process.env.MAIL_FROM_NAME || '旅小书',
};

console.log('— 当前 SMTP 配置 —');
console.log(`  HOST   ${cfg.host || '(空)'}`);
console.log(`  PORT   ${cfg.port}  SECURE ${cfg.secure}`);
console.log(`  USER   ${cfg.user || '(空)'}`);
console.log(`  PASS   ${cfg.pass ? '已填写（' + cfg.pass.length + ' 位）' : '(空)'}`);
console.log(`  FROM   ${cfg.from || '(空)'}`);
console.log('');

if (!cfg.host || !cfg.user || !cfg.pass) {
  console.error('❌ 还没配置 SMTP，所以现在不会发邮件（登录页会直接显示验证码）。');
  console.error('   打开根目录 .env，填好这些再看：');
  console.error('     SMTP_HOST=smtp.qq.com');
  console.error('     SMTP_PORT=465');
  console.error('     SMTP_SECURE=true');
  console.error('     SMTP_USER=你的邮箱@qq.com');
  console.error('     SMTP_PASS=QQ邮箱的授权码（不是登录密码）');
  console.error('     MAIL_FROM=你的邮箱@qq.com');
  console.error('   改完重启 npm run dev 才会生效。');
  process.exit(1);
}

if (!to) {
  console.error('❌ 没给收件人。用法：npm run mail:test -- 你的邮箱@qq.com');
  process.exit(1);
}

const transporter = nodemailer.createTransport({
  host: cfg.host,
  port: cfg.port,
  secure: cfg.secure,
  auth: { user: cfg.user, pass: cfg.pass },
  connectionTimeout: 10_000,
  greetingTimeout: 10_000,
  socketTimeout: 20_000,
  tls: { rejectUnauthorized: false },
});

console.log(`正在连接 ${cfg.host}:${cfg.port} …`);
try {
  const info = await transporter.sendMail({
    from: `"${cfg.fromName}" <${cfg.from}>`,
    to,
    subject: '旅小书 SMTP 测试邮件',
    text: `这是一封测试邮件。\n\n如果你收到了，说明 SMTP 配置成功，登录验证码会正常发到邮箱。\n\n发送时间：${new Date().toLocaleString()}`,
    html: `<div style="font-family:-apple-system,'PingFang SC',sans-serif;padding:24px;">
      <p style="font-size:15px;color:#1b1b1f;font-weight:700;">旅小书 SMTP 测试</p>
      <p style="font-size:13px;color:#4b4b53;line-height:1.8;">
        如果你收到了这封邮件，说明 SMTP 配置成功，登录验证码会正常发到邮箱。<br />
        发送时间：${new Date().toLocaleString()}
      </p>
    </div>`,
  });
  console.log('✅ 发送成功');
  console.log(`   messageId: ${info.messageId}`);
  console.log(`   accepted:  ${JSON.stringify(info.accepted)}`);
  console.log(`   rejected:  ${JSON.stringify(info.rejected)}`);
  console.log('');
  console.log('如果收件箱里没有，先看垃圾邮件/广告邮件文件夹。');
} catch (err) {
  console.error('❌ 发送失败:', err.code || '', err.message);
  const hints = {
    ECONNREFUSED: '端口上没有服务在监听：SMTP_HOST/SMTP_PORT 写错了，或者本地没起收信服务器。',
    EAUTH: '账号或授权码不对。QQ 邮箱要在「设置-账户」里开启 SMTP 并生成授权码，不能用登录密码。',
    '535': '授权码错误（535）。确认用的是 16 位授权码，且 SMTP_USER 和 MAIL_FROM 是同一个邮箱。',
    ETIMEDOUT: '连接超时。检查端口：465 需要 SMTP_SECURE=true；587/25 需要 false；也可能是网络/防火墙拦截。',
    ESOCKET: '连接被断开。常见于端口与 SSL 设置不匹配，465 用 secure=true，587 用 false。',
    EENVELOPE: '发件人或收件人被拒绝。QQ 要求 MAIL_FROM 与 SMTP_USER 完全一致。',
    ENOTFOUND: '域名解析失败，检查 SMTP_HOST 是否写错。',
    '501': '发件地址被拒绝。QQ 邮箱要求 MAIL_FROM 与 SMTP_USER 完全一致。',
  };
  const hay = `${err.code || ''} ${err.message || ''}`;
  const key = Object.keys(hints).find((k) => hay.includes(k));
  if (key) console.error('   可能原因：' + hints[key]);
  process.exit(1);
}
