import { useState } from 'react';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useData } from '../api.ts';
import { Donut, ProgressRows, Ring, Trend } from '../charts.tsx';
import { Icon } from '../icons.tsx';
import type { IconName } from '../icons.tsx';
import { Avatar, Empty, ErrorText, formatDate, Priority, StatusBadge, useUser } from '../ui.tsx';
import { assignableRoles, isLeader, ROLES } from '../../../shared/constants.ts';
import type { Role } from '../../../shared/constants.ts';

export const Stats = ({ s }: { s: any }) => {
  const cards: [string, ReactNode, IconName, string, string][] = [
    ['Total tasks', s.total, 'tasks', 'blue', '/tasks'],
    ['Open', s.open, 'clock', 'amber', '/tasks'],
    ['Overdue', s.overdue, 'alert', 'red', '/tasks?status=overdue'],
    ['Completed', s.completed, 'check', 'teal', '/tasks?status=completed'],
    ['Completion rate', `${s.completionRate}%`, 'chart', 'violet', '/reports'],
    ['Completed on time', s.completed ? `${s.onTimeRate}%` : '—', 'shield', 'navy', '/reports'],
  ];
  return (
    <div className="stats">
      {cards.map(([label, value, icon, tone, to]) => (
        <Link className={`card stat ${tone}`} key={label} to={to}>
          <span className="stat-icon"><Icon name={icon} size={22} /></span>
          <div><strong>{value}</strong><span>{label}</span></div>
        </Link>
      ))}
    </div>
  );
};

const INTRO: Record<Role, string> = {
  admin: 'Oversee accounts, activity and compliance across the institute.',
  management: 'Monitor departments and confirm the work submitted to you.',
  academic: 'Keep your teaching and quality tasks on schedule.',
  non_academic: 'Your compliance work and deadlines in one place.',
  it_supervisor: 'Track the systems and information tasks assigned to you.',
};

const Panel = ({ title, to, more = 'View all', children, className = '' }: { title: string; to?: string; more?: string; children: ReactNode; className?: string }) => (
  <section className={`card ${className}`}>
    <div className="card-head"><h2>{title}</h2>{to && <Link to={to}>{more}</Link>}</div>
    {children}
  </section>
);

