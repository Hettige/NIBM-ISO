import { Router } from 'express';
import { db, transaction } from '../db.ts';
import type { Db } from '../db.ts';
import { requireRole } from '../auth.ts';
import { audit, date, day, fail, id, notify, oneOf, text } from '../util.ts';
import { removeFile, saveDocument, upload } from '../upload.ts';
import { assignableRoles, CLAUSES, isLeader, PRIORITIES, STATUSES } from '../../shared/constants.ts';
import type { Status, TaskAction, User } from '../../shared/constants.ts';

export const tasks = Router();
export const plan = Router();

export const taskSelect = `SELECT t.id, t.title, t.description, t.clause, t.priority, t.status,
  t.start_date AS startDate, t.due_date AS dueDate, t.completed_at AS completedAt, t.created_at AS createdAt,
  t.assignee_id AS assigneeId, t.assigner_id AS assignerId, a.role AS department,
  CONCAT(a.first_name,' ',a.last_name) AS assignee, CONCAT(b.first_name,' ',b.last_name) AS assigner
  FROM tasks t JOIN users a ON a.id=t.assignee_id JOIN users b ON b.id=t.assigner_id`;

/** SQL condition limiting tasks to those a user may see. */
export const visibility = (u: User): [string, unknown[]] =>
  isLeader(u.role) ? ['1=1', []] : ['(t.assignee_id=? OR t.assigner_id=?)', [u.id, u.id]];

async function loadTask(taskId: number, user: User, conn: Db = db, lock = false) {
  const [where, params] = visibility(user);
  const task = await conn.one(`${taskSelect} WHERE t.id=? AND ${where}${lock ? ' FOR UPDATE' : ''}`, [taskId, ...params]);
  if (!task) fail(404, 'Task not found.');
  return task;
}

type Rule = { from: Status[]; to: Status; who: 'assignee' | 'reviewer'; note?: boolean; past: string };
const RULES: Record<TaskAction, Rule> = {
  accept: { from: ['assigned'], to: 'in_progress', who: 'assignee', past: 'accepted' },
  decline: { from: ['assigned'], to: 'declined', who: 'assignee', note: true, past: 'declined' },
  submit: { from: ['in_progress'], to: 'submitted', who: 'assignee', past: 'submitted' },
  confirm: { from: ['submitted'], to: 'completed', who: 'reviewer', past: 'confirmed' },
  return: { from: ['submitted'], to: 'in_progress', who: 'reviewer', note: true, past: 'returned' },
  cancel: { from: ['assigned', 'in_progress', 'declined'], to: 'cancelled', who: 'reviewer', note: true, past: 'cancelled' },
};

/** The assigner or a leader reviews a task, but nobody reviews their own work. */
const actionsFor = (task: any, user: User) => (Object.keys(RULES) as TaskAction[]).filter((action) => {
  const rule = RULES[action];
  if (!rule.from.includes(task.status)) return false;
  if (rule.who === 'assignee') return task.assigneeId === user.id;
  return task.assigneeId !== user.id && (task.assignerId === user.id || isLeader(user.role));
});

tasks.get('/', async (req, res) => {
  const [where, params] = visibility(req.user);
  const rows = await db.all(`${taskSelect} WHERE ${where} ORDER BY t.due_date, t.id`, params);
  res.json(rows);
});

tasks.get('/assignees', async (req, res) => {
  const roles = assignableRoles(req.user.role);
  res.json(roles.length
    ? await db.all(`SELECT id, CONCAT(first_name,' ',last_name) AS name, role FROM users
        WHERE active=1 AND role IN (?) ORDER BY first_name`, [roles])
    : []);
});

