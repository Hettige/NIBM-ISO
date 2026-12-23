import { Router } from 'express';
import { db } from '../db.ts';
import { endOtherSessions, endSession, hashPassword, requireUser, startSession, toUser, userColumns, verifyPassword } from '../auth.ts';
import { audit, email, fail, oneOf, text } from '../util.ts';
import { passwordProblem, TITLES } from '../../shared/constants.ts';

export const auth = Router();
const attempts = new Map<string, { count: number; until: number }>();
const LOCK_MINUTES = 5;

auth.post('/login', async (req, res) => {
  const username = text(req.body?.username, 'Username', 40).toLowerCase();
  const password = String(req.body?.password ?? '');
  const key = `${req.ip}|${username}`;
  const entry = attempts.get(key);
  if (entry && entry.count >= 5 && entry.until > Date.now())
    fail(429, `Too many attempts. Try again in ${LOCK_MINUTES} minutes.`);
  const row = await db.one(`SELECT ${userColumns}, u.password_hash AS hash FROM users u WHERE u.username=?`, [username]);
  if (!row || !row.active || password.length > 200 || !(await verifyPassword(password, row.hash))) {
    const count = entry && entry.until > Date.now() ? entry.count + 1 : 1;
    attempts.set(key, { count, until: Date.now() + LOCK_MINUTES * 60_000 });
    fail(401, 'Incorrect username or password.');
  }
  attempts.delete(key);
  const { hash: _hash, ...user } = row;
  await startSession(res, user.id);
  await audit(user.id, 'sign-in', user.username);
  res.json(toUser(user));
});

auth.post('/logout', async (req, res) => { await endSession(req, res); res.json({ ok: true }); });

auth.get('/me', requireUser, (req, res) => { res.json(req.user); });

auth.put('/profile', requireUser, async (req, res) => {
  await db.run('UPDATE users SET email=?, email_notifications=?, title=?, first_name=?, last_name=? WHERE id=?', [
    email(req.body.email), req.body.emailNotifications ? 1 : 0,
    oneOf(req.body.title, TITLES, 'title'), text(req.body.firstName, 'First name', 60),
    text(req.body.lastName, 'Last name', 60), req.user.id]);
  res.json({ ok: true });
});

auth.put('/password', requireUser, async (req, res) => {
  const current = String(req.body?.current ?? '');
  const next = String(req.body?.next ?? '');
  const problem = passwordProblem(next);
  if (problem) fail(400, problem);
  const row = await db.one('SELECT password_hash AS hash FROM users WHERE id=?', [req.user.id]);
  if (!(await verifyPassword(current, row.hash))) fail(400, 'The current password is incorrect.');
  if (current === next) fail(400, 'Choose a password you have not been using.');
  await db.run('UPDATE users SET password_hash=?, must_change=0 WHERE id=?', [await hashPassword(next), req.user.id]);
  await endOtherSessions(req.user.id, req);
  await audit(req.user.id, 'password-change', req.user.username);
  res.json({ ok: true });
});
