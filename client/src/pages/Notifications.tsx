import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api.ts';
import { Icon } from '../icons.tsx';
import type { IconName } from '../icons.tsx';
import { Empty, formatDate, PageHead } from '../ui.tsx';

export const KINDS: Record<string, [string, IconName]> = {
  task: ['Tasks', 'tasks'], message: ['Messages', 'mail'], event: ['Events', 'calendar'], reminder: ['Reminders', 'alert'],
};

export const Notice = ({ n, onOpen }: { n: any; onOpen: (n: any) => void }) => (
  <button className={`notice-row ${n.readAt ? '' : 'unread'}`} onClick={() => onOpen(n)}>
    <span className={`kind k-${n.kind}`}><Icon name={(KINDS[n.kind] ?? KINDS.task)[1]} size={16} /></span>
    <span>{n.text}<small>{formatDate(n.createdAt)} {n.createdAt.slice(11, 16)}</small></span>
  </button>
);

export function Notifications({ data, reload }: { data?: any; reload: () => void }) {
  const [filter, setFilter] = useState('all');
  const [range, setRange] = useState({ search: '', from: '', to: '' });
  const navigate = useNavigate();
  const [permission, setPermission] = useState(() => ('Notification' in window ? Notification.permission : 'denied'));
  const rows = (data?.items ?? []).filter((n: any) => (filter === 'all' || (filter === 'unread' ? !n.readAt : n.kind === filter)) &&
    n.text.toLowerCase().includes(range.search.toLowerCase()) &&
    (!range.from || n.createdAt.slice(0, 10) >= range.from) && (!range.to || n.createdAt.slice(0, 10) <= range.to));

  async function open(n: any) {
    if (!n.readAt) await api('/notifications/read', 'POST', { id: n.id });
    reload();
    navigate(n.link);
  }
  return (
    <>
      <PageHead title="Notifications" sub="Task updates, mail, events and due-date reminders">
        {permission === 'default' && <button onClick={() => Notification.requestPermission().then(setPermission)}>Enable desktop alerts</button>}
        <button onClick={async () => { await api('/notifications/read', 'POST', {}); reload(); }}>Mark all read</button>
        <button onClick={async () => { await api('/notifications/read', 'DELETE'); reload(); }}>Clear read</button>
      </PageHead>
      <div className="tabs">
        {[['all', 'All'], ['unread', 'Unread'], ...Object.entries(KINDS).map(([k, v]) => [k, v[0]])].map(([k, l]) => (
          <button key={k} className={filter === k ? 'on' : ''} onClick={() => setFilter(k)}>{l}</button>
        ))}
      </div>
      <section className="card">
        <div className="filter-bar">
          <label className="search"><span>Search</span><input type="search" value={range.search} onChange={(e) => setRange({ ...range, search: e.target.value })} /></label>
          <label><span>From</span><input type="date" value={range.from} onChange={(e) => setRange({ ...range, from: e.target.value })} /></label>
          <label><span>To</span><input type="date" value={range.to} onChange={(e) => setRange({ ...range, to: e.target.value })} /></label>
        </div>
        {rows.length === 0 && <Empty>No notifications.</Empty>}
        {rows.map((n: any) => <Notice key={n.id} n={n} onOpen={open} />)}
      </section>
    </>
  );
}
