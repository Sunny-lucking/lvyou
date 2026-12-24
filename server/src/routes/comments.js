import { Router } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import {
  getGuide,
  getUsers,
  getCommentsByGuide,
  getCommentsByAttraction,
  attractionExists,
  insertComment,
  getComment,
  deleteCommentTree,
  recordEvent,
  newId,
  UPLOAD_DIR,
} from '../db.js';
import { requireAuth } from '../lib/auth.js';
import { asyncRoute } from '../lib/async-route.js';

export const commentsApi = Router();

const MAX_TEXT = 500;
const MAX_IMAGES = 9;
/** 只接受本站上传接口生成的 /uploads/xxx 地址，防止外链和路径穿越 */
const IMAGE_RE = /^\/uploads\/[A-Za-z0-9._-]+$/;

function authorOf(comment, user) {
  return {
    id: comment.userId,
    name: user?.name || '旅行者',
    avatarColor: user?.avatarColor || '#9ca3af',
    avatar: user?.avatar || null,
    bio: user?.bio || '',
  };
}

function publicComment(comment, user, userMap, replies) {
  const base = {
    id: comment.id,
    text: comment.text,
    images: comment.images || [],
    author: authorOf(comment, user),
    createdAt: comment.createdAt,
    parentId: comment.parentId || null,
    replyTo: comment.replyToUserId
      ? {
          id: comment.replyToUserId,
          name: userMap.get(comment.replyToUserId)?.name || '旅行者',
        }
      : null,
  };
  if (replies) base.replies = replies;
  return base;
}

function removeUploadFile(url) {
  if (typeof url !== 'string' || !IMAGE_RE.test(url)) return;
  const file = path.join(UPLOAD_DIR, path.basename(url));
  try {
    if (fs.existsSync(file)) fs.unlinkSync(file);
  } catch {
    /* 清理失败不影响主流程 */
  }
}

/** 校验评论正文与图片字段 */
function parseContent(body) {
  const text = String(body?.text ?? '').trim();
  const seen = new Set();
  const images = [];
  for (const raw of Array.isArray(body?.images) ? body.images : []) {
    if (typeof raw !== 'string' || !IMAGE_RE.test(raw) || seen.has(raw)) continue;
    seen.add(raw);
    images.push(raw);
    if (images.length >= MAX_IMAGES) break;
  }
  if (!text && !images.length) {
    return { error: '评论内容不能为空，写点文字或配张图片吧' };
  }
  if (text.length > MAX_TEXT) {
    return { error: `评论最多 ${MAX_TEXT} 个字` };
  }
  return { text, images };
}

/** 某条评论是否属于指定内容（攻略或景点） */
function belongsTo(comment, target) {
  if (!comment) return false;
  return target.type === 'guide'
    ? comment.guideId === target.id
    : comment.attractionId === target.id;
}

/** 评论列表：主评论最新在前，回复按时间正序挂在主评论下 */
async function listComments(comments) {
  const users = await getUsers();
  const userMap = new Map(users.map((u) => [u.id, u]));
  const repliesByRoot = new Map();
  for (const c of comments) {
    if (!c.parentId) continue;
    const list = repliesByRoot.get(c.parentId) || [];
    list.push(c);
    repliesByRoot.set(c.parentId, list);
  }
  const roots = comments.filter((c) => !c.parentId);
  return {
    total: comments.length,
    items: roots.map((root) => {
      const replies = (repliesByRoot.get(root.id) || [])
        .slice()
        .sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)))
        .map((r) => publicComment(r, userMap.get(r.userId), userMap));
      return publicComment(root, userMap.get(root.userId), userMap, replies);
    }),
  };
}

