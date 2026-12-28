import { Router } from 'express';
import multer from 'multer';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { config } from '../config.ts';
import { requireAdmin } from '../auth/middleware.ts';
import { AppError } from '../utils/errors.ts';

// Белые списки картинок: MIME-тип называет клиент (ему нельзя верить),
// поэтому расширение тоже берём только из списка — .html/.svg не сохранятся
const IMAGE_EXT = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif']);
const IMAGE_MIME = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);

fs.mkdirSync(config.uploadsDir, { recursive: true });

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, config.uploadsDir),
  filename: (_req, file, cb) => {
    const rawExt = path.extname(file.originalname || '').toLowerCase();
    const ext = IMAGE_EXT.has(rawExt) ? rawExt : '.bin';
    const name = `${crypto.randomBytes(12).toString('hex')}${Date.now().toString(36)}${ext}`;
    cb(null, name);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    // AppError → 422 с понятным сообщением, а не 500 «Внутренняя ошибка сервера»
    if (!IMAGE_MIME.has(file.mimetype)) {
      return cb(new AppError('VALIDATION', 'Только изображения: PNG, JPG, WebP или GIF', 422));
    }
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