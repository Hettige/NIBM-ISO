import { Router } from 'express';
import { db } from '../db.ts';
import { requireRole } from '../auth.ts';
import { audit, date, day, fail, id, notify, oneOf, text } from '../util.ts';
import { config } from '../config.ts';
import { processOutbox } from '../mail.ts';
import { group, isLate, OPEN, summarise, visibleTasks } from '../stats.ts';
import { CLAUSES, EVENT_TYPES, isLeader, ROLES, STATUSES } from '../../shared/constants.ts';

export const overview = Router();

overview.get('/dashboard', async (req, res) => {
  const all = await visibleTasks(req.user);
  const me = req.user.id;
  const today = day();
  const leader = isLeader(req.user.role);
  const department = leader && req.query.department ? oneOf(req.query.department, Object.keys(ROLES), 'department') : '';
  const period = oneOf(req.query.period || 'all', ['all', 'month', 'quarter', 'year'], 'period');
  // Periods are calendar ranges, matched against due dates.
  const year = today.slice(0, 4), month = Number(today.slice(5, 7));
  const quarter = Math.floor((month - 1) / 3);
  const inPeriod = (d: string) => period === 'all' || (d.startsWith(year) && (period === 'year' ||
    (period === 'month' ? Number(d.slice(5, 7)) === month : Math.floor((Number(d.slice(5, 7)) - 1) / 3) === quarter)));
  const scoped = department ? all.filter((t) => t.department === department) : all;
  const rows = scoped.filter((t) => inPeriod(t.dueDate));
  const mine = rows.filter((t) => t.assigneeId === me);
  const now = new Date();
  const trend = Array.from({ length: 6 }, (_, i) => {
    const d = new Date(now.getFullYear(), now.getMonth() - 5 + i, 1);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    return {
      label: d.toLocaleDateString('en-GB', { month: 'short' }),
      created: scoped.filter((t) => String(t.createdAt).startsWith(key)).length,
      completed: scoped.filter((t) => t.status === 'completed' && String(t.completedAt).startsWith(key)).length,
    };
  });
  const open = rows.filter((t) => OPEN.includes(t.status));
  const workload = [...new Set(open.map((t) => t.assigneeId))].map((userId) => {
    const own = open.filter((t) => t.assigneeId === userId);
    return { name: own[0].assignee, open: own.length, overdue: own.filter((t) => t.status !== 'submitted' && t.dueDate < today).length };
  }).sort((a, b) => b.open - a.open).slice(0, 5);

  res.json({
    summary: summarise(rows),
    mine: summarise(mine),
    byStatus: Object.entries(STATUSES).map(([key, label]) => ({ key, label, count: rows.filter((t) => t.status === key).length })),
    byClause: group(rows, 'clause', CLAUSES),
    byDepartment: leader ? group(rows, 'department', ROLES).filter((g) => g.total) : [],
    trend,
    workload: leader ? workload : [],
    attention: rows.filter((t) =>
      (t.assigneeId === me && ['assigned', 'in_progress'].includes(t.status)) ||
      (t.status === 'submitted' && t.assigneeId !== me && (t.assignerId === me || leader))).slice(0, 6),
    events: await db.all(`SELECT id, title, start_date AS startDate FROM events WHERE end_date>=? ORDER BY start_date LIMIT 4`, [today]),
    messages: await db.all(`SELECT m.id, m.subject, m.created_at AS createdAt, r.read_at AS readAt,
      CONCAT(u.first_name,' ',u.last_name) AS sender FROM message_recipients r JOIN messages m ON m.id=r.message_id
      JOIN users u ON u.id=m.sender_id WHERE r.user_id=? AND r.trashed=0 ORDER BY m.id DESC LIMIT 4`, [me]),
    admin: req.user.role === 'admin' ? {
      users: (await db.all('SELECT role, SUM(active) AS active, COUNT(*) AS total FROM users GROUP BY role'))
        .map((r) => ({ label: ROLES[r.role as keyof typeof ROLES], active: Number(r.active), total: Number(r.total) })),
      activity: await db.all(`SELECT a.id, a.action, a.detail, a.created_at AS createdAt, CONCAT(u.first_name,' ',u.last_name) AS name
        FROM audit_log a LEFT JOIN users u ON u.id=a.user_id ORDER BY a.id DESC LIMIT 6`),
    } : null,
  });
});

overview.get('/events', async (req, res) => {
  const events = await db.all(`SELECT id, title, description, location, category, start_time AS startTime,
    start_date AS startDate, end_date AS endDate FROM events ORDER BY start_date, start_time`);
  const deadlines = (await visibleTasks(req.user)).filter((t) => t.status !== 'cancelled')
    .map((t) => ({ id: t.id, title: t.title, dueDate: t.dueDate, priority: t.priority, status: t.status,
      department: t.department, assignee: t.assignee, assigneeId: t.assigneeId, late: isLate(t) }));
  res.json({ events, deadlines });
});

