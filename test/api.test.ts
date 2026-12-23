// Needs a running MySQL server. Uses its own database, which is dropped afterwards.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo, Server } from 'node:net';

process.env.DB_NAME = 'nibm_iso_test';
process.env.DEMO_DATA = '1';
process.env.SMTP_HOST = 'smtp.invalid';
process.env.MAIL_FROM = 'iso@example.test';
process.env.UPLOAD_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'iso-test-'));

const database = await import('../server/db.ts');
const { initDb, closeDb } = database;
const { seed, DEMO_PASSWORD } = await import('../server/seed.ts');
const { createApp } = await import('../server/app.ts');

let server: Server;
let base = '';

before(async () => {
  await initDb();
  await database.db.run('DROP DATABASE nibm_iso_test');
  await closeDb();
  await initDb();
  await seed();
  server = createApp().listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
});
after(async () => {
  server.close();
  await database.db.run('DROP DATABASE nibm_iso_test');
  await closeDb();
  fs.rmSync(process.env.UPLOAD_DIR!, { recursive: true, force: true });
});

async function client(username: string) {
  let cookie = '';
  const call = async (url: string, method = 'GET', body?: object | FormData) => {
    const form = body instanceof FormData;
    const res = await fetch(base + url, {
      method,
      headers: { 'x-requested-with': 'iso-app', cookie, ...(body && !form ? { 'content-type': 'application/json' } : {}) },
      body: form ? body : body && JSON.stringify(body),
    });
    cookie = res.headers.get('set-cookie')?.split(';')[0] ?? cookie;
    const data: any = res.headers.get('content-type')?.includes('json') ? await res.json() : await res.text();
    return { status: res.status, data };
  };
  const login = await call('/auth/login', 'POST', { username, password: DEMO_PASSWORD });
  assert.equal(login.status, 200);
  return call;
}

const newTask = (extra: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries({
    title: 'Audit', description: 'Check records', clause: '9', priority: 'Normal',
    startDate: '2030-01-01', dueDate: '2030-01-31', ...extra,
  })) f.set(k, v);
  return f;
};

test('requests need a session, and writes need the request header', async () => {
  assert.equal((await fetch(`${base}/tasks`)).status, 401);
  assert.equal((await fetch(`${base}/auth/login`, { method: 'POST' })).status, 403);
  const bad = await fetch(`${base}/auth/login`, {
    method: 'POST', headers: { 'x-requested-with': 'iso-app', 'content-type': 'application/json' },
    body: JSON.stringify({ username: "' OR 1=1 --", password: 'x' }),
  });
  assert.equal(bad.status, 401);
});

test('full task cycle with permissions and attachment', async () => {
  const [head, staff, other, office] = await Promise.all(['head', 'academic', 'lecturer', 'office'].map(client));
  const assigneeId = String((await staff('/auth/me')).data.id);
  const form = newTask({ assigneeId });
  form.set('file', new Blob(['evidence']), 'proof.txt');
  const created = await head('/tasks', 'POST', form);
  assert.equal(created.status, 201);
  const url = `/tasks/${created.data.ids[0]}`;

  assert.equal((await other(url)).status, 404, 'unrelated staff cannot read it');
  assert.equal((await office('/tasks', 'POST', newTask({ assigneeId }))).status, 403);
  assert.equal((await head(`${url}/action`, 'POST', { action: 'accept' })).status, 409, 'only the assignee accepts');
  assert.equal((await staff(`${url}/action`, 'POST', { action: 'accept' })).status, 200);
  assert.equal((await staff(`${url}/action`, 'POST', { action: 'submit' })).status, 200);
  assert.equal((await staff(`${url}/action`, 'POST', { action: 'confirm' })).status, 409, 'no self-confirmation');
  assert.equal((await head(`${url}/action`, 'POST', { action: 'return' })).status, 400, 'a reason is required');
  assert.equal((await head(`${url}/action`, 'POST', { action: 'confirm' })).status, 200);

  const task = (await staff(url)).data;
  assert.equal(task.status, 'completed');
  assert.equal(task.history.length, 4);
  const download = `/documents/${task.files[0].id}/download`;
  assert.equal((await staff(download)).data, 'evidence');
  assert.equal((await other(download)).status, 404);
});