/** 发表评论 / 回复：文字和图片至少填一样；回复时带 parentId + replyToId */
async function createComment(req, res, target) {
  const parsed = parseContent(req.body);
  if (parsed.error) return res.status(400).json({ error: parsed.error });
  const { text, images } = parsed;

  const parentIdRaw = typeof req.body?.parentId === 'string' ? req.body.parentId.trim() : '';
  const replyToIdRaw = typeof req.body?.replyToId === 'string' ? req.body.replyToId.trim() : '';

  let parentId = null;
  let replyToUserId = null;
  if (parentIdRaw) {
    const parent = await getComment(parentIdRaw);
    if (!belongsTo(parent, target)) {
      return res.status(404).json({ error: '回复的评论不存在或已删除' });
    }
    // 只做两级结构：回复的回复也挂到同一主评论下
    const rootId = parent.parentId || parent.id;
    const root = parent.parentId ? await getComment(rootId) : parent;
    if (!belongsTo(root, target)) {
      return res.status(404).json({ error: '回复的评论不存在或已删除' });
    }

    let replyTarget = parent;
    if (replyToIdRaw && replyToIdRaw !== parent.id) {
      const t = await getComment(replyToIdRaw);
      if (!belongsTo(t, target) || (t.id !== root.id && t.parentId !== root.id)) {
        return res.status(400).json({ error: '回复的目标评论不存在或已删除' });
      }
      replyTarget = t;
    }
    parentId = rootId;
    // 回复主评论本身不需要「回复 @xxx」，回复某条回复时才记录被回复人
    replyToUserId = replyTarget.id === rootId ? null : replyTarget.userId;
  }

  const comment = {
    id: newId('cm'),
    guideId: target.type === 'guide' ? target.id : null,
    attractionId: target.type === 'attraction' ? target.id : null,
    userId: req.user.id,
    text,
    images,
    parentId,
    replyToUserId,
    createdAt: new Date().toISOString(),
  };
  await insertComment(comment);
  recordEvent(
    req.user.id,
    'comment',
    target.type === 'guide' ? { guideId: target.id } : { value: `attraction:${target.id}` },
  ).catch((err) => console.error('[recommend] 评论埋点失败:', err.message));

  const users = await getUsers();
  const userMap = new Map(users.map((u) => [u.id, u]));
  userMap.set(req.user.id, req.user);
  res.status(201).json({
    comment: publicComment(comment, req.user, userMap, parentId ? undefined : []),
  });
}

/* ------------------------------ 攻略评论 ------------------------------ */

commentsApi.get(
  '/guides/:id/comments',
  asyncRoute(async (req, res) => {
    const guide = await getGuide(req.params.id);
    if (!guide) return res.status(404).json({ error: '攻略不存在' });
    const comments = await getCommentsByGuide(guide.id);
    res.json(await listComments(comments));
  }),
);

commentsApi.post(
  '/guides/:id/comments',
  requireAuth,
  asyncRoute(async (req, res) => {
    const guide = await getGuide(req.params.id);
    if (!guide) return res.status(404).json({ error: '攻略不存在' });
    await createComment(req, res, { type: 'guide', id: guide.id });
  }),
);

/* ------------------------------ 景点评论 ------------------------------ */

commentsApi.get(
  '/attractions/:id/comments',
  asyncRoute(async (req, res) => {
    if (!(await attractionExists(req.params.id))) {
      return res.status(404).json({ error: '景点不存在' });
    }
    const comments = await getCommentsByAttraction(req.params.id);
    res.json(await listComments(comments));
  }),
);

commentsApi.post(
  '/attractions/:id/comments',
  requireAuth,
  asyncRoute(async (req, res) => {
    if (!(await attractionExists(req.params.id))) {
      return res.status(404).json({ error: '景点不存在' });
    }
    await createComment(req, res, { type: 'attraction', id: req.params.id });
  }),
);

/** 删除自己的评论（主评论会连同其下回复一起删除，同时清理图片） */
commentsApi.delete(
  '/comments/:id',
  requireAuth,
  asyncRoute(async (req, res) => {
    const comment = await getComment(req.params.id);
    if (!comment) return res.status(404).json({ error: '评论不存在或已删除' });
    if (comment.userId !== req.user.id) {
      return res.status(403).json({ error: '只能删除自己的评论' });
    }
    const removed = await deleteCommentTree(comment.id);
    for (const c of removed) {
      for (const url of c.images || []) removeUploadFile(url);
    }
    res.json({
      ok: true,
      id: comment.id,
      deletedReplies: comment.parentId ? 0 : Math.max(0, removed.length - 1),
    });
  }),
);
