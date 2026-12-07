import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/** 仓库根目录（server/src/../..） */
export const ROOT = path.resolve(__dirname, '../..');

// 统一读取仓库根目录的 .env / .env.local，前后端共用一份配置
for (const file of ['.env', '.env.local']) {
  dotenv.config({ path: path.join(ROOT, file), override: false, quiet: true });
}

export const CONFIG = {
  port: Number(process.env.PORT || 8787),
  amap: {
    key: (process.env.AMAP_WEB_SERVICE_KEY || '').trim(),
    jsKey: (process.env.VITE_AMAP_KEY || '').trim(),
  },
  ai: {
    key: (process.env.AI_API_KEY || '').trim(),
    baseUrl: (process.env.AI_BASE_URL || 'https://api.deepseek.com/v1').replace(/\/+$/, ''),
    model: process.env.AI_MODEL || 'deepseek-chat',
  },
  // 邮件：SMTP（QQ/163/企业邮箱/阿里云邮件推送都支持）
  mail: {
    host: (process.env.SMTP_HOST || '').trim(),
    port: Number(process.env.SMTP_PORT || 465),
    secure: String(process.env.SMTP_SECURE ?? 'true').toLowerCase() !== 'false',
    user: (process.env.SMTP_USER || '').trim(),
    pass: (process.env.SMTP_PASS || '').trim(),
    from: (process.env.MAIL_FROM || process.env.SMTP_USER || '').trim(),
    fromName: process.env.MAIL_FROM_NAME || '培歌行',
    replyTo: (process.env.MAIL_REPLY_TO || '').trim(),
  },
};

export const hasAmap = () => CONFIG.amap.key.length > 0;
export const hasAi = () => CONFIG.ai.key.length > 0;
