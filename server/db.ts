import mysql from 'mysql2/promise';
import type { Pool, PoolConnection, ResultSetHeader } from 'mysql2/promise';
import { config } from './config.ts';

const schema = [
  `users (
    id INT AUTO_INCREMENT PRIMARY KEY, username VARCHAR(40) NOT NULL UNIQUE, password_hash VARCHAR(255) NOT NULL,
    title VARCHAR(10) NOT NULL, first_name VARCHAR(60) NOT NULL, last_name VARCHAR(60) NOT NULL,
    grade CHAR(1) NOT NULL DEFAULT 'A', role VARCHAR(20) NOT NULL,
    active TINYINT NOT NULL DEFAULT 1, must_change TINYINT NOT NULL DEFAULT 0,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP)`,
  `email_outbox (
    id INT AUTO_INCREMENT PRIMARY KEY, user_id INT NULL, to_email VARCHAR(120) NOT NULL, subject VARCHAR(200) NOT NULL,
    body VARCHAR(1000) NOT NULL, link VARCHAR(100) NOT NULL, status VARCHAR(10) NOT NULL DEFAULT 'queued',
    attempts TINYINT NOT NULL DEFAULT 0, error VARCHAR(300) NOT NULL DEFAULT '',
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, sent_at DATETIME NULL, INDEX (status),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL)`,
  `sessions (
    token_hash CHAR(64) PRIMARY KEY, user_id INT NOT NULL, expires_at BIGINT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE)`,
  `tasks (
    id INT AUTO_INCREMENT PRIMARY KEY, title VARCHAR(150) NOT NULL, description TEXT NOT NULL,
    clause VARCHAR(2) NOT NULL, priority VARCHAR(10) NOT NULL, status VARCHAR(20) NOT NULL DEFAULT 'assigned',
    start_date DATE NOT NULL, due_date DATE NOT NULL, assignee_id INT NOT NULL, assigner_id INT NOT NULL,
    completed_at DATETIME NULL, created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX (assignee_id, status), INDEX (assigner_id), INDEX (due_date),
    FOREIGN KEY (assignee_id) REFERENCES users(id), FOREIGN KEY (assigner_id) REFERENCES users(id))`,
  `task_history (
    id INT AUTO_INCREMENT PRIMARY KEY, task_id INT NOT NULL, user_id INT NOT NULL, action VARCHAR(20) NOT NULL,
    note VARCHAR(1000) NOT NULL DEFAULT '', created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE CASCADE, FOREIGN KEY (user_id) REFERENCES users(id))`,
  `messages (
    id INT AUTO_INCREMENT PRIMARY KEY, sender_id INT NOT NULL, thread_id INT NULL, subject VARCHAR(150) NOT NULL,
    body TEXT NOT NULL, audience VARCHAR(100) NOT NULL, created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX (thread_id), FOREIGN KEY (sender_id) REFERENCES users(id))`,
  `message_recipients (
    message_id INT NOT NULL, user_id INT NOT NULL, read_at DATETIME NULL, PRIMARY KEY (message_id, user_id),
    INDEX (user_id), FOREIGN KEY (message_id) REFERENCES messages(id) ON DELETE CASCADE,
    FOREIGN KEY (user_id) REFERENCES users(id))`,
  `documents (
    id INT AUTO_INCREMENT PRIMARY KEY, name VARCHAR(255) NOT NULL, stored_name VARCHAR(80) NOT NULL,
    size INT NOT NULL, uploaded_by INT NOT NULL, task_id INT NULL, message_id INT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (uploaded_by) REFERENCES users(id), FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE CASCADE,
    FOREIGN KEY (message_id) REFERENCES messages(id) ON DELETE CASCADE)`,
  `notifications (
    id INT AUTO_INCREMENT PRIMARY KEY, user_id INT NOT NULL, text VARCHAR(300) NOT NULL, link VARCHAR(100) NOT NULL,
    read_at DATETIME NULL, created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX (user_id, read_at), FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE)`,
  `events (
    id INT AUTO_INCREMENT PRIMARY KEY, title VARCHAR(150) NOT NULL, description VARCHAR(1000) NOT NULL DEFAULT '',
    start_date DATE NOT NULL, end_date DATE NOT NULL, created_by INT NOT NULL,
    FOREIGN KEY (created_by) REFERENCES users(id))`,
  `plan_items (
    id INT AUTO_INCREMENT PRIMARY KEY, title VARCHAR(150) NOT NULL, description TEXT NOT NULL,
    clause VARCHAR(2) NOT NULL, priority VARCHAR(10) NOT NULL, department VARCHAR(20) NOT NULL,
    month TINYINT NOT NULL, duration_days SMALLINT NOT NULL, last_issued_year SMALLINT NULL)`,
  `audit_log (
    id INT AUTO_INCREMENT PRIMARY KEY, user_id INT NULL, action VARCHAR(40) NOT NULL, detail VARCHAR(300) NOT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, FOREIGN KEY (user_id) REFERENCES users(id))`,
];

