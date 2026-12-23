import { api } from '../api.ts';
import { Field, Form } from '../ui.tsx';
import type { User } from '../../../shared/constants.ts';

export const Login = ({ onLogin }: { onLogin: (u: User) => void }) => (
  <div className="login">
    <section>
      <span className="eyebrow">National Institute of Business Management</span>
      <h1>ISO quality management,<br /><em>in one place.</em></h1>
      <p>Assign, track and verify compliance work across departments, with the evidence attached.</p>
      <ul>
        <li>Task assignment with confirmation</li>
        <li>Notifications and internal mail</li>
        <li>Reports by department and ISO clause</li>
      </ul>
    </section>
    <div className="card narrow">
      <img src="/icon.png" alt="NIBM" />
      <h2>Sign in</h2>
      <Form submit="Sign in" onSubmit={async (_, v) => onLogin(await api('/auth/login', 'POST', v))}>
        <Field label="Username"><input name="username" autoComplete="username" required autoFocus /></Field>
        <Field label="Password"><input name="password" type="password" autoComplete="current-password" required /></Field>
      </Form>
      <p className="muted small">Forgotten your password? Ask your administrator to reset it.</p>
    </div>
  </div>
);
