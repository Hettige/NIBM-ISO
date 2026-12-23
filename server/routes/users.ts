import { Router } from 'express';
import { db } from '../db.ts';
import { endOtherSessions, hashPassword, requireRole, toUser, userColumns } from '../auth.ts';
import { audit, email, fail, id, oneOf, text } from '../util.ts';
import { GRADES, manageableRoles, passwordProblem, TITLES } from '../../shared/constants.ts';
import type { User } from '../../shared/constants.ts';

export const users = Router();
users.use(requireRole('admin', 'management'));

const details = (body: any, actor: User) => [
  oneOf(body.title, TITLES, 'title'), text(body.firstName, 'First name', 60), text(body.lastName, 'Last name', 60),
  oneOf(body.grade, GRADES, 'grade'), oneOf(body.role, manageableRoles(actor.role), 'role'), email(body.email),
];
const temporaryPassword = async (value: unknown) => {
  const password = String(value ?? '');
  const problem = passwordProblem(password);
  if (problem) fail(400, problem);
  return hashPassword(password);
};
async function target(userId: number, actor: User) {
  const row = await db.one(`SELECT ${userColumns} FROM users u WHERE u.id=?`, [userId]);
  if (!row) fail(404, 'User not found.');
  if (userId === actor.id) fail(400, 'Use Account settings to change your own account.');
  if (!manageableRoles(actor.role).includes(row.role)) fail(403, 'You cannot manage this account.');
  return toUser(row);
}

users.get('/', async (_req, res) => {
  res.json((await db.all(`SELECT ${userColumns} FROM users u ORDER BY u.active DESC, u.first_name`)).map(toUser));
});

users.post('/', async (req, res) => {
  const username = text(req.body?.username, 'Username', 40).toLowerCase();
  if (!/^[a-z0-9._-]{3,}$/.test(username)) fail(400, 'Username: at least 3 characters from a-z, 0-9, dot, dash, underscore.');
  const values = details(req.body, req.user);
  if (await db.one('SELECT id FROM users WHERE username=?', [username])) fail(409, 'That username is already taken.');
  await db.run(`INSERT INTO users (title,first_name,last_name,grade,role,email,username,password_hash,must_change)
    VALUES (?,?,?,?,?,?,?,?,1)`, [...values, username, await temporaryPassword(req.body.password)]);
  await audit(req.user.id, 'user-create', username);
  res.status(201).json({ ok: true });
});

users.put('/:id', async (req, res) => {
  const user = await target(id(req.params.id), req.user);
  await db.run('UPDATE users SET title=?,first_name=?,last_name=?,grade=?,role=?,email=? WHERE id=?', [...details(req.body, req.user), user.id]);
  await audit(req.user.id, 'user-update', user.username);
  res.json({ ok: true });
});

users.post('/:id/active', async (req, res) => {
  const user = await target(id(req.params.id), req.user);
  const active = req.body?.active === true;
  await db.run('UPDATE users SET active=? WHERE id=?', [active, user.id]);
  if (!active) await endOtherSessions(user.id);
  await audit(req.user.id, active ? 'user-enable' : 'user-disable', user.username);
  res.json({ ok: true });
});

users.post('/:id/password', async (req, res) => {
  const user = await target(id(req.params.id), req.user);
  await db.run('UPDATE users SET password_hash=?, must_change=1 WHERE id=?', [await temporaryPassword(req.body?.password), user.id]);
  await endOtherSessions(user.id);
  await audit(req.user.id, 'password-reset', user.username);
  res.json({ ok: true });
});
