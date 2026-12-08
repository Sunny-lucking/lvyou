import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './config.js';

export const DATA_DIR = path.join(ROOT, 'server', 'data');
export const UPLOAD_DIR = path.join(ROOT, 'server', 'uploads');
export const DB_FILE = path.join(DATA_DIR, 'db.json');

const EMPTY = {
  version: 1,
  guides: [],
  stats: {},
  users: [],
  sessions: {},
  conversations: [],
  aiChats: [],
};

export function ensureDirs() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  const keep = path.join(UPLOAD_DIR, '.gitkeep');
  if (!fs.existsSync(keep)) fs.writeFileSync(keep, '');
}

let cache = null;

export function readDb() {
  if (cache) return cache;
  ensureDirs();
  if (!fs.existsSync(DB_FILE)) {
    cache = structuredClone(EMPTY);
    writeDb(cache);
    return cache;
  }
  try {
    cache = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
  } catch (err) {
    console.warn('[db] db.json 解析失败，已重置:', err.message);
    cache = structuredClone(EMPTY);
  }
  cache.guides ||= [];
  cache.stats ||= {};
  cache.users ||= [];
  cache.sessions ||= {};
  cache.conversations ||= [];
  cache.aiChats ||= [];
  return cache;
}

export function writeDb(db = cache) {
  ensureDirs();
  const tmp = `${DB_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2), 'utf8');
  fs.renameSync(tmp, DB_FILE);
  cache = db;
}

/** 读-改-写，保证并发写不会互相覆盖内存缓存 */
export function mutate(fn) {
  const db = readDb();
  const result = fn(db);
  writeDb(db);
  return result;
}

export function newId(prefix = 'g') {
  const time = Date.now().toString(36);
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${time}${rand}`;
}
