import { Router } from 'express';
import { CONFIG, hasAi } from '../config.js';
import { readDb } from '../db.js';
import { asyncRoute } from '../lib/async-route.js';
import { composeMockAnswer, FOLLOW_UPS } from '../lib/ai-mock.js';
import { retrieveGuides, toContext, toSources } from '../lib/ai-retrieval.js';

export const aiApi = Router();

const SYSTEM_PROMPT = `你是「培歌行」App 里的 AI 旅行助手，语气像一位走过很多路的博主朋友：真诚、具体、不浮夸。

回答要求：
1. 用中文，结构清晰，可以用 markdown 小标题和短列表；
2. 给出可执行的路线（地点顺序）、交通方式（步行/骑行/公交/驾车）、每段大概耗时和人均花费；
3. 如果用户没给城市或天数，先问清楚，不要编造；
4. 不要输出与旅行无关的话题。

下面会给你「社区里已有的攻略」作为参考资料。使用时：
5. 如果参考资料和用户问题相关，优先参考它们给出的地点顺序、交通方式、花费，并在回答里提到「社区里这篇《标题》」这样的说法，让用户知道来源；
6. 参考资料不相关时，用你自己的常识回答，不要硬套；
7. 不要编造参考资料里没有的具体数字（门票、营业时间），不确定就说不确定。`;

const MAX_TURNS = 12;
const MAX_CONTENT = 4000;
const MAX_RETRY = 2;

function sseSetup(res) {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  if (typeof res.flushHeaders === 'function') res.flushHeaders();
}

function send(res, event, payload) {
  if (res.writableEnded) return;
  if (event) res.write(`event: ${event}\n`);
  res.write(`data: ${JSON.stringify(payload)}\n\n`);
}

async function streamMock(res, answer) {
  send(res, 'meta', { mock: true, sources: answer.sources || [] });
  const text = answer.text;
  let i = 0;
  while (i < text.length && !res.writableEnded) {
    const size = 2 + Math.floor(Math.random() * 4);
    const chunk = text.slice(i, i + size);
    i += size;
    send(res, 'delta', { delta: chunk });
    await new Promise((r) => setTimeout(r, 16));
  }
  send(res, 'done', { mock: true });
  res.end();
}

/** 上游失败时区分「能不能重试」 */
function isRetryable(status) {
  return status === 429 || status === 500 || status === 502 || status === 503 || status === 504;
}

/** 把 undici 的 "fetch failed" 翻译成能看懂的中文，并判断是否值得重试 */
function normalizeNetworkError(err) {
  const cause = err?.cause?.code || err?.code || '';
  const host = CONFIG.ai.baseUrl;
  if (cause === 'ENOTFOUND' || /ENOTFOUND|EAI_AGAIN/.test(err.message)) {
    const e = new Error(`域名解析失败：解析不了 ${host}，检查 AI_BASE_URL 是否正确、网络或代理是否正常。`);
    e.fatal = true;
    return e;
  }
  if (cause === 'ECONNREFUSED') {
    const e = new Error(`连接被拒绝：${host} 上没有服务在监听，检查 AI_BASE_URL 的端口。`);
    e.fatal = true;
    return e;
  }
  if (/aborted|timeout/i.test(err.message)) {
    return new Error(`调用模型超时，请稍后重试。`);
  }
  if (/fetch failed/i.test(err.message)) {
    return new Error(`连不上 ${host}：检查网络、代理，或换一个可达的 AI_BASE_URL。`);
  }
  return err;
}

