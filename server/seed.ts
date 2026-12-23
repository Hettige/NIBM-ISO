import { db } from './db.ts';
import { hashPassword } from './auth.ts';
import { config } from './config.ts';
import { day } from './util.ts';
import type { Role, Status } from '../shared/constants.ts';

/** Local demonstration password. Change it, or set DEMO_DATA=0, before real use. */
export const DEMO_PASSWORD = 'Demo@1234';

const PEOPLE: [string, string, string, string, string, Role][] = [
  ['admin', 'Mr', 'System', 'Administrator', 'A', 'admin'],
  ['head', 'Dr', 'Nimal', 'Perera', 'A', 'management'],
  ['academic', 'Ms', 'Sanduni', 'Fernando', 'B', 'academic'],
  ['lecturer', 'Mr', 'Kasun', 'Silva', 'C', 'academic'],
  ['office', 'Mrs', 'Ruwani', 'Jayawardena', 'C', 'non_academic'],
  ['itsup', 'Mr', 'Tharindu', 'Bandara', 'B', 'it_supervisor'],
];

/** Fills an empty database. Does nothing once any user exists. */
export async function seed() {
  if (await db.one('SELECT id FROM users LIMIT 1')) return;
  const hash = await hashPassword(DEMO_PASSWORD);
  const ids: Record<string, number> = {};
  for (const [username, title, first, last, grade, role] of config.demoData ? PEOPLE : PEOPLE.slice(0, 1)) {
    ids[username] = (await db.run(
      'INSERT INTO users (username,password_hash,title,first_name,last_name,grade,role,must_change) VALUES (?,?,?,?,?,?,?,?)',
      [username, hash, title, first, last, grade, role, config.demoData ? 0 : 1])).insertId;
  }
  if (!config.demoData) return;

  const tasks: [string, string, string, Status, number, number, string, string][] = [
    ['Update the quality policy', '5', 'Critical', 'in_progress', -20, -2, 'academic', 'head'],
    ['Review course module outlines', '8', 'Important', 'assigned', -3, 12, 'lecturer', 'academic'],
    ['Internal audit of student records', '9', 'Important', 'submitted', -15, 4, 'office', 'head'],
    ['Server room maintenance log', '7', 'Normal', 'completed', -30, -5, 'itsup', 'head'],
    ['Risk register for semester examinations', '6', 'Critical', 'assigned', -1, 6, 'academic', 'head'],
    ['Collect student feedback', '9', 'Normal', 'completed', -40, -12, 'lecturer', 'head'],
    ['Corrective action for audit findings', '10', 'Important', 'in_progress', -6, 20, 'office', 'head'],
    ['Backup restoration test', '8', 'Low', 'declined', -8, 9, 'itsup', 'admin'],
  ];
  for (const [title, clause, priority, status, start, due, assignee, assigner] of tasks) {
    const { insertId } = await db.run(
      `INSERT INTO tasks (title,description,clause,priority,status,start_date,due_date,assignee_id,assigner_id,completed_at,created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      [title, `${title}. Attach the supporting evidence before you submit the task.`, clause, priority, status,
        day(start), day(due), ids[assignee], ids[assigner], status === 'completed' ? `${day(due - 1)} 10:00:00` : null, `${day(start)} 09:00:00`]);
    await db.run('INSERT INTO task_history (task_id,user_id,action) VALUES (?,?,?)', [insertId, ids[assigner], 'assigned']);
    if (status !== 'completed') await db.run('INSERT INTO notifications (user_id,text,link) VALUES (?,?,?)',
      [ids[assignee], `New task: ${title}`, `/tasks?open=${insertId}`]);
  }
  for (const [title, description, start, end] of [
    ['Management review meeting', 'Quarterly review of the quality management system.', 5, 5],
    ['Surveillance audit', 'External certification body visit.', 24, 26],
  ] as const) {
    await db.run('INSERT INTO events (title,description,start_date,end_date,created_by) VALUES (?,?,?,?,?)',
      [title, description, day(start), day(end), ids.head]);
  }
  for (const [title, clause, priority, department, month, days] of [
    ['Annual internal audit', '9', 'Critical', 'academic', 2, 30],
    ['Staff competence and training review', '7', 'Important', 'non_academic', 3, 21],
    ['Information asset and backup review', '8', 'Important', 'it_supervisor', 4, 14],
  ] as const) {
    await db.run('INSERT INTO plan_items (title,description,clause,priority,department,month,duration_days) VALUES (?,?,?,?,?,?,?)',
      [title, `${title} as required by the annual ISO plan.`, clause, priority, department, month, days]);
  }
  const { insertId } = await db.run('INSERT INTO messages (sender_id,subject,body,audience) VALUES (?,?,?,?)',
    [ids.head, 'Welcome to the new ISO portal', 'Please check your assigned tasks and confirm that your profile details are correct.', 'Everyone']);
  for (const name of Object.keys(ids)) if (name !== 'head')
    await db.run('INSERT INTO message_recipients (message_id,user_id) VALUES (?,?)', [insertId, ids[name]]);
}
