import { db } from './db.ts';
import { config } from './config.ts';
import type { Db } from './db.ts';

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}
export function fail(status: number, message: string): never { throw new HttpError(status, message); }

export function text(value: unknown, label: string, max = 150, required = true): string {
  const s = typeof value === 'string' ? value.trim() : '';
  if (required && !s) fail(400, `${label} is required.`);
  if (s.length > max) fail(400, `${label} must be at most ${max} characters.`);
  return s;
}
export function oneOf<T extends string>(value: unknown, allowed: readonly T[], label: string): T {
  if (!allowed.includes(value as T)) fail(400, `Choose a valid ${label}.`);
  return value as T;
}
export function date(value: unknown, label: string): string {
  const s = String(value ?? '');
  const d = new Date(`${s}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s)
    fail(400, `${label} must be a valid date.`);
  return s;
}
export function id(value: unknown): number {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1) fail(404, 'Record not found.');
  return n;
}
export function email(value: unknown): string {
  const s = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (s && (s.length > 120 || !/^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/.test(s))) fail(400, 'Enter a valid email address.');
  return s;
}
/** Local calendar date, offset by a number of days. */
export function day(offset = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
export type NotificationKind = 'task' | 'message' | 'event' | 'reminder';

/** Adds an in-app notification and queues an email copy. A repeated dedupe key is ignored. */
export async function notify(userId: number, message: string, link: string, conn: Db = db,
  kind: NotificationKind = 'task', dedupe: string | null = null) {
  const text = message.slice(0, 300);
  const added = await conn.run('INSERT IGNORE INTO notifications (user_id,text,link,kind,dedupe) VALUES (?,?,?,?,?)',
    [userId, text, link, kind, dedupe]);
  if (!added.affectedRows || !config.smtp.host) return;
  await conn.run(`INSERT INTO email_outbox (user_id,to_email,subject,body,link)
    SELECT id, email, ?, ?, ? FROM users WHERE id=? AND active=1 AND email<>'' AND email_notifications=1`,
    [`NIBM ISO: ${text}`.slice(0, 200), text, link, userId]);
}
export const audit = (userId: number | null, action: string, detail: string, conn: Db = db) =>
  conn.run('INSERT INTO audit_log (user_id,action,detail) VALUES (?,?,?)', [userId, action, detail.slice(0, 300)]);
