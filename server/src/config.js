import dotenv from 'dotenv';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/** 仓库根目录（server/src/../..） */
export const ROOT = path.resolve(__dirname, '../..');

// 统一读取仓库根目录的 .env / .env.local，前后端共用一份配置
for (const file of ['.env', '.env.local']) {
  dotenv.config({ path: path.join(ROOT, file), override: false, quiet: true });
}

/** 解析 AI_EXTRA_HEADERS（JSON 对象），给需要自定义头的服务商用 */
function parseExtraHeaders() {
  const raw = (process.env.AI_EXTRA_HEADERS || '').trim();
  if (!raw) return {};
  try {
    const obj = JSON.parse(raw);
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return {};
    return Object.fromEntries(
      Object.entries(obj)
        .filter(([, v]) => typeof v === 'string' || typeof v === 'number')
        .map(([k, v]) => [k, String(v)]),
    );
  } catch {
    console.warn('[config] AI_EXTRA_HEADERS 不是合法 JSON，已忽略');
    return {};
  }
}

const AI_BASE_URL = (process.env.AI_BASE_URL || 'https://api.deepseek.com/v1').replace(/\/+$/, '');
const AI_EXTRA_HEADERS = parseExtraHeaders();

// opencode.ai 的 Go 订阅端点要求带 x-opencode-session，否则 400 MissingSessionID。
// 没显式配置时，用进程内固定的 UUID，等价于「一个会话」。
if (/opencode\.ai/i.test(AI_BASE_URL) && !AI_EXTRA_HEADERS['x-opencode-session']) {
  AI_EXTRA_HEADERS['x-opencode-session'] = process.env.AI_SESSION_ID || randomUUID();
}

export const CONFIG = {
  port: Number(process.env.PORT || 8787),
  amap: {
    key: (process.env.AMAP_WEB_SERVICE_KEY || '').trim(),
    jsKey: (process.env.VITE_AMAP_KEY || '').trim(),
  },
  ai: {
    key: (process.env.AI_API_KEY || '').trim(),
    baseUrl: AI_BASE_URL,
    model: process.env.AI_MODEL || 'deepseek-chat',
    timeoutMs: Number(process.env.AI_TIMEOUT_MS || 60000),
    headers: AI_EXTRA_HEADERS,
  },
  // MySQL：所有业务数据的持久化存储
  mysql: {
    host: (process.env.MYSQL_HOST || '127.0.0.1').trim(),
    port: Number(process.env.MYSQL_PORT || 3306),
    user: (process.env.MYSQL_USER || 'root').trim(),
    password: process.env.MYSQL_PASSWORD || '',
    database: (process.env.MYSQL_DATABASE || 'peigexing').trim(),
    connectionLimit: Number(process.env.MYSQL_POOL_LIMIT || 10),
  },
  // 邮件：SMTP（QQ/163/企业邮箱/阿里云邮件推送都支持）
  // 后台管理：未设置密码时 /admin 关闭，避免数据裸奔
  admin: {
    password: (process.env.ADMIN_PASSWORD || '').trim(),
    sessionHours: Number(process.env.ADMIN_SESSION_HOURS || 12),
  },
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
  // 阿里云号码认证服务（PNVS）：H5 一键登录 + 短信验证码登录
  pnvs: {
    accessKeyId: (process.env.ALIYUN_ACCESS_KEY_ID || process.env.ALIBABA_CLOUD_ACCESS_KEY_ID || '').trim(),
    accessKeySecret: (process.env.ALIYUN_ACCESS_KEY_SECRET || process.env.ALIBABA_CLOUD_ACCESS_KEY_SECRET || '').trim(),
    sceneCode: (process.env.PNVS_SCENE_CODE || '').trim(),
    pageUrl: (process.env.PNVS_PAGE_URL || 'https://123.249.108.2/').trim(),
    origin: (process.env.PNVS_ORIGIN || 'https://123.249.108.2').trim(),
    smsSignName: (process.env.SMS_SIGN_NAME || '').trim(),
    smsTemplateCode: (process.env.SMS_TEMPLATE_CODE || '').trim(),
    smsTemplateParam: (process.env.SMS_TEMPLATE_PARAM || '{"code":"##code##","min":"5"}').trim(),
    smsDebugCode: process.env.SMS_DEBUG_CODE === '1',
    endpoint: (process.env.PNVS_ENDPOINT || 'dypnsapi.aliyuncs.com').trim(),
  },
};

export const hasAmap = () => CONFIG.amap.key.length > 0;
export const hasAi = () => CONFIG.ai.key.length > 0;

/** 阿里云号码认证：H5 一键登录是否可用 */
export const hasPnvsOneClick = () =>
  Boolean(CONFIG.pnvs.accessKeyId && CONFIG.pnvs.accessKeySecret && CONFIG.pnvs.sceneCode);

/** 阿里云短信认证是否可用 */
export const hasPnvsSms = () =>
  Boolean(
    CONFIG.pnvs.accessKeyId &&
      CONFIG.pnvs.accessKeySecret &&
      CONFIG.pnvs.smsSignName &&
      CONFIG.pnvs.smsTemplateCode,
  );
