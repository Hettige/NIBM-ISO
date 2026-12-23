import { Router } from 'express';
import { db, transaction } from '../db.ts';
import { audit, fail, id, notify, oneOf, text } from '../util.ts';
import { removeFile, saveDocument, upload } from '../upload.ts';
import { isLeader, ROLES } from '../../shared/constants.ts';
import type { Role } from '../../shared/constants.ts';

export const messages = Router();
const roles = Object.keys(ROLES) as Role[];

messages.get('/people', async (req, res) => {
  res.json(await db.all(`SELECT id, CONCAT(first_name,' ',last_name) AS name, role FROM users
    WHERE active=1 AND id<>? ORDER BY first_name`, [req.user.id]));
});

messages.get('/', async (req, res) => {
  const box = oneOf(req.query.box ?? 'inbox', ['inbox', 'starred', 'sent', 'trash'], 'folder');
  const where = {
    inbox: 'r.user_id=? AND r.trashed=0', starred: 'r.user_id=? AND r.trashed=0 AND r.starred=1',
    trash: 'r.user_id=? AND r.trashed=1', sent: 'm.sender_id=?',
  }[box];
  res.json(await db.all(
    `SELECT m.id, m.subject, m.body, m.audience, m.sender_id AS senderId, m.created_at AS createdAt,
       CONCAT(u.first_name,' ',u.last_name) AS sender, r.read_at AS readAt, r.starred, r.user_id AS recipient,
       d.id AS fileId, d.name AS fileName
     FROM messages m JOIN users u ON u.id=m.sender_id
     LEFT JOIN message_recipients r ON r.message_id=m.id AND r.user_id=?
     LEFT JOIN documents d ON d.message_id=m.id
     WHERE ${where} ORDER BY m.id DESC LIMIT 200`, [req.user.id, req.user.id]));
});

messages.post('/:id/read', async (req, res) => {
  await db.run('UPDATE message_recipients SET read_at=NOW() WHERE message_id=? AND user_id=? AND read_at IS NULL',
    [id(req.params.id), req.user.id]);
  res.json({ ok: true });
});

/** Star, move to trash, restore or mark unread; affects only the caller's copy. */
messages.post('/:id/flag', async (req, res) => {
  const change = {
    star: 'starred=1', unstar: 'starred=0', trash: 'trashed=1', restore: 'trashed=0', unread: 'read_at=NULL',
  }[oneOf(req.body?.flag, ['star', 'unstar', 'trash', 'restore', 'unread'], 'action')];
  const result = await db.run(`UPDATE message_recipients SET ${change} WHERE message_id=? AND user_id=?`,
    [id(req.params.id), req.user.id]);
  if (!result.affectedRows) fail(404, 'Message not found.');
  res.json({ ok: true });
});

messages.post('/', upload.single('file'), async (req, res) => {
  const file = req.file;
  try {
    const subject = text(req.body.subject, 'Subject');
    const body = text(req.body.body, 'Message', 4000);
    await transaction(async (tx) => {
      let people: { id: number }[];
      let audience: string;
      let thread: number | null = null;
      if (req.body.replyTo) {
        const original = await tx.one(
          `SELECT m.id, m.thread_id, m.sender_id, CONCAT(u.first_name,' ',u.last_name) AS name
           FROM messages m JOIN users u ON u.id=m.sender_id
           JOIN message_recipients r ON r.message_id=m.id AND r.user_id=? WHERE m.id=?`, [req.user.id, id(req.body.replyTo)]);
        if (!original) fail(404, 'Message not found.');
        thread = original.thread_id ?? original.id;
        people = [{ id: original.sender_id }];
        audience = original.name;
      } else if (req.body.department) {
        if (!isLeader(req.user.role)) fail(403, 'Only the administrator and Management Head can message a whole department.');
        const dept = oneOf(req.body.department, ['all', ...roles], 'department');
        people = await tx.all(`SELECT id FROM users WHERE active=1 AND id<>?${dept === 'all' ? '' : ' AND role=?'}`,
          dept === 'all' ? [req.user.id] : [req.user.id, dept]);
        audience = dept === 'all' ? 'Everyone' : ROLES[dept as Role];
      } else {
        const chosen = [...new Set(String(req.body.recipientIds ?? '').split(',').filter(Boolean).map(id))];
        if (!chosen.length || chosen.length > 50) fail(400, 'Choose between 1 and 50 recipients.');
        const found = await tx.all(`SELECT id, CONCAT(first_name,' ',last_name) AS name FROM users
          WHERE id IN (?) AND id<>? AND active=1`, [chosen, req.user.id]);
        if (found.length !== chosen.length) fail(400, 'One of the recipients is not available.');
        people = found;
        audience = found.map((p) => p.name).join(', ').slice(0, 100);
      }
      if (!people.length) fail(400, 'There is nobody in that group.');
      const { insertId } = await tx.run('INSERT INTO messages (sender_id,thread_id,subject,body,audience) VALUES (?,?,?,?,?)',
        [req.user.id, thread, subject, body, audience]);
      for (const p of people) {
        await tx.run('INSERT INTO message_recipients (message_id,user_id) VALUES (?,?)', [insertId, p.id]);
        await notify(p.id, `Message from ${req.user.firstName}: ${subject}`, '/messages', tx, 'message');
      }
      if (file) await saveDocument(tx, file, req.user.id, null, insertId);
      await audit(req.user.id, 'message-send', `${subject} → ${audience}`, tx);
    });
    res.status(201).json({ ok: true });
  } catch (e) {
    if (file) removeFile(file.filename);
    throw e;
  }
});
