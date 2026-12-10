import { query, ensureSchema } from './mysql.js';
import { countGuides, upsertGuides } from './db.js';
import { GUIDES } from './seed-data.js';
import { EXTRA_GUIDES } from './seed-extra.js';
import { ensureSeedUsers } from './lib/users.js';

await ensureSchema();

const force = process.argv.includes('--force');
const existing = await countGuides();
if (existing > 0 && !force) {
  console.log(`数据库已有 ${existing} 篇攻略，跳过种子写入。`);
  console.log('要覆盖请执行：npm run seed:force');
  process.exit(0);
}

await query('DELETE FROM guides');
const guides = [...GUIDES, ...EXTRA_GUIDES].map((g) => ({
  ...g,
  updatedAt: g.createdAt,
  status: 'published',
}));
await upsertGuides(guides);
await ensureSeedUsers();

console.log(`已写入 ${guides.length} 篇种子攻略 -> MySQL 表 guides`);
process.exit(0);
