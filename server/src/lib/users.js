import { getUsers, upsertUsers } from '../db.js';
import { SEED_USERS } from '../seed-data.js';

/** 启动时补齐种子作者的用户记录，保证他们的主页/粉丝数可用 */
export async function ensureSeedUsers() {
  const existing = await getUsers();
  const known = new Set(existing.map((u) => u.id));
  const missing = SEED_USERS.filter((seed) => !known.has(seed.id)).map((seed) => ({
    ...seed,
    favorites: seed.favorites || [],
    following: seed.following || [],
  }));
  if (missing.length) await upsertUsers(missing);
  return missing.length;
}

export function findUser(db, id) {
  return (db.users || []).find((u) => u.id === id) || null;
}

export function followersOf(db, userId) {
  return (db.users || []).filter((u) => (u.following || []).includes(userId));
}

/** 列表里用的精简用户卡片 */
export function publicCard(user, viewer) {
  return {
    id: user.id,
    name: user.name,
    avatarColor: user.avatarColor,
    avatar: user.avatar || null,
    bio: user.bio || '',
    isFollowing: viewer ? (viewer.following || []).includes(user.id) : false,
    isMe: viewer ? viewer.id === user.id : false,
  };
}

/** 主页资料 + 统计 */
export function profileOf(db, user, viewer) {
  const guides = db.guides.filter((g) => g.author?.id === user.id);
  const likes = guides.reduce((sum, g) => sum + (g.stats?.likes || 0), 0);

  return {
    ...publicCard(user, viewer),
    system: Boolean(user.system),
    email: viewer && viewer.id === user.id ? user.email : undefined,
    stats: {
      guides: guides.length,
      likes,
      followers: followersOf(db, user.id).length,
      following: (user.following || []).length,
    },
  };
}