tasks.post('/', upload.single('file'), async (req, res) => {
  const file = req.file;
  const made: number[] = [];
  try {
    const roles = assignableRoles(req.user.role);
    if (!roles.length) fail(403, 'Your role cannot assign tasks.');
    const title = text(req.body.title, 'Title');
    const description = text(req.body.description, 'Description', 4000);
    const clause = oneOf(req.body.clause, Object.keys(CLAUSES), 'ISO clause');
    const priority = oneOf(req.body.priority, PRIORITIES, 'priority');
    const start = date(req.body.startDate, 'Start date');
    const due = date(req.body.dueDate, 'Due date');
    if (due < start) fail(400, 'The due date cannot be before the start date.');

    await transaction(async (tx) => {
      // A department assignment creates one task per member, so progress is tracked individually.
      const people = req.body.department
        ? await tx.all('SELECT id FROM users WHERE active=1 AND role=? AND id<>?',
            [oneOf(req.body.department, roles, 'department'), req.user.id])
        : await tx.all('SELECT id FROM users WHERE active=1 AND id=? AND role IN (?)', [id(req.body.assigneeId), roles]);
      if (!people.length) fail(400, 'There is no eligible person to assign this task to.');
      for (const person of people) {
        const { insertId } = await tx.run(
          `INSERT INTO tasks (title,description,clause,priority,start_date,due_date,assignee_id,assigner_id)
           VALUES (?,?,?,?,?,?,?,?)`, [title, description, clause, priority, start, due, person.id, req.user.id]);
        made.push(insertId);
        await tx.run('INSERT INTO task_history (task_id,user_id,action) VALUES (?,?,?)', [insertId, req.user.id, 'assigned']);
        if (file) await saveDocument(tx, file, req.user.id, insertId, null);
        await notify(person.id, `New task: ${title}`, `/tasks?open=${insertId}`, tx);
      }
      await audit(req.user.id, 'task-create', `${title} (${people.length})`, tx);
    });
    res.status(201).json({ ids: made });
  } catch (e) {
    if (file) removeFile(file.filename);
    throw e;
  }
});

tasks.get('/:id', async (req, res) => {
  const task = await loadTask(id(req.params.id), req.user);
  const history = await db.all(`SELECT h.id, h.action, h.note, h.created_at AS createdAt,
    CONCAT(u.first_name,' ',u.last_name) AS name FROM task_history h JOIN users u ON u.id=h.user_id
    WHERE h.task_id=? ORDER BY h.id`, [task.id]);
  const files = await db.all('SELECT id, name, size FROM documents WHERE task_id=? ORDER BY id', [task.id]);
  res.json({ ...task, history, files, actions: actionsFor(task, req.user) });
});

tasks.post('/:id/action', async (req, res) => {
  const action = oneOf(req.body?.action, Object.keys(RULES) as TaskAction[], 'action');
  const rule = RULES[action];
  const note = text(req.body.note, 'A reason', 1000, !!rule.note);
  await transaction(async (tx) => {
    const task = await loadTask(id(req.params.id), req.user, tx, true);
    if (!actionsFor(task, req.user).includes(action))
      fail(409, `This task is ${STATUSES[task.status as Status].toLowerCase()}; you cannot ${action} it.`);
    await tx.run('UPDATE tasks SET status=?, completed_at=IF(?=\'completed\', NOW(), NULL) WHERE id=?', [rule.to, rule.to, task.id]);
    await tx.run('INSERT INTO task_history (task_id,user_id,action,note) VALUES (?,?,?,?)', [task.id, req.user.id, rule.past, note]);
    const other = rule.who === 'assignee' ? task.assignerId : task.assigneeId;
    await notify(other, `${req.user.firstName} ${rule.past} "${task.title}"`, `/tasks?open=${task.id}`, tx);
    await audit(req.user.id, `task-${action}`, `#${task.id} ${task.title}`, tx);
  });
  res.json({ ok: true });
});

tasks.post('/:id/comments', async (req, res) => {
  const task = await loadTask(id(req.params.id), req.user);
  const note = text(req.body?.note, 'Comment', 1000);
  await db.run('INSERT INTO task_history (task_id,user_id,action,note) VALUES (?,?,?,?)', [task.id, req.user.id, 'commented', note]);
  for (const other of new Set([task.assigneeId, task.assignerId]))
    if (other !== req.user.id) await notify(other, `${req.user.firstName} commented on "${task.title}"`, `/tasks?open=${task.id}`);
  res.status(201).json({ ok: true });
});

