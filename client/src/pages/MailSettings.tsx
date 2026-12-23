import { DataTable } from '../DataTable.tsx';
import { useState } from 'react';
import { api, useData } from '../api.ts';
import { ErrorText, formatDate, PageHead } from '../ui.tsx';

export function MailSettings() {
  const { data, error, reload } = useData('/mail');
  const [result, setResult] = useState('');
  async function test() {
    try { await api('/mail/test', 'POST'); setResult('Test message processed. See the delivery log below.'); reload(); }
    catch (e: any) { setResult(e.message); }
  }
  return (
    <>
      <PageHead title="Email delivery" sub="Copies of notifications sent to staff mailboxes">
        <button className="primary" onClick={test} disabled={!data?.configured}>Send me a test</button>
      </PageHead>
      <ErrorText>{error}</ErrorText>
      {result && <p className="notice">{result}</p>}
      {data && (
        <section className="card">
          <h2>{data.configured ? 'Email is switched on' : 'Email is switched off'}</h2>
          {data.configured ? <p className="muted">Sending through {data.host} as {data.from}.</p> : (
            <p className="muted">Fill in <code>SMTP_HOST</code>, <code>SMTP_USER</code>, <code>SMTP_PASSWORD</code> and <code>MAIL_FROM</code> in
              the <code>.env</code> file, then restart the application. In-app notifications work without it.</p>
          )}
        </section>
      )}
      <DataTable rows={data?.outbox as any[]} exportName="iso-email-log" empty="No email has been queued." columns={[
        { label: 'Created', value: (m) => m.createdAt, filter: 'date', render: (m) => `${formatDate(m.createdAt)} ${m.createdAt.slice(11, 16)}` },
        { label: 'To', value: (m) => m.toEmail, filter: 'select' },
        { label: 'Subject', value: (m) => m.subject },
        { label: 'Status', value: (m) => m.status, filter: 'select', render: (m) => <>
          <span className={`badge ${m.status === 'sent' ? 's-completed' : m.status === 'failed' ? 's-declined' : 's-assigned'}`}>{m.status}</span>
          {m.error && <small>{m.error}</small>}</> },
      ]} />
    </>
  );
}
