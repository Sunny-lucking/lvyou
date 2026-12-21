import { Router } from 'express';
import { readDb, toggleFollow, recordEvent } from '../db.js';
import { requireAuth } from '../lib/auth.js';
import { findUser, publicCard, profileOf } from '../lib/users.js';
import { asyncRoute } from '../lib/async-route.js';

export const usersApi = Router();

/** 某个用户的主页资料 + 统计 */
usersApi.get(
  '/users/:id',
  asyncRoute(async (req, res) => {
    const db = await readDb();
    const user = findUser(db, req.params.id);
    if (!user) return res.status(404).json({ error: '用户不存在' });
    res.json({ user: profileOf(db, user, req.user) });
  }),
);

/** 关注 / 取消关注 */
usersApi.post(
  '/users/:id/follow',
  requireAuth,
  asyncRoute(async (req, res) => {
    const targetId = req.params.id;
    if (targetId === req.user.id) {
      return res.status(400).json({ error: '不能关注自己' });
    }

    const on = req.body?.on !== false;
    const result = await toggleFollow(req.user.id, targetId, on);
    if (!result) return res.status(404).json({ error: '用户不存在' });
    if (on) {
      recordEvent(req.user.id, 'follow', { value: targetId }).catch((err) =>
        console.error('[recommend] 关注埋点失败:', err.message),
      );
    }
    res.json(result);
  }),
);

/** 粉丝列表 */
usersApi.get(
  '/users/:id/followers',
  asyncRoute(async (req, res) => {
    const db = await readDb();
    const user = findUser(db, req.params.id);
    if (!user) return res.status(404).json({ error: '用户不存在' });

    const items = db.users
      .filter((u) => (u.following || []).includes(user.id))
      .slice(0, 200)
      .map((u) => publicCard(u, req.user));

    res.json({ total: items.length, items });
  }),
);

/** 关注列表 */
usersApi.get(
  '/users/:id/following',
  asyncRoute(async (req, res) => {
    const db = await readDb();
    const user = findUser(db, req.params.id);
    if (!user) return res.status(404).json({ error: '用户不存在' });

    const items = (user.following || [])
      .map((id) => findUser(db, id))
      .filter(Boolean)
      .slice(0, 200)
      .map((u) => publicCard(u, req.user));

    res.json({ total: items.length, items });
  }),
);