async function callUpstream(messages, signal) {
  const url = `${CONFIG.ai.baseUrl}/chat/completions`;
  let lastError = null;

  for (let attempt = 0; attempt <= MAX_RETRY; attempt += 1) {
    if (signal?.aborted) throw new Error('aborted');

    const timeout = new AbortController();
    const onAbort = () => timeout.abort();
    signal?.addEventListener('abort', onAbort, { once: true });
    const timer = setTimeout(() => timeout.abort(), CONFIG.ai.timeoutMs);

    try {
      const upstream = await fetch(url, {
        method: 'POST',
        signal: timeout.signal,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${CONFIG.ai.key}`,
          ...CONFIG.ai.headers,
        },
        body: JSON.stringify({
          model: CONFIG.ai.model,
          stream: true,
          temperature: 0.7,
          messages,
        }),
      });

      if (!upstream.ok || !upstream.body) {
        const detail = await upstream.text().catch(() => '');
        const err = new Error(describeError(upstream.status, detail));
        err.status = upstream.status;
        if (isRetryable(upstream.status) && attempt < MAX_RETRY) {
          lastError = err;
          clearTimeout(timer);
          await new Promise((r) => setTimeout(r, 600 * (attempt + 1)));
          continue;
        }
        throw err;
      }

      return upstream;
    } catch (err) {
      clearTimeout(timer);
      const aborted = timeout.signal.aborted;
      lastError = aborted ? new Error(`模型响应超时（${Math.round(CONFIG.ai.timeoutMs / 1000)} 秒）`) : normalizeNetworkError(err);
      // 地址/端口不对重试也没用，直接失败，别让用户干等
      if (lastError.fatal) throw lastError;
      if (attempt < MAX_RETRY && !signal?.aborted) {
        await new Promise((r) => setTimeout(r, 600 * (attempt + 1)));
        continue;
      }
      throw lastError;
    } finally {
      signal?.removeEventListener('abort', onAbort);
      clearTimeout(timer);
    }
  }

  throw lastError || new Error('调用模型失败');
}

function describeError(status, detail) {
  const clean = String(detail || '').slice(0, 300);
  if (status === 401) return `API Key 无效或已过期（401）。请检查 AI_API_KEY。${clean}`;
  if (status === 402) return `账户余额不足（402）。${clean}`;
  if (status === 403) return `没有权限调用该模型（403）。${clean}`;
  if (status === 404) return `接口地址或模型名不对（404）。检查 AI_BASE_URL / AI_MODEL。${clean}`;
  if (status === 429) return `请求过于频繁或额度用尽（429）。${clean}`;
  return `上游错误 ${status}：${clean}`;
}

async function streamReal(res, messages, signal) {
  const upstream = await callUpstream(messages, signal);
  send(res, 'meta', { mock: false, model: CONFIG.ai.model });

  const reader = upstream.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  let sentText = false;

  const flushLine = (raw) => {
    const line = raw.trim();
    if (!line.startsWith('data:')) return;
    const data = line.slice(5).trim();
    if (!data || data === '[DONE]') return;

    let json;
    try {
      json = JSON.parse(data);
    } catch {
      return; // 心跳行或半包
    }

    if (json.error) {
      const e = new Error(`模型返回错误：${json.error.message || JSON.stringify(json.error)}`);
      e.fatal = true;
      throw e;
    }

    const choice = json.choices?.[0];
    const delta = choice?.delta;
    if (!delta) return;

    // 推理模型（如 deepseek-reasoner）会单独给 reasoning_content
    if (delta.reasoning_content) {
      send(res, 'thinking', { delta: delta.reasoning_content });
    }
    if (delta.content) {
      sentText = true;
      send(res, 'delta', { delta: delta.content });
    }
  };

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() || '';
    for (const raw of lines) flushLine(raw);
  }
  if (buffer) flushLine(buffer);

  if (!sentText) {
    throw new Error('模型没有返回正文内容（可能只返回了推理过程）');
  }

  send(res, 'done', { mock: false });
  res.end();
}

aiApi.get('/ai/suggestions', (req, res) => {
  res.json({ items: FOLLOW_UPS, mock: !hasAi() });
});

aiApi.get('/ai/status', (req, res) => {
  res.json({
    mock: !hasAi(),
    model: hasAi() ? CONFIG.ai.model : null,
    baseUrl: hasAi() ? CONFIG.ai.baseUrl : null,
  });
});

aiApi.post('/ai/chat', asyncRoute(async (req, res) => {
  const incoming = Array.isArray(req.body?.messages) ? req.body.messages : [];
  const messages = incoming
    .filter((m) => m && typeof m.content === 'string' && (m.role === 'user' || m.role === 'assistant'))
    .slice(-MAX_TURNS)
    .map((m) => ({ role: m.role, content: m.content.slice(0, MAX_CONTENT) }));

  const question = [...messages].reverse().find((m) => m.role === 'user')?.content || '';
  const db = await readDb();

  // 检索社区攻略：Mock 和真实模型共用同一批参考
  const picked = retrieveGuides(question, db.guides, 3);
  const sources = toSources(picked);

  sseSetup(res);

  if (!hasAi()) {
    await streamMock(res, composeMockAnswer(question, db.guides));
    return;
  }

  const payload = messages.slice();
  if (picked.length) {
    // 参考资料作为一条 system 消息插在最前，比塞进用户消息更稳
    payload.unshift({
      role: 'system',
      content: `以下是社区里已有的攻略，供参考：\n\n${toContext(picked)}`,
    });
  }
  payload.unshift({ role: 'system', content: SYSTEM_PROMPT });

  const controller = new AbortController();
  // 注意用 res 而不是 req：req 的 close 在请求体读完时就会触发（body 被 express.json 消费后），
  // 会让上游请求还没开始就被中止。res 的 close 才代表客户端断开或响应已结束。
  res.on('close', () => {
    if (!res.writableEnded) controller.abort();
  });

  try {
    // sources 要等正文开始前就告诉前端，所以先发一次
    send(res, 'sources', { sources });
    await streamReal(res, payload, controller.signal);
  } catch (err) {
    if (controller.signal.aborted || res.writableEnded) return;
    console.warn('[ai] 真实模型调用失败，回退 Mock:', err.message);
    send(res, 'meta', { mock: true, fallback: true, error: err.message, sources });
    await streamMock(res, composeMockAnswer(question, db.guides));
  }
}));
