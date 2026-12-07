import { GUIDES } from './seed-data.js';
import { EXTRA_GUIDES } from './seed-extra.js';
import { readDb, writeDb, DB_FILE } from './db.js';
import { ensureSeedUsers } from './lib/users.js';

const force = process.argv.includes('--force');
const db = readDb();

if (db.guides.length > 0 && !force) {
  console.log(`数据库已有 ${db.guides.length} 篇攻略，跳过种子写入。`);
  console.log('要覆盖请执行：npm run seed:force');
  process.exit(0);
}

db.guides = [...GUIDES, ...EXTRA_GUIDES].map((g) => ({
  ...g,
  updatedAt: g.createdAt,
  status: 'published',
}));
writeDb(db);
ensureSeedUsers();

console.log(`已写入 ${db.guides.length} 篇种子攻略 -> ${DB_FILE}`);
