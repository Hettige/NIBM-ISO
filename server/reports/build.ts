import { db } from '../db.ts';
import { group, isLate, summarise, visibleTasks } from '../stats.ts';
import { date, fail, id, oneOf } from '../util.ts';
import { CLAUSES, isLeader, PRIORITIES, REPORTS, reportsFor, ROLES, STATUSES } from '../../shared/constants.ts';
import type { ReportType, Role, User } from '../../shared/constants.ts';

export interface Section { title: string; columns: string[]; rows: (string | number)[][]; widths: number[] }
export interface Report {
  type: ReportType; title: string; generatedBy: string; generatedAt: string; filters: string[];
  summary: [string, string | number][]; sections: Section[];
}

const percent = (n: number, of: number) => (of ? `${n}%` : '-');

/** One description of a report, rendered to the screen, PDF, Excel and CSV. */
export async function buildReport(query: Record<string, unknown>, user: User): Promise<Report> {
  const type = oneOf(query.type ?? 'summary', Object.keys(REPORTS) as ReportType[], 'report');
  if (!reportsFor(user.role).includes(type)) fail(403, 'You do not have permission to run that report.');

  const pick = (key: string) => (typeof query[key] === 'string' && query[key] ? (query[key] as string) : '');
  const from = pick('from') && date(pick('from'), 'From date');
  const to = pick('to') && date(pick('to'), 'To date');
  if (from && to && to < from) fail(400, 'The "to" date cannot be before the "from" date.');

  const filters: string[] = [];
  if (from || to) filters.push(`${type === 'audit' ? 'Recorded' : 'Due'} ${from || 'any date'} to ${to || 'any date'}`);
  const report: Report = {
    type, title: REPORTS[type], filters, summary: [], sections: [],
    generatedBy: `${user.firstName} ${user.lastName} (${ROLES[user.role]})`,
    generatedAt: new Date().toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }),
  };

  if (type === 'audit') {
    const rows = await db.all(`SELECT a.action, a.detail, a.created_at AS createdAt, CONCAT(u.first_name,' ',u.last_name) AS name
      FROM audit_log a LEFT JOIN users u ON u.id=a.user_id
      WHERE (?='' OR a.created_at>=?) AND (?='' OR a.created_at<DATE_ADD(?, INTERVAL 1 DAY))
      ORDER BY a.id DESC LIMIT 5000`, [from, from || '1970-01-01', to, to || '1970-01-01']);
    report.summary = [['Entries', rows.length], ['People', new Set(rows.map((r) => r.name)).size]];
    report.sections = [{ title: 'Recorded actions', columns: ['When', 'Who', 'Action', 'Detail'], widths: [18, 22, 18, 60],
      rows: rows.map((r) => [r.createdAt.slice(0, 16), r.name ?? '-', r.action, r.detail]) }];
    return report;
  }

  const department = pick('department') && oneOf(pick('department'), Object.keys(ROLES) as Role[], 'department');
  const clause = pick('clause') && oneOf(pick('clause'), Object.keys(CLAUSES), 'ISO clause');
  const priority = pick('priority') && oneOf(pick('priority'), PRIORITIES, 'priority');
  const status = pick('status') && oneOf(pick('status'), [...Object.keys(STATUSES), 'overdue'], 'status');
  const assignee = pick('assigneeId') ? id(pick('assigneeId')) : 0;

  let rows = (await visibleTasks(user)).filter((t) =>
    (!from || t.dueDate >= from) && (!to || t.dueDate <= to) && (!department || t.department === department) &&
    (!clause || t.clause === clause) && (!priority || t.priority === priority) && (!assignee || t.assigneeId === assignee) &&
    (!status || (status === 'overdue' ? isLate(t) : t.status === status)));
  if (type === 'overdue') rows = rows.filter(isLate);

  if (department) filters.push(`Department: ${ROLES[department as Role]}`);
  if (clause) filters.push(`ISO 9001 clause: ${clause}. ${CLAUSES[clause as keyof typeof CLAUSES]}`);
  if (priority) filters.push(`Priority: ${priority}`);
  if (status) filters.push(`Status: ${status === 'overdue' ? 'Overdue' : STATUSES[status as keyof typeof STATUSES]}`);
  if (assignee) filters.push(`Assigned to: ${rows[0]?.assignee ?? `user #${assignee}`}`);

  const s = summarise(rows);
  report.summary = [['Total tasks', s.total], ['Open', s.open], ['Overdue', s.overdue], ['Completed', s.completed],
    ['Completion rate', percent(s.completionRate, s.total)], ['Completed on time', percent(s.onTimeRate, s.completed)]];

  const statusText = (t: any) => STATUSES[t.status as keyof typeof STATUSES] + (isLate(t) ? ' (overdue)' : '');
  const performance = (title: string, label: string, groups: ({ label: string } & ReturnType<typeof summarise>)[]): Section => ({
    title, columns: [label, 'Total', 'Open', 'Overdue', 'Completed', 'Completion', 'On time'], widths: [34, 9, 9, 10, 11, 12, 10],
    rows: groups.map((g) => [g.label, g.total, g.open, g.overdue, g.completed, percent(g.completionRate, g.total), percent(g.onTimeRate, g.completed)]),
  });
  const register: Section = {
    title: type === 'overdue' ? 'Overdue tasks' : 'Tasks',
    columns: ['ID', 'Title', 'Clause', 'Priority', 'Status', 'Assigned to', 'Assigned by', 'Start', 'Due', 'Completed'],
    widths: [6, 34, 7, 10, 18, 19, 19, 11, 11, 11],
    rows: rows.map((t) => [t.id, t.title, t.clause, t.priority, statusText(t), t.assignee, t.assigner, t.startDate, t.dueDate,
      t.completedAt ? t.completedAt.slice(0, 10) : '-']),
  };

  if (type === 'summary') {
    report.sections = [
      ...(isLeader(user.role) ? [performance('By department', 'Department', group(rows, 'department', ROLES).filter((g) => g.total))] : []),
      performance('By ISO 9001 clause', 'Clause', group(rows, 'clause', CLAUSES).map((g, i) => ({ ...g, label: `${i + 4}. ${g.label}` }))),
      performance('By priority', 'Priority', group(rows, 'priority', Object.fromEntries(PRIORITIES.map((p) => [p, p])))),
      { title: 'By status', columns: ['Status', 'Tasks'], widths: [34, 9],
        rows: Object.entries(STATUSES).map(([key, label]) => [label, rows.filter((t) => t.status === key).length]) },
    ];
  } else if (type === 'staff') {
    const names: Record<string, string> = Object.fromEntries(rows.map((t) => [t.assigneeId, t.assignee]));
    const people = Object.entries(names).map(([key, label]) => ({ label, ...summarise(rows.filter((t) => t.assigneeId === Number(key))) }))
      .sort((a, b) => a.label.localeCompare(b.label));
    report.sections = [performance('By person', 'Name', people)];
  } else {
    report.sections = [register];
  }
  return report;
}