test('validation rejects bad input and unsafe files', async () => {
  const head = await client('head');
  assert.equal((await head('/tasks', 'POST', newTask({ department: 'academic', dueDate: '2029-01-01' }))).status, 400);
  const form = new FormData();
  form.set('file', new Blob(['<?php']), 'shell.php');
  assert.equal((await head('/documents', 'POST', form)).status, 400);
});

test('department assignment, annual plan and reports', async () => {
  const head = await client('head');
  assert.equal((await head('/tasks', 'POST', newTask({ department: 'academic' }))).data.ids.length, 2);
  const year = new Date().getFullYear() + 1;
  assert.equal((await head('/plan/issue', 'POST', { year })).data.created, 4);
  assert.equal((await head('/plan/issue', 'POST', { year })).data.created, 0, 'never issued twice');
  assert.ok((await head('/reports/data?type=register')).data.sections[0].rows.length > 8);
  assert.match((await head('/reports/file?type=register&format=csv')).data, /Assigned to/);
  assert.equal((await head('/dashboard')).status, 200);
  assert.equal((await head('/events')).data.events.length, 2);
});

test('messages reach their recipients only', async () => {
  const [head, staff, office] = await Promise.all(['head', 'academic', 'office'].map(client));
  assert.equal((await staff('/messages', 'POST', { department: 'all', subject: 's', body: 'b' })).status, 403);
  assert.equal((await head('/messages', 'POST', { department: 'academic', subject: 'Note', body: 'Hello' })).status, 201);
  const received = (await staff('/messages')).data.find((m: any) => m.subject === 'Note');
  assert.ok(received);
  assert.equal((await office('/messages', 'POST', { replyTo: received.id, subject: 's', body: 'b' })).status, 404);
  assert.equal((await staff('/messages', 'POST', { replyTo: received.id, subject: 'Re', body: 'Thanks' })).status, 201);
});

test('member management is limited by role and disabling ends access', async () => {
  const [head, staff] = await Promise.all(['head', 'office'].map(client));
  assert.equal((await staff('/users')).status, 403);
  const account = { title: 'Mr', firstName: 'A', lastName: 'B', grade: 'A', username: 'newperson', password: 'Temp@12345' };
  assert.equal((await head('/users', 'POST', { ...account, role: 'admin' })).status, 400);
  assert.equal((await head('/users', 'POST', { ...account, role: 'academic' })).status, 201);
  const id = (await staff('/auth/me')).data.id;
  assert.equal((await head(`/users/${id}/active`, 'POST', { active: false })).status, 200);
  assert.equal((await staff('/tasks')).status, 401);
});

test('library documents can be deleted by their uploader only', async () => {
  const [head, staff, other] = await Promise.all(['head', 'academic', 'lecturer'].map(client));
  const form = new FormData();
  form.set('file', new Blob(['policy']), 'policy.txt');
  assert.equal((await staff('/documents', 'POST', form)).status, 201);
  const doc = (await head('/documents')).data.find((d: any) => d.name === 'policy.txt');
  assert.equal((await other(`/documents/${doc.id}`, 'DELETE')).status, 403);
  assert.equal((await staff(`/documents/${doc.id}`, 'DELETE')).status, 200);
});

