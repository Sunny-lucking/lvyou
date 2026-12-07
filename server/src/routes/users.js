import { Router } from 'express';
import { mutate, readDb } from '../db.js';
import { requireAuth } from '../lib/auth.js';
import { findUser, followersOf, publicCard, profileOf } from '../lib/users.js';

export const usersApi = Router();

/** 某个用户的主页资料 + 统计 */
usersApi.get('/users/:id', (req, res) => {
  const db = readDb();
  const user = findUser(db, req.params.id);
  if (!user) return res.status(404).json({ error: '用户不存在' });
  res.json({ user: profileOf(db, user, req.user) });
});

/** 关注 / 取消关注 */
usersApi.post('/users/:id/follow', requireAuth, (req, res) => {
  const targetId = req.params.id;
  if (targetId === req.user.id) {
    return res.status(400).json({ error: '不能关注自己' });
  }

  const on = req.body?.on !== false;

  const result = mutate((db) => {
    const target = db.users.find((u) => u.id === targetId);
    const me = db.users.find((u) => u.id === req.user.id);
    if (!target || !me) return null;

    me.following ||= [];
    const i = me.following.indexOf(targetId);
    if (on && i < 0) me.following.unshift(targetId);
    if (!on && i >= 0) me.following.splice(i, 1);

    return {
      isFollowing: me.following.includes(targetId),
      followers: followersOf(db, targetId).length,
      following: me.following.length,
    };
  });

  if (!result) return res.status(404).json({ error: '用户不存在' });
  res.json(result);
});

/** 粉丝列表 */
usersApi.get('/users/:id/followers', (req, res) => {
  const db = readDb();
  const user = findUser(db, req.params.id);
  if (!user) return res.status(404).json({ error: '用户不存在' });

  const items = followersOf(db, user.id)
    .slice(0, 200)
    .map((u) => publicCard(u, req.user));

  res.json({ total: items.length, items });
});

/** 关注列表 */
usersApi.get('/users/:id/following', (req, res) => {
  const db = readDb();
  const user = findUser(db, req.params.id);
  if (!user) return res.status(404).json({ error: '用户不存在' });

  const items = (user.following || [])
    .map((id) => findUser(db, id))
    .filter(Boolean)
    .slice(0, 200)
    .map((u) => publicCard(u, req.user));

  res.json({ total: items.length, items });
});