// Columns added after version 2.0; applied to databases that already exist.
const upgrades: [string, string, string][] = [
  ['users', 'email', "VARCHAR(120) NOT NULL DEFAULT ''"],
  ['users', 'email_notifications', 'TINYINT NOT NULL DEFAULT 1'],
  ['notifications', 'kind', "VARCHAR(10) NOT NULL DEFAULT 'task'"],
  ['notifications', 'dedupe', 'VARCHAR(80) NULL UNIQUE'],
  ['message_recipients', 'starred', 'TINYINT NOT NULL DEFAULT 0'],
  ['message_recipients', 'trashed', 'TINYINT NOT NULL DEFAULT 0'],
  ['events', 'category', "VARCHAR(12) NOT NULL DEFAULT 'Meeting'"],
  ['events', 'location', "VARCHAR(120) NOT NULL DEFAULT ''"],
  ['events', 'start_time', "VARCHAR(5) NOT NULL DEFAULT ''"],
];

type Params = unknown[];
type Runner = Pool | PoolConnection;

export interface Db {
  all<T = any>(sql: string, params?: Params): Promise<T[]>;
  one<T = any>(sql: string, params?: Params): Promise<T | undefined>;
  run(sql: string, params?: Params): Promise<ResultSetHeader>;
}

const wrap = (r: Runner): Db => ({
  async all<T>(sql: string, params: Params = []) { return (await r.query(sql, params))[0] as T[]; },
  async one<T>(sql: string, params: Params = []) { return ((await r.query(sql, params))[0] as T[])[0]; },
  async run(sql: string, params: Params = []) { return (await r.query(sql, params))[0] as ResultSetHeader; },
});

let pool: Pool;
export let db: Db;

/** Creates the database and tables when they do not exist, then opens the pool. */
export async function initDb() {
  const { database, ...server } = config.db;
  if (!/^\w+$/.test(database)) throw new Error('DB_NAME may contain only letters, numbers and underscores.');
  const boot = await mysql.createConnection(server);
  await boot.query(`CREATE DATABASE IF NOT EXISTS \`${database}\` CHARACTER SET utf8mb4`);
  await boot.end();
  pool = mysql.createPool({ ...config.db, dateStrings: true, connectionLimit: 10 });
  for (const table of schema) await pool.query(`CREATE TABLE IF NOT EXISTS ${table} ENGINE=InnoDB`);
  db = wrap(pool);
  for (const [table, column, definition] of upgrades) {
    const exists = await db.one('SELECT 1 AS found FROM information_schema.columns WHERE table_schema=? AND table_name=? AND column_name=?',
      [database, table, column]);
    if (!exists) await pool.query(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

export async function transaction<T>(work: (tx: Db) => Promise<T>): Promise<T> {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const result = await work(wrap(conn));
    await conn.commit();
    return result;
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }
}

export const closeDb = () => pool.end();