export function Dashboard() {
  const user = useUser();
  const [period, setPeriod] = useState('all');
  const [department, setDepartment] = useState('');
  const { data, error } = useData(`/dashboard?period=${period}&department=${department}`);
  if (!data) return <ErrorText>{error}</ErrorText>;
  const leader = isLeader(user.role);
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const actions: [string, string, IconName, boolean][] = [
    ['New task', '/tasks?new=1', 'plus', assignableRoles(user.role).length > 0],
    ['Compose message', '/messages?compose=1', 'send', true],
    ['My tasks', '/tasks?view=mine', 'tasks', !leader],
    ['Members', '/members', 'users', leader],
  ];

  return (
    <>
      <section className="hero">
        <div>
          <p>{new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</p>
          <h1>{greeting}, {user.firstName}</h1>
          <p>{ROLES[user.role]} · {INTRO[user.role]}</p>
          <div className="actions">
            {actions.filter((a) => a[3]).map(([label, to, icon]) => <Link key={label} className="button" to={to}><Icon name={icon} size={16} />{label}</Link>)}
          </div>
        </div>
        <div className="hero-ring">
          <Ring percent={leader ? data.summary.completionRate : data.mine.completionRate} label={leader ? 'institute' : 'my tasks'} />
        </div>
      </section>

      <div className="filter-bar dash">
        <label><span>Due date period</span>
          <select value={period} onChange={(e) => setPeriod(e.target.value)}>
            <option value="all">All time</option><option value="month">This month</option>
            <option value="quarter">This quarter</option><option value="year">This year</option>
          </select>
        </label>
        {leader && (
          <label><span>Department</span>
            <select value={department} onChange={(e) => setDepartment(e.target.value)}>
              <option value="">All departments</option>
              {Object.entries(ROLES).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </label>
        )}
      </div>

      <Stats s={data.summary} />

      <div className="grid two">
        <Panel title="Needs your attention" to="/tasks">
          {data.attention.length === 0 && <Empty>Nothing is waiting for you.</Empty>}
          <ul className="list">
            {data.attention.map((t: any) => (
              <li key={t.id}>
                <Link to={`/tasks?open=${t.id}`}><strong>{t.title}</strong><small>Due {formatDate(t.dueDate)} · {t.assignee}</small></Link>
                <Priority value={t.priority} /><StatusBadge task={t} />
              </li>
            ))}
          </ul>
        </Panel>
        <Panel title="Tasks by status"><Donut items={data.byStatus.filter((s: any) => s.key !== 'cancelled')} caption="tasks" /></Panel>
      </div>

      <div className="grid two">
        <Panel title="Six-month activity"><Trend data={data.trend} /></Panel>
        <Panel title="Completion by ISO 9001 clause" to="/reports" more="Reports">
          <ProgressRows rows={data.byClause.map((c: any, i: number) => ({ ...c, label: `${i + 4}. ${c.label}` }))} />
        </Panel>
      </div>

      {leader && (
        <div className="grid two">
          <Panel title="Department performance">
            {data.byDepartment.length ? <ProgressRows rows={data.byDepartment} /> : <Empty>No department tasks yet.</Empty>}
          </Panel>
          <Panel title="Open workload">
            {data.workload.length === 0 && <Empty>No open tasks.</Empty>}
            <ul className="list">
              {data.workload.map((w: any) => (
                <li key={w.name}>
                  <div className="person"><Avatar name={w.name} /><strong>{w.name}</strong></div>
                  <span className="badge s-assigned">{w.open} open</span>
                  {w.overdue > 0 && <span className="badge s-overdue">{w.overdue} overdue</span>}
                </li>
              ))}
            </ul>
          </Panel>
        </div>
      )}

      <div className="grid two">
        <Panel title="Latest messages" to="/messages">
          {data.messages.length === 0 && <Empty>No messages yet.</Empty>}
          <ul className="list">
            {data.messages.map((m: any) => (
              <li key={m.id} className={m.readAt ? '' : 'unread'}>
                <Avatar name={m.sender} />
                <Link to={`/messages?open=${m.id}`}><strong>{m.subject}</strong><small>{m.sender} · {formatDate(m.createdAt)}</small></Link>
              </li>
            ))}
          </ul>
        </Panel>
        <Panel title="Upcoming events" to="/calendar" more="Calendar">
          {data.events.length === 0 && <Empty>No upcoming events.</Empty>}
          <ul className="list">
            {data.events.map((e: any) => {
              const d = new Date(`${e.startDate}T00:00:00`);
              return (
                <li key={e.id}>
                  <span className="date-chip"><b>{d.getDate()}</b>{d.toLocaleDateString('en-GB', { month: 'short' })}</span>
                  <div><strong>{e.title}</strong><small>{formatDate(e.startDate)}</small></div>
                </li>
              );
            })}
          </ul>
        </Panel>
      </div>

      {data.admin && (
        <div className="grid two">
          <Panel title="Accounts by role" to="/members" more="Manage">
            <ul className="list">
              {data.admin.users.map((u: any) => <li key={u.label}><div><strong>{u.label}</strong></div><span className="badge">{u.active} active of {u.total}</span></li>)}
            </ul>
          </Panel>
          <Panel title="Recent activity" to="/audit" more="Audit trail">
            <ul className="list">
              {data.admin.activity.map((a: any) => (
                <li key={a.id}><div><strong>{a.action}</strong><small>{a.name ?? '—'} · {a.detail}</small></div><small>{a.createdAt.slice(11, 16)}</small></li>
              ))}
            </ul>
          </Panel>
        </div>
      )}
    </>
  );
}
