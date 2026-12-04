import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import multer from 'multer';
import { env } from '../../config/env.js';
import { BadRequestError } from '../../common/errors.js';

const ALLOWED_EXTENSIONS = new Set([
  '.pdf',
  '.png',
  '.jpg',
  '.jpeg',
  '.doc',
  '.docx',
  '.xls',
  '.xlsx',
  '.txt',
  '.csv'
]);

const MAX_FILE_BYTES = 10 * 1024 * 1024; // 10 MB

export function ensureUploadDir() {
  const dir = path.resolve(env.UPLOAD_DIR);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
}

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, ensureUploadDir());
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    const safeExt = ALLOWED_EXTENSIONS.has(ext) ? ext : '.bin';
    cb(null, `${crypto.randomUUID()}${safeExt}`);
  }
});

export const uploadMiddleware = multer({
  storage,
  limits: { fileSize: MAX_FILE_BYTES, files: 5 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    if (!ALLOWED_EXTENSIONS.has(ext)) {
      cb(new BadRequestError(`File type ${ext || 'unknown'} is not allowed`));
      return;
    }
    cb(null, true);
  }
});

export function resolveStoredFilePath(storedName) {
  const base = ensureUploadDir();
  const resolved = path.resolve(base, path.basename(storedName));
  if (!resolved.startsWith(base)) {
    throw new BadRequestError('Invalid file path');
  }
  return resolved;
}

export async function cleanupUploadedFiles(files = []) {
  if (!Array.isArray(files) || files.length === 0) return;
  await Promise.all(
    files.map((f) =>
      f?.path ? fs.promises.unlink(f.path).catch(() => undefined) : Promise.resolve()
    )
  );
}
