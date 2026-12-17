import { Router } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import {
  getGuide,
  getUsers,
  getCommentsByGuide,
  insertComment,
  getComment,
  deleteComment,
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

function publicComment(comment, user) {
  return {
    id: comment.id,
    text: comment.text,
    images: comment.images || [],
    author: authorOf(comment, user),
    createdAt: comment.createdAt,
  };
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

/** 攻略评论列表（最新在前） */
commentsApi.get(
  '/guides/:id/comments',
  asyncRoute(async (req, res) => {
    const guide = await getGuide(req.params.id);
    if (!guide) return res.status(404).json({ error: '攻略不存在' });

    const [comments, users] = await Promise.all([
      getCommentsByGuide(guide.id),
      getUsers(),
    ]);
    const userMap = new Map(users.map((u) => [u.id, u]));
    res.json({
      total: comments.length,
      items: comments.map((c) => publicComment(c, userMap.get(c.userId))),
    });
  }),
);

/** 发表评论：文字和图片至少填一样 */
commentsApi.post(
  '/guides/:id/comments',
  requireAuth,
  asyncRoute(async (req, res) => {
    const guide = await getGuide(req.params.id);
    if (!guide) return res.status(404).json({ error: '攻略不存在' });

    const text = String(req.body?.text ?? '').trim();
    const seen = new Set();
    const images = [];
    for (const raw of Array.isArray(req.body?.images) ? req.body.images : []) {
      if (typeof raw !== 'string' || !IMAGE_RE.test(raw) || seen.has(raw)) continue;
      seen.add(raw);
      images.push(raw);
      if (images.length >= MAX_IMAGES) break;
    }

    if (!text && !images.length) {
      return res.status(400).json({ error: '评论内容不能为空，写点文字或配张图片吧' });
    }
    if (text.length > MAX_TEXT) {
      return res.status(400).json({ error: `评论最多 ${MAX_TEXT} 个字` });
    }

    const comment = {
      id: newId('cm'),
      guideId: guide.id,
      userId: req.user.id,
      text,
      images,
      createdAt: new Date().toISOString(),
    };
    await insertComment(comment);
    res.status(201).json({ comment: publicComment(comment, req.user) });
  }),
);

/** 删除自己的评论（同时清理评论里的图片） */
commentsApi.delete(
  '/comments/:id',
  requireAuth,
  asyncRoute(async (req, res) => {
    const comment = await getComment(req.params.id);
    if (!comment) return res.status(404).json({ error: '评论不存在或已删除' });
    if (comment.userId !== req.user.id) {
      return res.status(403).json({ error: '只能删除自己的评论' });
    }
    await deleteComment(comment.id);
    for (const url of comment.images || []) removeUploadFile(url);
    res.json({ ok: true, id: comment.id });
  }),
);
