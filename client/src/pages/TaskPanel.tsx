import { useState } from 'react';
import { api, useData } from '../api.ts';
import { ACCEPT, ErrorText, Field, fileSize, Form, formatDate, Modal, Options, Priority, StatusBadge, today, useUser } from '../ui.tsx';
import { assignableRoles, CLAUSES, PRIORITIES, ROLES } from '../../../shared/constants.ts';
import type { TaskAction } from '../../../shared/constants.ts';

const LABELS: Record<TaskAction, string> = {
  accept: 'Accept task', decline: 'Decline', submit: 'Submit for confirmation', confirm: 'Confirm completion',
  return: 'Return for rework', cancel: 'Cancel task',
};
const NEEDS_REASON: TaskAction[] = ['decline', 'return', 'cancel'];

export function TaskPanel({ id, onClose, onChange }: { id: string; onClose: () => void; onChange: () => void }) {
  const { data: task, error, reload } = useData(`/tasks/${id}`);
  const [pending, setPending] = useState<TaskAction>();
  const [failure, setFailure] = useState('');
  const done = () => { setPending(undefined); setFailure(''); reload(); onChange(); };

  async function act(action: TaskAction) {
    if (NEEDS_REASON.includes(action)) return setPending(action);
    try { await api(`/tasks/${id}/action`, 'POST', { action }); done(); }
    catch (e: any) { setFailure(e.message); reload(); }
  }

  return (
    <Modal side title={task?.title ?? 'Task'} onClose={onClose}>
      <ErrorText>{error || failure}</ErrorText>
      {task && (
        <>
          <p className="chips"><StatusBadge task={task} /><Priority value={task.priority} /></p>
          <p>{task.description}</p>
          <dl>
            <dt>ISO clause</dt><dd>{task.clause}. {CLAUSES[task.clause as keyof typeof CLAUSES]}</dd>
            <dt>Assigned to</dt><dd>{task.assignee}</dd>
            <dt>Assigned by</dt><dd>{task.assigner}</dd>
            <dt>Start</dt><dd>{formatDate(task.startDate)}</dd>
            <dt>Due</dt><dd>{formatDate(task.dueDate)}</dd>
          </dl>
          <div className="actions">
            {task.actions.map((a: TaskAction) => (
              <button key={a} className={['accept', 'submit', 'confirm'].includes(a) ? 'primary' : ''} onClick={() => act(a)}>{LABELS[a]}</button>
            ))}
          </div>
          {pending && (
            <Form className="inline-form" submit={LABELS[pending]} onSubmit={async (_, v) => {
              await api(`/tasks/${id}/action`, 'POST', { action: pending, note: v.note }); done();
            }}>
              <Field label="Reason"><textarea name="note" required autoFocus maxLength={1000} /></Field>
            </Form>
          )}

          <h3>Evidence</h3>
          {task.files.length === 0 && <p className="muted">No files attached.</p>}
          <ul>{task.files.map((f: any) => <li key={f.id}><a href={`/api/documents/${f.id}/download`}>{f.name}</a> <small>{fileSize(f.size)}</small></li>)}</ul>
          {!['completed', 'cancelled'].includes(task.status) && (
            <Form key={task.files.length} className="row-form" submit="Attach" onSubmit={async (data) => { await api(`/tasks/${id}/files`, 'POST', data); done(); }}>
              <input type="file" name="file" accept={ACCEPT} required />
            </Form>
          )}

          <h3>History</h3>
          <ol className="timeline">
            {task.history.map((h: any) => (
              <li key={h.id}><strong>{h.name}</strong> {h.action} <small>{formatDate(h.createdAt)} {h.createdAt.slice(11, 16)}</small>{h.note && <p>{h.note}</p>}</li>
            ))}
          </ol>
          <Form key={`c${task.history.length}`} className="row-form" submit="Comment" onSubmit={async (_, v) => { await api(`/tasks/${id}/comments`, 'POST', v); done(); }}>
            <input name="note" placeholder="Add a comment" required maxLength={1000} />
          </Form>
        </>
      )}
    </Modal>
  );
}

export function NewTask({ onClose, onCreated }: { onClose: () => void; onCreated: () => void }) {
  const user = useUser();
  const roles = assignableRoles(user.role);
  const { data: people } = useData<any[]>('/tasks/assignees');
  const [mode, setMode] = useState<'person' | 'department'>('person');
  return (
    <Modal title="New task" onClose={onClose}>
      <Form submit="Assign task" onSubmit={async (data) => { await api('/tasks', 'POST', data); onCreated(); }}>
        <Field label="Title"><input name="title" required maxLength={150} autoFocus /></Field>
        <Field label="Description"><textarea name="description" required maxLength={4000} /></Field>
        <div className="row">
          <Field label="ISO 9001 clause"><select name="clause">{Object.entries(CLAUSES).map(([v, l]) => <option key={v} value={v}>{v}. {l}</option>)}</select></Field>
          <Field label="Priority"><select name="priority" defaultValue="Normal"><Options items={PRIORITIES} /></select></Field>
        </div>
        <div className="row">
          <Field label="Start date"><input type="date" name="startDate" defaultValue={today()} required /></Field>
          <Field label="Due date"><input type="date" name="dueDate" required /></Field>
        </div>
        <div className="row">
          <Field label="Assign to">
            <select value={mode} onChange={(e) => setMode(e.target.value as typeof mode)}>
              <option value="person">One person</option>
              <option value="department">A whole department</option>
            </select>
          </Field>
          {mode === 'person' ? (
            <Field label="Person">
              <select name="assigneeId" required>
                <option value="">Select…</option>
                {people?.map((p) => <option key={p.id} value={p.id}>{p.name} ({ROLES[p.role as keyof typeof ROLES]})</option>)}
              </select>
            </Field>
          ) : (
            <Field label="Department"><select name="department">{roles.map((r) => <option key={r} value={r}>{ROLES[r]}</option>)}</select></Field>
          )}
        </div>
        <Field label="Attachment (optional, up to 10 MB)"><input type="file" name="file" accept={ACCEPT} /></Field>
      </Form>
    </Modal>
  );
}
