import { Router } from 'express';
import multer from 'multer';
import path from 'node:path';
import { UPLOAD_DIR } from '../db.js';

export const uploadApi = Router();

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, UPLOAD_DIR),
  filename: (req, file, cb) => {
    const ext = (path.extname(file.originalname) || '.jpg').toLowerCase().slice(0, 6);
    const safeExt = ['.jpg', '.jpeg', '.png', '.webp', '.gif'].includes(ext) ? ext : '.jpg';
    cb(null, `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}${safeExt}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 8 * 1024 * 1024, files: 20, fields: 10 },
  fileFilter: (req, file, cb) => {
    if (!/^image\//.test(file.mimetype)) return cb(new Error('只能上传图片'));
    cb(null, true);
  },
});

// 同时支持单张（file）和多张（files，最多 20 张）
const handler = upload.fields([
  { name: 'file', maxCount: 1 },
  { name: 'files', maxCount: 20 },
]);

uploadApi.post('/upload', (req, res) => {
  handler(req, res, (err) => {
    if (err) {
      const msg =
        err.code === 'LIMIT_FILE_SIZE'
          ? '单张图片不能超过 8MB'
          : err.code === 'LIMIT_FILE_COUNT'
            ? '一次最多上传 20 张'
            : err.message || '上传失败';
      return res.status(400).json({ error: msg });
    }

    const files = req.files || {};
    const many = files.files || [];
    const one = files.file || [];

    if (many.length) {
      return res.json({
        urls: many.map((f) => `/uploads/${f.filename}`),
        size: many.reduce((a, f) => a + f.size, 0),
      });
    }
    if (one.length) {
      return res.json({ url: `/uploads/${one[0].filename}`, size: one[0].size });
    }
    res.status(400).json({ error: '没有收到文件' });
  });
});

/* ---------------- 语音消息 ---------------- */

const AUDIO_EXT = {
  'audio/webm': '.webm',
  'audio/ogg': '.ogg',
  'audio/mp4': '.m4a',
  'audio/mpeg': '.mp3',
  'audio/wav': '.wav',
  'audio/x-wav': '.wav',
  'audio/aac': '.aac',
};

const voiceStorage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, UPLOAD_DIR),
  filename: (req, file, cb) => {
    const ext = AUDIO_EXT[file.mimetype] || '.webm';
    cb(null, `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}${ext}`);
  },
});

const voiceUpload = multer({
  storage: voiceStorage,
  limits: { fileSize: 4 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) => {
    if (!/^audio\//.test(file.mimetype)) return cb(new Error('只能上传音频'));
    cb(null, true);
  },
});

uploadApi.post('/upload/voice', (req, res) => {
  voiceUpload.single('file')(req, res, (err) => {
    if (err) {
      const msg =
        err.code === 'LIMIT_FILE_SIZE' ? '语音不能超过 4MB（约 2 分钟）' : err.message || '上传失败';
      return res.status(400).json({ error: msg });
    }
    if (!req.file) return res.status(400).json({ error: '没有收到音频' });
    res.json({ url: `/uploads/${req.file.filename}`, size: req.file.size });
  });
});
