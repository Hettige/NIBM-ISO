import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import multer from 'multer';
import { config } from './config.ts';
import type { Db } from './db.ts';
import { HttpError } from './util.ts';

const ALLOWED = ['.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx', '.txt', '.csv', '.png', '.jpg', '.jpeg', '.gif', '.zip'];

export const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => { fs.mkdirSync(config.uploadDir, { recursive: true }); cb(null, config.uploadDir); },
    filename: (_req, file, cb) => cb(null, crypto.randomUUID() + path.extname(file.originalname).toLowerCase()),
  }),
  limits: { fileSize: 10 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) => {
    if (ALLOWED.includes(path.extname(file.originalname).toLowerCase())) cb(null, true);
    else cb(new HttpError(400, `Allowed file types: ${ALLOWED.join(' ')}`));
  },
});

export const removeFile = (stored: string) => fs.rmSync(path.join(config.uploadDir, path.basename(stored)), { force: true });

export function saveDocument(conn: Db, file: Express.Multer.File, userId: number, taskId: number | null, messageId: number | null) {
  // Multer reads the multipart file name as latin1; restore UTF-8.
  const name = Buffer.from(file.originalname, 'latin1').toString('utf8').slice(0, 255);
  return conn.run('INSERT INTO documents (name,stored_name,size,uploaded_by,task_id,message_id) VALUES (?,?,?,?,?,?)',
    [name, file.filename, file.size, userId, taskId, messageId]);
}
