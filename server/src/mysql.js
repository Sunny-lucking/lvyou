import mysql from 'mysql2/promise';
import { CONFIG } from './config.js';

let poolPromise = null;

function escapeIdentifier(name) {
  return String(name).replace(/`/g, '``');
}

function connectionOptions() {
  const { host, port, user, password, connectionLimit } = CONFIG.mysql;
  return {
    host,
    port,
    user,
    password,
    waitForConnections: true,
    connectionLimit,
    queueLimit: 0,
    charset: 'utf8mb4',
    allowPublicKeyRetrieval: true,
  };
}

/** 获取连接池；首次调用时自动创建数据库 */
export async function getPool() {
  if (!poolPromise) {
    poolPromise = (async () => {
      const { database } = CONFIG.mysql;
      const bootstrap = mysql.createPool(connectionOptions());
      try {
        await bootstrap.query(
          `CREATE DATABASE IF NOT EXISTS \`${escapeIdentifier(database)}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`,
        );
      } finally {
        await bootstrap.end();
      }

      const pool = mysql.createPool({ ...connectionOptions(), database });
      await pool.query('SELECT 1');
      return pool;
    })().catch((err) => {
      poolPromise = null;
      throw err;
    });
  }
  return poolPromise;
}

/** 普通查询（自动从连接池取连接） */
export async function query(sql, params = []) {
  const pool = await getPool();
  const [rows] = await pool.execute(sql, params);
  return rows;
}

