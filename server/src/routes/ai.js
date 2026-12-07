import { Router } from 'express';
import { CONFIG, hasAi } from '../config.js';
import { readDb } from '../db.js';
import { composeMockAnswer, FOLLOW_UPS } from '../lib/ai-mock.js';

export const aiApi = Router();

const SYSTEM_PROMPT = `你是「培歌行」App 里的 AI 旅行助手，语气像一位走过很多路的博主朋友：真诚、具体、不浮夸。
回答要求：
1. 用中文，结构清晰，可以用 markdown 小标题和短列表；
2. 给出可执行的路线（地点顺序）、交通方式（步行/骑行/公交/驾车）、每段大概耗时和人均花费；
3. 如果用户没给城市或天数，先问清楚，不要编造；
4. 不要输出与旅行无关的话题。`;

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
  send(res, 'meta', { mock: true, sources: answer.sources });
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

async function streamReal(res, messages, signal) {
  const url = `${CONFIG.ai.baseUrl}/chat/completions`;
  const upstream = await fetch(url, {
    method: 'POST',
    signal,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${CONFIG.ai.key}`,
    },
    body: JSON.stringify({
      model: CONFIG.ai.model,
      stream: true,
      temperature: 0.7,
      messages: [{ role: 'system', content: SYSTEM_PROMPT }, ...messages],
    }),
  });

  if (!upstream.ok || !upstream.body) {
    const detail = await upstream.text().catch(() => '');
    throw new Error(`AI 上游错误 ${upstream.status}: ${detail.slice(0, 200)}`);
  }

  send(res, 'meta', { mock: false });

  const reader = upstream.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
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
        const delta = json.choices?.[0]?.delta?.content;
        if (delta) send(res, 'delta', { delta });
      } catch {
        /* 忽略无法解析的心跳行 */
      }
    }
  }
  send(res, 'done', { mock: false });
  res.end();
}

aiApi.get('/ai/suggestions', (req, res) => {
  res.json({ items: FOLLOW_UPS, mock: !hasAi() });
});

aiApi.post('/ai/chat', async (req, res) => {
  const incoming = Array.isArray(req.body?.messages) ? req.body.messages : [];
  const messages = incoming
    .filter((m) => m && typeof m.content === 'string' && (m.role === 'user' || m.role === 'assistant'))
    .slice(-12)
    .map((m) => ({ role: m.role, content: m.content.slice(0, 4000) }));

  const question = [...messages].reverse().find((m) => m.role === 'user')?.content || '';
  sseSetup(res);

  if (!hasAi()) {
    const db = readDb();
    await streamMock(res, composeMockAnswer(question, db.guides));
    return;
  }

  const controller = new AbortController();
  req.on('close', () => controller.abort());

  try {
    await streamReal(res, messages, controller.signal);
  } catch (err) {
    if (controller.signal.aborted) return;
    console.warn('[ai] 调用真实模型失败，回退 Mock:', err.message);
    const db = readDb();
    send(res, 'meta', { mock: true, fallback: true, error: err.message });
    await streamMock(res, composeMockAnswer(question, db.guides));
  }
});