tasks.post('/:id/files', upload.single('file'), async (req, res) => {
  const file = req.file;
  try {
    const task = await loadTask(id(req.params.id), req.user);
    if (!file) fail(400, 'Choose a file to attach.');
    if (['completed', 'cancelled'].includes(task.status)) fail(409, 'This task is closed.');
    await saveDocument(db, file, req.user.id, task.id, null);
    await db.run('INSERT INTO task_history (task_id,user_id,action,note) VALUES (?,?,?,?)', [task.id, req.user.id, 'attached', 'Added evidence']);
    res.status(201).json({ ok: true });
  } catch (e) {
    if (file) removeFile(file.filename);
    throw e;
  }
});

/* Annual ISO plan: recurring items that are issued as tasks once a year. */
plan.use(requireRole('admin', 'management'));
const planRoles = assignableRoles('admin');

plan.get('/', async (_req, res) => {
  res.json(await db.all(`SELECT id, title, description, clause, priority, department, month,
    duration_days AS durationDays, last_issued_year AS lastIssuedYear FROM plan_items ORDER BY month, id`));
});

plan.post('/', async (req, res) => {
  const b = req.body;
  const month = Number(b.month), duration = Number(b.durationDays);
  if (!Number.isInteger(month) || month < 1 || month > 12) fail(400, 'Choose a month.');
  if (!Number.isInteger(duration) || duration < 1 || duration > 365) fail(400, 'Duration must be 1 to 365 days.');
  await db.run('INSERT INTO plan_items (title,description,clause,priority,department,month,duration_days) VALUES (?,?,?,?,?,?,?)', [
    text(b.title, 'Title'), text(b.description, 'Description', 4000), oneOf(b.clause, Object.keys(CLAUSES), 'ISO clause'),
    oneOf(b.priority, PRIORITIES, 'priority'), oneOf(b.department, planRoles, 'department'), month, duration]);
  res.status(201).json({ ok: true });
});

plan.delete('/:id', async (req, res) => {
  await db.run('DELETE FROM plan_items WHERE id=?', [id(req.params.id)]);
  res.json({ ok: true });
});

plan.post('/issue', async (req, res) => {
  const year = Number(req.body?.year);
  const current = Number(day().slice(0, 4));
  if (year !== current && year !== current + 1) fail(400, `Choose ${current} or ${current + 1}.`);
  const created = await transaction(async (tx) => {
    let count = 0;
    const items = await tx.all('SELECT * FROM plan_items WHERE last_issued_year IS NULL OR last_issued_year<? FOR UPDATE', [year]);
    for (const item of items) {
      const start = `${year}-${String(item.month).padStart(2, '0')}-01`;
      const due = new Date(Date.UTC(year, item.month - 1, item.duration_days)).toISOString().slice(0, 10);
      const people = await tx.all('SELECT id FROM users WHERE active=1 AND role=? AND id<>?', [item.department, req.user.id]);
      for (const person of people) {
        const { insertId } = await tx.run(
          `INSERT INTO tasks (title,description,clause,priority,start_date,due_date,assignee_id,assigner_id)
           VALUES (?,?,?,?,?,?,?,?)`,
          [item.title, item.description, item.clause, item.priority, start, due, person.id, req.user.id]);
        await tx.run('INSERT INTO task_history (task_id,user_id,action,note) VALUES (?,?,?,?)',
          [insertId, req.user.id, 'assigned', `Annual plan ${year}`]);
        await notify(person.id, `Annual plan task: ${item.title}`, `/tasks?open=${insertId}`, tx);
        count++;
      }
      // An item with nobody to receive it stays pending.
      if (people.length) await tx.run('UPDATE plan_items SET last_issued_year=? WHERE id=?', [year, item.id]);
    }
    await audit(req.user.id, 'plan-issue', `${year}: ${count} tasks`, tx);
    return count;
  });
  res.json({ created });
});