test('reminders are raised once and queued as email', async () => {
  const { sendReminders } = await import('../server/reminders.ts');
  const { processOutbox, setSender } = await import('../server/mail.ts');
  const sent: any[] = [];
  setSender(async (m) => { sent.push(m); });
  const staff = await client('lecturer');
  const me = (await staff('/auth/me')).data;
  assert.equal((await staff('/auth/profile', 'PUT', { ...me, email: 'not-an-address' })).status, 400);
  assert.equal((await staff('/auth/profile', 'PUT', { ...me, email: 'lecturer@example.test', emailNotifications: true })).status, 200);
  const head = await client('head');
  await head('/tasks', 'POST', newTask({ assigneeId: String(me.id), title: 'Old <b>task</b>', startDate: '2020-01-01', dueDate: '2020-01-02' }));
  await sendReminders();
  await sendReminders();
  const items = (await staff('/notifications')).data.items;
  assert.equal(items.filter((n: any) => n.text === 'Overdue: Old <b>task</b>').length, 1);
  await processOutbox();
  assert.ok(sent.length >= 2);
  assert.ok(sent.every((m) => m.to === 'lecturer@example.test' && !m.html.includes('<b>')));
  assert.equal((await staff('/mail')).status, 403);
});

test('mail folders, several recipients and dashboards for every role', async () => {
  const [head, admin, staff, office] = await Promise.all(['head', 'admin', 'academic', 'itsup'].map(client));
  const ids = await Promise.all([staff, office].map(async (c) => (await c('/auth/me')).data.id));
  assert.equal((await head('/messages', 'POST', { recipientIds: ids.join(','), subject: 'Both', body: 'x' })).status, 201);
  const msg = (await staff('/messages')).data.find((m: any) => m.subject === 'Both');
  await staff(`/messages/${msg.id}/flag`, 'POST', { flag: 'trash' });
  assert.ok(!(await staff('/messages')).data.some((m: any) => m.id === msg.id));
  assert.ok((await staff('/messages?box=trash')).data.some((m: any) => m.id === msg.id));
  assert.ok((await office('/messages')).data.some((m: any) => m.id === msg.id), 'other copy is unaffected');
  assert.ok((await admin('/dashboard')).data.admin.users.length);
  assert.equal((await staff('/dashboard')).data.admin, null);
  assert.equal((await staff('/dashboard')).data.trend.length, 6);
});

test('reports are real files, filtered and permission-checked', async () => {
  const [admin, head, staff] = await Promise.all(['admin', 'head', 'academic'].map(client));
  for (const type of ['summary', 'register', 'overdue', 'staff', 'audit']) {
    for (const [format, magic] of [['pdf', '%PDF'], ['xlsx', 'PK'], ['csv', '']]) {
      const res = await admin(`/reports/file?type=${type}&format=${format}`);
      assert.equal(res.status, 200, `${type}.${format}`);
      assert.ok(String(res.data).replace(/^\ufeff/, '').startsWith(magic), `${type}.${format} content`);
    }
  }
  assert.equal((await head('/reports/data?type=audit')).status, 403);
  assert.equal((await head('/reports/data?from=2031-01-01&to=2030-01-01')).status, 400);
  const clause = (await head('/reports/data?type=register&clause=9')).data.sections[0].rows;
  assert.ok(clause.length && clause.every((r: any) => r[2] === '9'));
  const own = (await staff('/reports/data?type=register')).data.sections[0].rows;
  assert.ok(own.every((r: any) => [r[5], r[6]].includes('Sanduni Fernando')), 'staff see only their own tasks');
  assert.equal((await head('/dashboard?period=month&department=academic')).status, 200);
});

test('events can be edited with type, time and place', async () => {
  const [head, staff] = await Promise.all(['head', 'academic'].map(client));
  const event = { title: 'Audit visit', startDate: '2030-05-01', endDate: '2030-05-02', category: 'Audit', startTime: '09:30', location: 'Hall A' };
  assert.equal((await staff('/events', 'POST', event)).status, 403);
  assert.equal((await head('/events', 'POST', { ...event, startTime: '25:00' })).status, 400);
  assert.equal((await head('/events', 'POST', event)).status, 201);
  const saved = (await head('/events')).data.events.find((e: any) => e.title === 'Audit visit');
  assert.equal(saved.location, 'Hall A');
  assert.equal((await head(`/events/${saved.id}`, 'PUT', { ...event, startDate: '2030-05-02' })).status, 200);
  assert.ok((await staff('/notifications')).data.items.some((n: any) => n.text.startsWith('Event changed')));
  assert.equal((await head(`/events/${saved.id}`, 'DELETE')).status, 200);
});
