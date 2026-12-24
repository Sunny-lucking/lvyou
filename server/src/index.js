import express from 'express';
import cors from 'cors';
import fs from 'node:fs';
import path from 'node:path';
import { CONFIG, ROOT, hasAmap, hasAi } from './config.js';
import {
  ensureDirs,
  countGuides,
  upsertGuides,
  getGuideIdsByPrefix,
  deleteGuidesByIds,
  UPLOAD_DIR,
} from './db.js';
import { ensureSchema } from './mysql.js';
import { asyncRoute } from './lib/async-route.js';
import { guidesApi } from './routes/guides.js';
import { routeApi } from './routes/route-api.js';
import { aiApi } from './routes/ai.js';
import { uploadApi } from './routes/upload.js';
import { authApi } from './routes/auth.js';
import { usersApi } from './routes/users.js';
import { messagesApi } from './routes/messages.js';
import { commentsApi } from './routes/comments.js';
import { aiChatsApi } from './routes/ai-chats.js';
import { recommendApi } from './routes/recommend.js';
import { attractionsApi } from './routes/attractions.js';
import { adminApi } from './routes/admin.js';
import { attachSignaling } from './signaling.js';
import { authMiddleware } from './lib/auth.js';
import { ensureSeedUsers } from './lib/users.js';

ensureDirs();
await ensureSchema();

// 首次启动自动灌入种子数据，避免空库
if ((await countGuides()) === 0) {
  const { GUIDES } = await import('./seed-data.js');
  const { EXTRA_GUIDES } = await import('./seed-extra.js');
  const all = [...GUIDES, ...EXTRA_GUIDES].map((g) => ({
    ...g,
    updatedAt: g.createdAt,
    status: 'published',
  }));
  await upsertGuides(all);
  console.log(`[db] 已自动写入 ${all.length} 篇种子攻略`);
}

// 已有数据时，补齐/刷新示例攻略（用户自己发的不会被覆盖）
// 默认不再自动重建：避免已经删掉的示例攻略在每次启动时被复活。
// 需要恢复示例攻略时，用 SEED_SYNC=1 启动一次即可。
if (process.env.SEED_SYNC === '1') {
  const { EXTRA_GUIDES } = await import('./seed-extra.js');
  const autoIds = await getGuideIdsByPrefix('g_auto_');
  const missingGuides = EXTRA_GUIDES.filter((g) => !autoIds.includes(g.id));
  if (missingGuides.length || autoIds.length !== EXTRA_GUIDES.length) {
    await deleteGuidesByIds(autoIds);
    await upsertGuides(EXTRA_GUIDES);
    const total = await countGuides();
    console.log(`[db] 示例攻略已同步：新增 ${missingGuides.length} 篇（共 ${total} 篇）`);
  }
}

// 补齐种子作者的用户记录（主页、粉丝关系要用）
const addedUsers = await ensureSeedUsers();
if (addedUsers > 0) console.log(`[db] 已补齐 ${addedUsers} 个种子作者账号`);

const app = express();
app.disable('x-powered-by');
app.use(cors());
app.use(express.json({ limit: '8mb' }));

app.use('/uploads', express.static(UPLOAD_DIR, { maxAge: '7d' }));

// 解析 Bearer token，给所有接口挂上 req.user（不强制登录）
app.use(authMiddleware);

app.get(
  '/api/health',
  asyncRoute(async (req, res) => {
    res.json({
      ok: true,
      time: new Date().toISOString(),
      amap: hasAmap(),
      ai: hasAi(),
      guides: await countGuides(),
    });
  }),
);

app.use('/api', guidesApi);
app.use('/api', routeApi);
app.use('/api', aiApi);
app.use('/api', uploadApi);
app.use('/api', authApi);
app.use('/api', usersApi);
app.use('/api', messagesApi);
app.use('/api', commentsApi);
app.use('/api', aiChatsApi);
app.use('/api', recommendApi);
app.use('/api', attractionsApi);
app.use('/api', adminApi);

// 生产模式：直接用后端托管前端构建产物
const distDir = path.join(ROOT, 'web', 'dist');
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.get(/^\/(?!api|uploads).*/, (req, res) => {
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

app.use('/api', (req, res) => res.status(404).json({ error: '接口不存在' }));

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  console.error('[error]', err);
  res.status(500).json({ error: err.message || '服务器内部错误' });
});

const server = app.listen(CONFIG.port, () => {
  const flags = [
    'MySQL=已连接',
    hasAmap() ? '高德Web服务=已配置' : '高德Web服务=未配置(路线为模拟生成)',
    hasAi() ? `AI=${CONFIG.ai.model}` : 'AI=Mock',
    '语音通话信令=/signal',
  ];
  console.log(`\n  培歌行 API 已启动  http://localhost:${CONFIG.port}`);
  console.log(`  ${flags.join('  |  ')}\n`);
});

// WebRTC 语音通话信令（复用同一个 HTTP server 处理 /signal 的 WebSocket 升级）
attachSignaling(server);