const eventValues = (body: any) => {
  const start = date(body?.startDate, 'Start date');
  const end = date(body?.endDate || start, 'End date');
  if (end < start) fail(400, 'The end date cannot be before the start date.');
  const time = String(body.startTime ?? '');
  if (time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) fail(400, 'Enter a valid time.');
  return [text(body.title, 'Title'), text(body.description, 'Description', 1000, false), text(body.location, 'Location', 120, false),
    oneOf(body.category || 'Meeting', EVENT_TYPES, 'event type'), time, start, end] as const;
};
async function announce(userId: number, message: string) {
  for (const person of await db.all('SELECT id FROM users WHERE active=1 AND id<>?', [userId]))
    await notify(person.id, message, '/calendar', db, 'event');
}

overview.post('/events', requireRole('admin', 'management'), async (req, res) => {
  const values = eventValues(req.body);
  await db.run('INSERT INTO events (title,description,location,category,start_time,start_date,end_date,created_by) VALUES (?,?,?,?,?,?,?,?)',
    [...values, req.user.id]);
  await announce(req.user.id, `New event on ${values[5]}: ${values[0]}`);
  await audit(req.user.id, 'event-create', values[0]);
  res.status(201).json({ ok: true });
});

overview.put('/events/:id', requireRole('admin', 'management'), async (req, res) => {
  const values = eventValues(req.body);
  const before = await db.one('SELECT start_date AS startDate, start_time AS startTime, location FROM events WHERE id=?', [id(req.params.id)]);
  if (!before) fail(404, 'Event not found.');
  await db.run('UPDATE events SET title=?,description=?,location=?,category=?,start_time=?,start_date=?,end_date=? WHERE id=?',
    [...values, id(req.params.id)]);
  if (before.startDate !== values[5] || before.startTime !== values[4] || before.location !== values[2])
    await announce(req.user.id, `Event changed: ${values[0]} is on ${values[5]}${values[4] ? ` at ${values[4]}` : ''}`);
  await audit(req.user.id, 'event-update', values[0]);
  res.json({ ok: true });
});

overview.delete('/events/:id', requireRole('admin', 'management'), async (req, res) => {
  const event = await db.one('SELECT title, end_date AS endDate FROM events WHERE id=?', [id(req.params.id)]);
  if (!event) fail(404, 'Event not found.');
  await db.run('DELETE FROM events WHERE id=?', [id(req.params.id)]);
  if (event.endDate >= day()) await announce(req.user.id, `Event cancelled: ${event.title}`);
  await audit(req.user.id, 'event-delete', event.title);
  res.json({ ok: true });
});

overview.get('/notifications', async (req, res) => {
  const items = await db.all(`SELECT id, text, link, kind, read_at AS readAt, created_at AS createdAt FROM notifications
    WHERE user_id=? ORDER BY id DESC LIMIT 100`, [req.user.id]);
  const counts = await db.one(`SELECT
    (SELECT COUNT(*) FROM notifications WHERE user_id=? AND read_at IS NULL) AS unread,
    (SELECT COUNT(*) FROM message_recipients WHERE user_id=? AND read_at IS NULL AND trashed=0) AS messages`, [req.user.id, req.user.id]);
  res.json({ items, ...counts });
});

overview.post('/notifications/read', async (req, res) => {
  const one = req.body?.id ? id(req.body.id) : null;
  await db.run(`UPDATE notifications SET read_at=NOW() WHERE user_id=? AND read_at IS NULL${one ? ' AND id=?' : ''}`,
    one ? [req.user.id, one] : [req.user.id]);
  res.json({ ok: true });
});

overview.delete('/notifications/read', async (req, res) => {
  // Reminder rows are kept (hidden as read) so that the same reminder is not raised again.
  await db.run('DELETE FROM notifications WHERE user_id=? AND read_at IS NOT NULL AND dedupe IS NULL', [req.user.id]);
  res.json({ ok: true });
});

overview.get('/mail', requireRole('admin'), async (_req, res) => {
  res.json({
    configured: !!config.smtp.host,
    host: config.smtp.host, from: config.smtp.from,
    outbox: await db.all(`SELECT id, to_email AS toEmail, subject, status, error, created_at AS createdAt, sent_at AS sentAt
      FROM email_outbox ORDER BY id DESC LIMIT 100`),
  });
});

overview.post('/mail/test', requireRole('admin'), async (req, res) => {
  if (!config.smtp.host) fail(409, 'Email is not set up yet. Add the SMTP settings to .env and restart.');
  if (!req.user.email) fail(400, 'Add your own email address under Account settings first.');
  await db.run('INSERT INTO email_outbox (user_id,to_email,subject,body,link) VALUES (?,?,?,?,?)',
    [req.user.id, req.user.email, 'NIBM ISO: test message', 'Email notifications are working.', '/']);
  await processOutbox();
  res.json({ ok: true });
});

overview.get('/audit', requireRole('admin'), async (_req, res) => {
  res.json(await db.all(`SELECT a.id, a.action, a.detail, a.created_at AS createdAt,
    CONCAT(u.first_name,' ',u.last_name) AS name FROM audit_log a LEFT JOIN users u ON u.id=a.user_id
    ORDER BY a.id DESC LIMIT 1000`));
});