/** 事务封装：回调里使用传入的 conn 执行 SQL */
export async function transaction(fn) {
  const pool = await getPool();
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const result = await fn(conn);
    await conn.commit();
    return result;
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS users (
    id VARCHAR(64) NOT NULL PRIMARY KEY,
    email VARCHAR(255) NULL UNIQUE,
    phone VARCHAR(32) NULL UNIQUE,
    name VARCHAR(100) NOT NULL DEFAULT '',
    avatar_color VARCHAR(32) NULL,
    avatar TEXT NULL,
    bio VARCHAR(255) NOT NULL DEFAULT '',
    is_system TINYINT(1) NOT NULL DEFAULT 0,
    favorites JSON NOT NULL,
    following JSON NOT NULL,
    created_at VARCHAR(40) NOT NULL,
    INDEX idx_users_created_at (created_at)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS sessions (
    token VARCHAR(128) NOT NULL PRIMARY KEY,
    user_id VARCHAR(64) NOT NULL,
    expires_at BIGINT NOT NULL,
    created_at VARCHAR(40) NOT NULL,
    INDEX idx_sessions_user (user_id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS guides (
    id VARCHAR(64) NOT NULL PRIMARY KEY,
    title VARCHAR(255) NOT NULL,
    excerpt TEXT NULL,
    content LONGTEXT NULL,
    city VARCHAR(100) NOT NULL DEFAULT '',
    scene VARCHAR(64) NOT NULL DEFAULT 'city',
    cover TEXT NULL,
    images JSON NOT NULL,
    tags JSON NOT NULL,
    budget VARCHAR(100) NOT NULL DEFAULT '',
    best_season VARCHAR(100) NOT NULL DEFAULT '',
    duration VARCHAR(100) NOT NULL DEFAULT '',
    author_id VARCHAR(64) NULL,
    author JSON NULL,
    stats JSON NOT NULL,
    route JSON NULL,
    status VARCHAR(32) NOT NULL DEFAULT 'published',
    source_url VARCHAR(512) NULL,
    created_at VARCHAR(40) NOT NULL,
    updated_at VARCHAR(40) NOT NULL,
    INDEX idx_guides_created_at (created_at),
    INDEX idx_guides_author (author_id),
    INDEX idx_guides_city (city)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS conversations (
    id VARCHAR(64) NOT NULL PRIMARY KEY,
    member_a VARCHAR(64) NOT NULL,
    member_b VARCHAR(64) NOT NULL,
    created_at VARCHAR(40) NOT NULL,
    UNIQUE KEY uniq_conversation_pair (member_a, member_b),
    INDEX idx_conversations_a (member_a),
    INDEX idx_conversations_b (member_b)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS messages (
    seq BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    id VARCHAR(64) NOT NULL UNIQUE,
    conversation_id VARCHAR(64) NOT NULL,
    sender_id VARCHAR(64) NOT NULL,
    text TEXT NOT NULL,
    audio JSON NULL,
    image JSON NULL,
    sticker VARCHAR(64) NULL,
    read_by JSON NOT NULL,
    created_at VARCHAR(40) NOT NULL,
    INDEX idx_messages_conversation (conversation_id, seq)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS ai_chats (
    id VARCHAR(64) NOT NULL PRIMARY KEY,
    user_id VARCHAR(64) NOT NULL,
    title VARCHAR(255) NOT NULL DEFAULT '新对话',
    messages JSON NOT NULL,
    created_at VARCHAR(40) NOT NULL,
    updated_at VARCHAR(40) NOT NULL,
    INDEX idx_ai_chats_user_updated (user_id, updated_at)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS comments (
    id VARCHAR(64) NOT NULL PRIMARY KEY,
    guide_id VARCHAR(64) NULL,
    attraction_id VARCHAR(64) NULL,
    user_id VARCHAR(64) NOT NULL,
    text TEXT NOT NULL,
    images JSON NOT NULL,
    parent_id VARCHAR(64) NULL,
    reply_to_user_id VARCHAR(64) NULL,
    created_at VARCHAR(40) NOT NULL,
    INDEX idx_comments_guide (guide_id, created_at),
    INDEX idx_comments_attraction (attraction_id, created_at),
    INDEX idx_comments_user (user_id),
    INDEX idx_comments_parent (parent_id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS app_stats (
    stat_key VARCHAR(64) NOT NULL PRIMARY KEY,
    value JSON NOT NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  // 推荐系统的用户行为埋点：浏览/点赞/收藏/评论/搜索/标签/关注
  `CREATE TABLE IF NOT EXISTS user_events (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    user_id VARCHAR(64) NOT NULL,
    guide_id VARCHAR(64) NULL,
    type VARCHAR(32) NOT NULL,
    value VARCHAR(128) NULL,
    created_at VARCHAR(40) NOT NULL,
    INDEX idx_user_events_user_type (user_id, type, id),
    INDEX idx_user_events_guide (guide_id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  // 国内景点库：核心 POI + 分类/等级/坐标 + 图片，与攻略、足迹打通
  `CREATE TABLE IF NOT EXISTS attractions (
    id VARCHAR(64) NOT NULL PRIMARY KEY,
    name VARCHAR(255) NOT NULL,
    alias VARCHAR(255) NULL,
    province VARCHAR(64) NOT NULL DEFAULT '',
    city VARCHAR(100) NOT NULL DEFAULT '',
    district VARCHAR(100) NOT NULL DEFAULT '',
    address VARCHAR(512) NULL,
    lng DECIMAL(10,6) NULL,
    lat DECIMAL(10,6) NULL,
    category VARCHAR(64) NOT NULL DEFAULT 'other',
    level VARCHAR(16) NOT NULL DEFAULT '',
    rating DECIMAL(3,1) NULL,
    tags JSON NOT NULL,
    intro TEXT NULL,
    cover TEXT NULL,
    images JSON NOT NULL,
    ticket VARCHAR(100) NULL,
    open_hours TEXT NULL,
    best_season VARCHAR(100) NULL,
    duration VARCHAR(100) NULL,
    source VARCHAR(32) NOT NULL DEFAULT 'amap',
    source_id VARCHAR(64) NULL,
    heat_score INT NOT NULL DEFAULT 0,
    status VARCHAR(32) NOT NULL DEFAULT 'published',
    created_at VARCHAR(40) NOT NULL,
    updated_at VARCHAR(40) NOT NULL,
    UNIQUE KEY uniq_attraction_source (source, source_id),
    INDEX idx_attraction_region (province, city, level),
    INDEX idx_attraction_category (category, heat_score),
    INDEX idx_attraction_geo (lng, lat),
    FULLTEXT INDEX ft_attraction_name (name, intro) WITH PARSER ngram
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS attraction_guides (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    attraction_id VARCHAR(64) NOT NULL,
    guide_id VARCHAR(64) NOT NULL,
    rel_type VARCHAR(32) NOT NULL DEFAULT 'related',
    weight INT NOT NULL DEFAULT 0,
    UNIQUE KEY uniq_attraction_guide (attraction_id, guide_id),
    INDEX idx_ag_guide (guide_id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS user_attraction_marks (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    user_id VARCHAR(64) NOT NULL,
    attraction_id VARCHAR(64) NOT NULL,
    status VARCHAR(16) NOT NULL,
    note TEXT NULL,
    images JSON NOT NULL,
    visited_at VARCHAR(40) NULL,
    created_at VARCHAR(40) NOT NULL,
    updated_at VARCHAR(40) NOT NULL,
    UNIQUE KEY uniq_user_attraction (user_id, attraction_id),
    INDEX idx_uam_user (user_id, status),
    INDEX idx_uam_attraction (attraction_id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS poi_cache (
    query_key VARCHAR(255) NOT NULL PRIMARY KEY,
    result JSON NOT NULL,
    expires_at BIGINT NOT NULL,
    created_at VARCHAR(40) NOT NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
];

/** 增量列变更（对已存在的旧表补齐新列，重复执行安全） */
const COLUMN_MIGRATIONS = [
  `ALTER TABLE guides ADD COLUMN source_url VARCHAR(512) NULL`,
  `ALTER TABLE comments ADD COLUMN parent_id VARCHAR(64) NULL`,
  `ALTER TABLE comments ADD COLUMN reply_to_user_id VARCHAR(64) NULL`,
  `ALTER TABLE comments ADD INDEX idx_comments_parent (parent_id)`,
  // 评论挂到景点：guide_id 改为可空并新增 attraction_id
  `ALTER TABLE comments MODIFY guide_id VARCHAR(64) NULL`,
  `ALTER TABLE comments ADD COLUMN attraction_id VARCHAR(64) NULL`,
  `ALTER TABLE comments ADD INDEX idx_comments_attraction (attraction_id, created_at)`,
  // 手机号账号登录（阿里云号码认证）：用户表新增可空唯一的手机号
  `ALTER TABLE users ADD COLUMN phone VARCHAR(32) NULL`,
  `ALTER TABLE users ADD UNIQUE INDEX uniq_users_phone (phone)`,
];

/** 自动建表（幂等） */
export async function ensureSchema() {
  for (const sql of SCHEMA) {
    await query(sql);
  }
  for (const sql of COLUMN_MIGRATIONS) {
    try {
      await query(sql);
    } catch (err) {
      if (err.code !== 'ER_DUP_FIELDNAME' && err.code !== 'ER_DUP_KEYNAME') throw err;
    }
  }
}
