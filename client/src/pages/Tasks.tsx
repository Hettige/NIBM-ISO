import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useData } from '../api.ts';
import { DataTable } from '../DataTable.tsx';
import type { Column } from '../DataTable.tsx';
import { ErrorText, formatDate, isOverdue, PageHead, Priority, StatusBadge, useUser } from '../ui.tsx';
import { assignableRoles, CLAUSES, ROLES, STATUSES } from '../../../shared/constants.ts';
import type { Status } from '../../../shared/constants.ts';
import { TaskPanel, NewTask } from './TaskPanel.tsx';

export function Tasks() {
  const user = useUser();
  const { data, error, reload } = useData<any[]>('/tasks');
  const [params, setParams] = useSearchParams();
  const [creating, setCreating] = useState(() => params.get('new') === '1' && assignableRoles(user.role).length > 0);
  const view = params.get('view') ?? 'all';
  const status = params.get('status') ?? '';
  const open = params.get('open');
  const set = (key: string, value: string) => setParams((p) => { value ? p.set(key, value) : p.delete(key); return p; });

  const rows = data?.filter((t) => (view !== 'mine' || t.assigneeId === user.id) && (view !== 'issued' || t.assignerId === user.id));
  const columns: Column<any>[] = [
    { label: 'Task', value: (t) => t.title, render: (t) => <><button className="link">{t.title}</button><small>From {t.assigner}</small></> },
    { label: 'Clause', value: (t) => `${t.clause}. ${CLAUSES[t.clause as keyof typeof CLAUSES]}`, filter: 'select', render: (t) => t.clause },
    { label: 'Priority', value: (t) => t.priority, filter: 'select', render: (t) => <Priority value={t.priority} /> },
    { label: 'Status', value: (t) => STATUSES[t.status as Status], filter: 'select', render: (t) => <StatusBadge task={t} /> },
    { label: 'Timing', value: (t) => (isOverdue(t) ? 'Overdue' : 'On schedule'), filter: 'select', hidden: true },
    { label: 'Assigned to', value: (t) => t.assignee, filter: 'select' },
    { label: 'Department', value: (t) => ROLES[t.department as keyof typeof ROLES], filter: 'select', hidden: true },
    { label: 'Assigned by', value: (t) => t.assigner, filter: 'select', hidden: true },
    { label: 'Due', value: (t) => t.dueDate, filter: 'date', render: (t) => formatDate(t.dueDate) },
  ];
  const initial: Record<string, string> = status === 'overdue' ? { Timing: 'Overdue' } : status ? { Status: STATUSES[status as Status] } : {};

  return (
    <>
      <PageHead title="Tasks" sub="Assigned → accepted → submitted → confirmed">
        {assignableRoles(user.role).length > 0 && <button className="primary" onClick={() => setCreating(true)}>New task</button>}
      </PageHead>
      <div className="tabs">
        {[['all', 'All visible'], ['mine', 'My tasks'], ['issued', 'Assigned by me']].map(([key, label]) => (
          <button key={key} className={view === key ? 'on' : ''} onClick={() => set('view', key === 'all' ? '' : key)}>{label}</button>
        ))}
      </div>
      <ErrorText>{error}</ErrorText>
      <DataTable key={status} rows={rows} columns={columns} initial={initial} exportName="iso-tasks" empty="No tasks match these filters."
        onRowClick={(t) => set('open', String(t.id))} />
      {open && <TaskPanel key={open} id={open} onClose={() => set('open', '')} onChange={reload} />}
      {creating && <NewTask onClose={() => { setCreating(false); set('new', ''); }} onCreated={() => { setCreating(false); set('new', ''); reload(); }} />}
    </>
  );
}
