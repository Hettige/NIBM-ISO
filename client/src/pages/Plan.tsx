import { DataTable } from '../DataTable.tsx';
import { useState } from 'react';
import { api, useData } from '../api.ts';
import { ErrorText, Field, Form, Modal, Options, PageHead, Priority } from '../ui.tsx';
import { assignableRoles, CLAUSES, PRIORITIES, ROLES } from '../../../shared/constants.ts';

const MONTHS = Array.from({ length: 12 }, (_, i) => new Date(2000, i, 1).toLocaleDateString('en-GB', { month: 'long' }));

export function Plan() {
  const { data, error, reload } = useData<any[]>('/plan');
  const [adding, setAdding] = useState(false);
  const [result, setResult] = useState('');
  const year = new Date().getFullYear();

  async function issue(y: number) {
    if (!confirm(`Create tasks for every plan item not yet issued for ${y}?`)) return;
    try {
      const { created } = await api('/plan/issue', 'POST', { year: y });
      setResult(created ? `${created} tasks created for ${y}.` : `Nothing left to issue for ${y}.`);
      reload();
    } catch (e: any) { setResult(e.message); }
  }
  async function remove(item: any) {
    if (!confirm(`Remove "${item.title}" from the plan? Tasks already issued are kept.`)) return;
    await api(`/plan/${item.id}`, 'DELETE');
    reload();
  }
  return (
    <>
      <PageHead title="Annual ISO plan" sub="Recurring work, issued once a year to every member of a department">
        <button onClick={() => issue(year)}>Issue {year}</button>
        <button onClick={() => issue(year + 1)}>Issue {year + 1}</button>
        <button className="primary" onClick={() => setAdding(true)}>New plan item</button>
      </PageHead>
      {result && <p className="notice">{result}</p>}
      <ErrorText>{error}</ErrorText>
      <DataTable rows={data} exportName="iso-annual-plan" empty="No plan items found." columns={[
        { label: 'Item', value: (p) => p.title },
        { label: 'Clause', value: (p) => p.clause, filter: 'select' },
        { label: 'Priority', value: (p) => p.priority, filter: 'select', render: (p) => <Priority value={p.priority} /> },
        { label: 'Department', value: (p) => ROLES[p.department as keyof typeof ROLES], filter: 'select' },
        { label: 'Month', value: (p) => MONTHS[p.month - 1], filter: 'select' },
        { label: 'Days', value: (p) => p.durationDays },
        { label: 'Last issued', value: (p) => p.lastIssuedYear ?? 'Never', filter: 'select' },
      ]} actions={(p: any) => <button onClick={() => remove(p)}>Remove</button>} />
      {adding && (
        <Modal title="New plan item" onClose={() => setAdding(false)}>
          <Form submit="Add to plan" onSubmit={async (_, v) => { await api('/plan', 'POST', v); setAdding(false); reload(); }}>
            <Field label="Title"><input name="title" required maxLength={150} autoFocus /></Field>
            <Field label="Description"><textarea name="description" required maxLength={4000} /></Field>
            <div className="row">
              <Field label="ISO 9001 clause"><select name="clause">{Object.entries(CLAUSES).map(([v, l]) => <option key={v} value={v}>{v}. {l}</option>)}</select></Field>
              <Field label="Priority"><select name="priority" defaultValue="Normal"><Options items={PRIORITIES} /></select></Field>
            </div>
            <div className="row">
              <Field label="Department"><select name="department">{assignableRoles('admin').map((r) => <option key={r} value={r}>{ROLES[r]}</option>)}</select></Field>
              <Field label="Start month"><select name="month">{MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}</select></Field>
              <Field label="Days allowed"><input type="number" name="durationDays" min={1} max={365} defaultValue={30} required /></Field>
            </div>
          </Form>
        </Modal>
      )}
    </>
  );
}
