import { DataTable } from '../DataTable.tsx';
import { useState } from 'react';
import { api, useData } from '../api.ts';
import { Field, ErrorText, Form, Modal, Options, PageHead, useUser } from '../ui.tsx';
import { GRADES, manageableRoles, ROLES, TITLES } from '../../../shared/constants.ts';
import type { User } from '../../../shared/constants.ts';

export function Members() {
  const me = useUser();
  const roles = manageableRoles(me.role);
  const { data, error, reload } = useData<User[]>('/users');
  const [editing, setEditing] = useState<User | 'new'>();
  const [resetting, setResetting] = useState<User>();
  const [failure, setFailure] = useState('');
  const close = () => { setEditing(undefined); setResetting(undefined); reload(); };
  const manageable = (u: User) => u.id !== me.id && roles.includes(u.role);

  async function toggle(u: User) {
    if (u.active && !confirm(`Disable ${u.firstName} ${u.lastName}? They will be signed out and cannot sign in.`)) return;
    try { await api(`/users/${u.id}/active`, 'POST', { active: !u.active }); setFailure(''); reload(); }
    catch (e: any) { setFailure(e.message); }
  }
  const current = editing === 'new' ? undefined : editing;
  return (
    <>
      <PageHead title="Members" sub="Accounts are disabled rather than deleted, so that records stay traceable">
        <button className="primary" onClick={() => setEditing('new')}>New account</button>
      </PageHead>
      <ErrorText>{error || failure}</ErrorText>
      <DataTable rows={data} exportName="iso-members" rowClass={(u) => (u.active ? '' : 'dim')} columns={[
        { label: 'Name', value: (u) => `${u.firstName} ${u.lastName}`, render: (u) => `${u.title}. ${u.firstName} ${u.lastName}` },
        { label: 'Username', value: (u) => u.username },
        { label: 'Email', value: (u) => u.email },
        { label: 'Role', value: (u) => ROLES[u.role], filter: 'select' },
        { label: 'Grade', value: (u) => u.grade, filter: 'select' },
        { label: 'Status', value: (u) => (u.active ? 'Active' : 'Disabled'), filter: 'select' },
      ]} actions={(u: User) => manageable(u) && <>
        <button onClick={() => setEditing(u)}>Edit</button>
        <button onClick={() => setResetting(u)}>Reset password</button>
        <button onClick={() => toggle(u)}>{u.active ? 'Disable' : 'Enable'}</button>
      </>} />
      {editing && (
        <Modal title={current ? `Edit ${current.username}` : 'New account'} onClose={() => setEditing(undefined)}>
          <Form submit="Save" onSubmit={async (_, v) => { await api(current ? `/users/${current.id}` : '/users', current ? 'PUT' : 'POST', v); close(); }}>
            <div className="row">
              <Field label="Title"><select name="title" defaultValue={current?.title}><Options items={TITLES} /></select></Field>
              <Field label="First name"><input name="firstName" defaultValue={current?.firstName} required maxLength={60} /></Field>
              <Field label="Last name"><input name="lastName" defaultValue={current?.lastName} required maxLength={60} /></Field>
            </div>
            <div className="row">
              <Field label="Role"><select name="role" defaultValue={current?.role ?? roles[roles.length - 1]}>{roles.map((r) => <option key={r} value={r}>{ROLES[r]}</option>)}</select></Field>
              <Field label="Grade"><select name="grade" defaultValue={current?.grade}><Options items={GRADES} /></select></Field>
            </div>
            <Field label="Email (optional)"><input type="email" name="email" defaultValue={current?.email} maxLength={120} /></Field>
            {!current && <>
              <Field label="Username"><input name="username" required minLength={3} maxLength={40} autoComplete="off" /></Field>
              <Field label="Temporary password"><input name="password" type="password" required autoComplete="new-password" /></Field>
            </>}
          </Form>
        </Modal>
      )}
      {resetting && (
        <Modal title={`Reset password for ${resetting.username}`} onClose={() => setResetting(undefined)}>
          <Form submit="Reset password" onSubmit={async (_, v) => { await api(`/users/${resetting.id}/password`, 'POST', v); close(); }}>
            <Field label="Temporary password"><input name="password" type="password" required autoComplete="new-password" /></Field>
          </Form>
        </Modal>
      )}
    </>
  );
}
