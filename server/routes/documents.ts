import { Router } from 'express';
import path from 'node:path';
import { db } from '../db.ts';
import { config } from '../config.ts';
import { audit, fail, id } from '../util.ts';
import { removeFile, saveDocument, upload } from '../upload.ts';
import { isLeader } from '../../shared/constants.ts';
import type { User } from '../../shared/constants.ts';

export const documents = Router();

/** Library files are open to all staff; attachments follow their task or message. */
function visible(u: User): [string, unknown[]] {
  if (isLeader(u.role)) return ['(d.message_id IS NULL OR d.uploaded_by=? OR EXISTS (SELECT 1 FROM message_recipients r WHERE r.message_id=d.message_id AND r.user_id=?))', [u.id, u.id]];
  return [`((d.task_id IS NULL AND d.message_id IS NULL) OR d.uploaded_by=?
    OR EXISTS (SELECT 1 FROM tasks t WHERE t.id=d.task_id AND (t.assignee_id=? OR t.assigner_id=?))
    OR EXISTS (SELECT 1 FROM message_recipients r WHERE r.message_id=d.message_id AND r.user_id=?))`, [u.id, u.id, u.id, u.id]];
}

documents.get('/', async (req, res) => {
  const [where, params] = visible(req.user);
  res.json(await db.all(`SELECT d.id, d.name, d.size, d.created_at AS createdAt, d.task_id AS taskId,
    d.message_id AS messageId, d.uploaded_by AS uploadedBy, CONCAT(u.first_name,' ',u.last_name) AS uploader
    FROM documents d JOIN users u ON u.id=d.uploaded_by WHERE ${where} ORDER BY d.id DESC`, params));
});

documents.post('/', upload.single('file'), async (req, res) => {
  if (!req.file) fail(400, 'Choose a file to upload.');
  await saveDocument(db, req.file, req.user.id, null, null);
  await audit(req.user.id, 'document-upload', req.file.originalname);
  res.status(201).json({ ok: true });
});

documents.get('/:id/download', async (req, res) => {
  const [where, params] = visible(req.user);
  const doc = await db.one(`SELECT d.name, d.stored_name AS storedName FROM documents d WHERE d.id=? AND ${where}`,
    [id(req.params.id), ...params]);
  if (!doc) fail(404, 'Document not found.');
  res.download(path.basename(doc.storedName), doc.name, { root: config.uploadDir });
});

documents.delete('/:id', async (req, res) => {
  const doc = await db.one(`SELECT id, name, stored_name AS storedName, uploaded_by AS uploadedBy, task_id AS taskId,
    message_id AS messageId FROM documents WHERE id=?`, [id(req.params.id)]);
  if (!doc) fail(404, 'Document not found.');
  if (doc.taskId || doc.messageId) fail(409, 'Task and message attachments are kept as records.');
  if (doc.uploadedBy !== req.user.id && !isLeader(req.user.role)) fail(403, 'Only the uploader or a manager can delete this.');
  await db.run('DELETE FROM documents WHERE id=?', [doc.id]);
  // Department tasks share one stored file between several rows.
  if (!(await db.one('SELECT id FROM documents WHERE stored_name=?', [doc.storedName]))) removeFile(doc.storedName);
  await audit(req.user.id, 'document-delete', doc.name);
  res.json({ ok: true });
});
