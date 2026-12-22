import { Router } from 'express';
import multer from 'multer';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { config } from '../config.ts';
import { requireAdmin } from '../auth/middleware.ts';

fs.mkdirSync(config.uploadsDir, { recursive: true });

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, config.uploadsDir),
  filename: (_req, file, cb) => {
    const rawExt = path.extname(file.originalname || '').toLowerCase();
    const ext = /^\.[a-z0-9]{1,8}$/.test(rawExt) ? rawExt : '.bin';
    const name = `${crypto.randomBytes(12).toString('hex')}${Date.now().toString(36)}${ext}`;
    cb(null, name);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (!file.mimetype.startsWith('image/')) return cb(new Error('Только изображения'));
    cb(null, true);
  },
});

export const uploadsRouter = Router();
uploadsRouter.use(requireAdmin);

uploadsRouter.post('/', upload.single('file'), (req, res) => {
  if (!req.file) {
    return res.status(422).json({ error: { code: 'VALIDATION', message: 'Файл не загружен' } });
  }
  const url = `/assets/uploads/${req.file.filename}`;
  res.json({ ok: true, url, filename: req.file.filename, size: req.file.size });
});