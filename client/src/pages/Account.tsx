import { useState } from 'react';
import { api } from '../api.ts';
import { Field, Form, Options, PageHead, useUser, UserContext } from '../ui.tsx';
import { useContext } from 'react';
import { passwordProblem, TITLES } from '../../../shared/constants.ts';

export function PasswordForm({ onDone }: { onDone: () => void }) {
  const [round, setRound] = useState(0);
  return (
    <Form key={round} submit="Change password" onSubmit={async (_, v) => {
      if (v.next !== v.repeat) throw new Error('The new passwords do not match.');
      const problem = passwordProblem(v.next);
      if (problem) throw new Error(problem);
      await api('/auth/password', 'PUT', v);
      setRound(round + 1);
      onDone();
    }}>
      <Field label="Current password"><input type="password" name="current" autoComplete="current-password" required /></Field>
      <Field label="New password"><input type="password" name="next" autoComplete="new-password" required /></Field>
      <Field label="Repeat new password"><input type="password" name="repeat" autoComplete="new-password" required /></Field>
    </Form>
  );
}

export function Account() {
  const user = useUser();
  const { refresh } = useContext(UserContext);
  const [saved, setSaved] = useState('');
  return (
    <>
      <PageHead title="Account settings" sub={`Signed in as ${user.username}`} />
      {saved && <p className="notice">{saved}</p>}
      <div className="grid two">
        <section className="card">
          <h2>Profile</h2>
          <Form submit="Save profile" onSubmit={async (_, v) => { await api('/auth/profile', 'PUT', v); refresh(); setSaved('Profile saved.'); }}>
            <Field label="Email (for notifications)"><input type="email" name="email" defaultValue={user.email} maxLength={120} /></Field>
            <label className="check"><input type="checkbox" name="emailNotifications" defaultChecked={user.emailNotifications} />Email me my notifications</label>
            <Field label="Title"><select name="title" defaultValue={user.title}><Options items={TITLES} /></select></Field>
            <Field label="First name"><input name="firstName" defaultValue={user.firstName} required maxLength={60} /></Field>
            <Field label="Last name"><input name="lastName" defaultValue={user.lastName} required maxLength={60} /></Field>
          </Form>
        </section>
        <section className="card">
          <h2>Password</h2>
          <PasswordForm onDone={() => setSaved('Password changed.')} />
        </section>
      </div>
    </>
  );
}
