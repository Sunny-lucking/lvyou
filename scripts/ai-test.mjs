/**
 * 测试真实大模型配置：npm run ai:test -- "大理两天怎么玩"
 * 会读取根目录 .env，直接调一次模型，把失败原因翻译成人话。
 */
import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
for (const file of ['.env', '.env.local']) {
  dotenv.config({ path: path.join(root, file), override: false, quiet: true });
}

const cfg = {
  key: (process.env.AI_API_KEY || '').trim(),
  baseUrl: (process.env.AI_BASE_URL || 'https://api.deepseek.com/v1').replace(/\/+$/, ''),
  model: process.env.AI_MODEL || 'deepseek-chat',
};

/** 与 server/src/config.js 保持一致：支持 AI_EXTRA_HEADERS，opencode.ai 自动补 session 头 */
let extraHeaders = {};
try {
  const raw = (process.env.AI_EXTRA_HEADERS || '').trim();
  if (raw) extraHeaders = JSON.parse(raw);
} catch {
  console.warn('⚠️  AI_EXTRA_HEADERS 不是合法 JSON，已忽略');
}
if (/opencode\.ai/i.test(cfg.baseUrl) && !extraHeaders['x-opencode-session']) {
  extraHeaders['x-opencode-session'] = process.env.AI_SESSION_ID || crypto.randomUUID();
}

const question = process.argv.slice(2).join(' ').trim() || '大理两天怎么玩？';

console.log('— 当前 AI 配置 —');
console.log(`  BASE_URL  ${cfg.baseUrl}`);
console.log(`  MODEL     ${cfg.model}`);
console.log(`  API_KEY   ${cfg.key ? `已填写（${cfg.key.length} 位，${cfg.key.slice(0, 6)}…）` : '(空)'}`);
console.log('');

if (!cfg.key) {
  console.error('❌ AI_API_KEY 是空的，所以现在走的是内置 Mock 回答。');
  console.error('   打开根目录 .env，填上：');
  console.error('     AI_API_KEY=sk-xxxxxxxx');
  console.error('     AI_BASE_URL=https://api.deepseek.com/v1   # 换成你的服务商地址');
  console.error('     AI_MODEL=deepseek-chat');
  console.error('   改完重启 npm run dev 才会生效；也可以先跑本命令验证 Key。');
  process.exit(1);
}

console.log(`正在调用 ${cfg.model} …`);
console.log(`问题：${question}\n`);

const started = Date.now();
let firstTokenAt = 0;

try {
  const res = await fetch(`${cfg.baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${cfg.key}`,
      ...extraHeaders,
    },
    body: JSON.stringify({
      model: cfg.model,
      stream: true,
      temperature: 0.7,
      messages: [
        { role: 'system', content: '你是旅行助手，用中文简短回答。' },
        { role: 'user', content: question },
      ],
    }),
  });

  if (!res.ok || !res.body) {
    const detail = await res.text().catch(() => '');
    console.error(`❌ 调用失败 HTTP ${res.status}`);
    console.error('   ' + detail.slice(0, 400));
    const hints = {
      401: 'API Key 无效或过期。去服务商后台确认 Key，注意别把 sk- 前缀漏掉。',
      402: '余额不足，需要充值。',
      403: '该 Key 没有权限调用这个模型，确认模型名和账号权限。',
      404: '接口地址或模型名不对。检查 AI_BASE_URL（要带 /v1）和 AI_MODEL。',
      429: '请求太频繁或额度用尽，稍后再试。',
    };
    if (hints[res.status]) console.error('   可能原因：' + hints[res.status]);
    process.exit(1);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  let text = '';
  let reasoning = '';
  let chunks = 0;

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    if (!firstTokenAt && value?.length) firstTokenAt = Date.now();
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() || '';
    for (const raw of lines) {
      const line = raw.trim();
      if (!line.startsWith('data:')) continue;
      const data = line.slice(5).trim();
      if (!data || data === '[DONE]') continue;
      try {
        const json = JSON.parse(data);
        const delta = json.choices?.[0]?.delta;
        if (delta?.reasoning_content) reasoning += delta.reasoning_content;
        if (delta?.content) {
          text += delta.content;
          chunks += 1;
        }
      } catch {
        /* 心跳 */
      }
    }
  }

  const ms = Date.now() - started;
  console.log('✅ 调用成功');
  console.log(`   首字延迟   ${firstTokenAt ? firstTokenAt - started : '—'} ms`);
  console.log(`   总耗时     ${ms} ms`);
  console.log(`   流式块数   ${chunks}`);
  if (reasoning) console.log(`   推理内容   ${reasoning.length} 字`);
  console.log('');
  console.log('—— 模型回答 ——');
  console.log(text.trim() || '(空)');
} catch (err) {
  console.error('❌ 请求异常：', err.message);
  if (/ENOTFOUND|EAI_AGAIN/.test(err.message)) {
    console.error('   域名解析失败：AI_BASE_URL 写错了，或需要代理。');
  }
  if (/ECONNREFUSED|ECONNRESET|fetch failed/i.test(err.message)) {
    console.error('   连不上服务器：检查网络、代理，或把 AI_BASE_URL 换成可达地址。');
  }
  process.exit(1);
}
