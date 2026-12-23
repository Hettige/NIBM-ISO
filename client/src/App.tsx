import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, NavLink, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { api, useData } from './api.ts';
import { Icon } from './icons.tsx';
import type { IconName } from './icons.tsx';
import { Avatar, UserContext } from './ui.tsx';
import { isLeader, ROLES } from '../../shared/constants.ts';
import type { User } from '../../shared/constants.ts';
import { Login } from './pages/Login.tsx';
import { Dashboard } from './pages/Dashboard.tsx';
import { Tasks } from './pages/Tasks.tsx';
import { Calendar } from './pages/Calendar.tsx';
import { Messages } from './pages/Messages.tsx';
import { Notice, Notifications } from './pages/Notifications.tsx';
import { MailSettings } from './pages/MailSettings.tsx';
import { Documents } from './pages/Documents.tsx';
import { Plan } from './pages/Plan.tsx';
import { Members } from './pages/Members.tsx';
import { Reports } from './pages/Reports.tsx';
import { Audit } from './pages/Audit.tsx';
import { Account, PasswordForm } from './pages/Account.tsx';

export function App() {
  const [user, setUser] = useState<User | null>();
  const refresh = useCallback(() => { api<User>('/auth/me').then(setUser, () => setUser(null)); }, []);
  useEffect(() => {
    refresh();
    const out = () => setUser(null);
    window.addEventListener('signed-out', out);
    return () => window.removeEventListener('signed-out', out);
  }, [refresh]);

  if (user === undefined) return <div className="center muted">Loading…</div>;
  if (!user) return <Login onLogin={setUser} />;
  if (user.mustChange) return (
    <div className="center"><div className="card narrow">
      <h1>Choose a new password</h1>
      <p className="muted">Your password is temporary. Set your own to continue.</p>
      <PasswordForm onDone={refresh} />
    </div></div>
  );
  return <UserContext.Provider value={{ user, refresh }}><Shell key={user.id} user={user} onLogout={() => setUser(null)} /></UserContext.Provider>;
}

/** Shows a pop-up (and a desktop alert, if allowed) for notifications that arrive while the page is open. */
function useArrivals(items?: any[]) {
  const [toast, setToast] = useState<any>();
  const last = useRef<number>(undefined);
  useEffect(() => {
    if (!items) return;
    const newest = items[0]?.id ?? 0;
    if (last.current !== undefined && newest > last.current) {
      setToast(items[0]);
      if ('Notification' in window && Notification.permission === 'granted') new Notification('NIBM ISO', { body: items[0].text, icon: '/icon.png' });
    }
    last.current = newest;
  }, [items]);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(undefined), 6000);
    return () => clearTimeout(t);
  }, [toast]);
  return [toast, () => setToast(undefined)] as const;
}

function Shell({ user, onLogout }: { user: User; onLogout: () => void }) {
  const [menu, setMenu] = useState(false);
  const [bell, setBell] = useState(false);
  const { data, reload } = useData('/notifications');
  const [toast, dismiss] = useArrivals(data?.items);
  const location = useLocation();
  const navigate = useNavigate();
  useEffect(() => { setMenu(false); setBell(false); reload(); }, [location.pathname, reload]);
  useEffect(() => { const t = setInterval(reload, 15000); return () => clearInterval(t); }, [reload]);

  const leader = isLeader(user.role);
  const nav: [string, string, IconName, boolean, number?][] = [
    ['/', 'Dashboard', 'dashboard', true], ['/tasks', 'Tasks', 'tasks', true], ['/calendar', 'Calendar', 'calendar', true],
    ['/messages', 'Messages', 'mail', true, data?.messages], ['/notifications', 'Notifications', 'bell', true, data?.unread],
    ['/documents', 'Documents', 'file', true], ['/reports', 'Reports', 'chart', true], ['/plan', 'Annual plan', 'plan', leader],
    ['/members', 'Members', 'users', leader], ['/audit', 'Audit trail', 'shield', user.role === 'admin'],
    ['/email', 'Email delivery', 'send', user.role === 'admin'],
  ];
  const name = `${user.firstName} ${user.lastName}`;

  async function logout() { await api('/auth/logout', 'POST'); navigate('/'); onLogout(); }
  async function open(n: any) {
    setBell(false);
    dismiss();
    if (!n.readAt) await api('/notifications/read', 'POST', { id: n.id });
    reload();
    navigate(n.link);
  }

  return (
    <div className="shell">
      <aside className={menu ? 'open' : ''}>
        <div className="brand"><img src="/icon.png" alt="NIBM" /><div><strong>ISO Portal</strong><small>Quality management</small></div></div>
        <nav>
          {nav.filter((n) => n[3]).map(([to, label, icon, , count]) => (
            <NavLink key={to} to={to} end={to === '/'}>
              <Icon name={icon} />{label}{!!count && <span className="count">{count}</span>}
            </NavLink>
          ))}
        </nav>
      </aside>
      {menu && <div className="scrim" onClick={() => setMenu(false)} />}
      <div className="main">
        <div className="topbar">
          <button className="ghost menu" onClick={() => setMenu(!menu)} aria-label="Menu"><Icon name="menu" size={22} /></button>
          <strong className="institute">National Institute of Business Management</strong>
          <div className="spacer" />
          <Link className="round" to="/messages" aria-label="Messages"><Icon name="mail" />{data?.messages > 0 && <span className="count">{data.messages}</span>}</Link>
          <div className="bell">
            <button className="round" onClick={() => setBell(!bell)} aria-label="Notifications">
              <Icon name="bell" />{data?.unread > 0 && <span className="count">{data.unread}</span>}
            </button>
            {bell && (
              <div className="dropdown">
                <div className="card-head"><strong>Notifications</strong><Link to="/notifications" onClick={() => setBell(false)}>View all</Link></div>
                {data?.items.length ? data.items.slice(0, 8).map((n: any) => <Notice key={n.id} n={n} onOpen={open} />) : <p className="muted">No notifications yet.</p>}
              </div>
            )}
          </div>
          <Link to="/account" className="who"><Avatar name={name} /><span><strong>{name}</strong><small>{ROLES[user.role]}</small></span></Link>
          <button className="round" onClick={logout} aria-label="Sign out" title="Sign out"><Icon name="logout" /></button>
        </div>
        <main>
          <Routes>
            <Route path="/" element={<Dashboard />} />
            <Route path="/tasks" element={<Tasks />} />
            <Route path="/calendar" element={<Calendar />} />
            <Route path="/messages" element={<Messages onRead={reload} />} />
            <Route path="/notifications" element={<Notifications data={data} reload={reload} />} />
            <Route path="/documents" element={<Documents />} />
            <Route path="/reports" element={<Reports />} />
            <Route path="/account" element={<Account />} />
            {leader && <Route path="/plan" element={<Plan />} />}
            {leader && <Route path="/members" element={<Members />} />}
            {user.role === 'admin' && <Route path="/audit" element={<Audit />} />}
            {user.role === 'admin' && <Route path="/email" element={<MailSettings />} />}
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </main>
      </div>
      {toast && (
        <div className="toast" role="status">
          <Notice n={toast} onOpen={open} />
          <button className="ghost" onClick={dismiss} aria-label="Dismiss">✕</button>
        </div>
      )}
    </div>
  );
}
