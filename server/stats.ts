import { db } from './db.ts';
import { day } from './util.ts';
import { taskSelect, visibility } from './routes/tasks.ts';
import type { User } from '../shared/constants.ts';

export const OPEN = ['assigned', 'in_progress', 'submitted'];
export const isLate = (t: any) => (t.status === 'assigned' || t.status === 'in_progress') && t.dueDate < day();

export function summarise(rows: any[]) {
  const active = rows.filter((t) => t.status !== 'cancelled');
  const done = active.filter((t) => t.status === 'completed');
  const onTime = done.filter((t) => String(t.completedAt).slice(0, 10) <= t.dueDate);
  return {
    total: active.length,
    open: active.filter((t) => OPEN.includes(t.status)).length,
    completed: done.length,
    overdue: active.filter(isLate).length,
    completionRate: active.length ? Math.round((done.length / active.length) * 100) : 0,
    onTimeRate: done.length ? Math.round((onTime.length / done.length) * 100) : 0,
  };
}
export const group = (rows: any[], key: string, labels: Record<string, string>) =>
  Object.entries(labels).map(([value, label]) => ({ label, ...summarise(rows.filter((t) => t[key] === value)) }));

export async function visibleTasks(user: User) {
  const [where, params] = visibility(user);
  return db.all(`${taskSelect} WHERE ${where} ORDER BY t.due_date, t.id`, params);
}
