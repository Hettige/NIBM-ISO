import { db } from './db.ts';
import { day, notify } from './util.ts';

/** Raises one reminder per task for each stage: due within three days, due today, overdue. */
export async function sendReminders() {
  const tasks = await db.all(`SELECT t.id, t.title, t.due_date AS dueDate, t.assignee_id AS assigneeId FROM tasks t
    JOIN users u ON u.id=t.assignee_id AND u.active=1
    WHERE t.status IN ('assigned','in_progress') AND t.due_date<=?`, [day(3)]);
  for (const t of tasks) {
    const [stage, message] = t.dueDate < day() ? ['overdue', `Overdue: ${t.title}`]
      : t.dueDate === day() ? ['today', `Due today: ${t.title}`]
      : ['soon', `Due on ${t.dueDate}: ${t.title}`];
    await notify(t.assigneeId, message, `/tasks?open=${t.id}`, db, 'reminder', `task-${t.id}-${stage}`);
  }
}
