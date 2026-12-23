# NIBM ISO Portal — quality task and compliance management

A web application for managing ISO 9001 quality tasks across an institute: assigning work, tracking it to
confirmation, and reporting on compliance.

**Stack:** React · TypeScript · Express · Node.js · MySQL

This is my NIBM first-year, final-semester degree assignment (2017.1). It is a student project and is not an
official system of the National Institute of Business Management; the NIBM name and logo belong to the institute.

![Dashboard](docs/dashboard.jpg)

## Features

- Role-based dashboards for administrator, management and staff
- Task cycle with acceptance, submission, confirmation, history and attachments
- Calendar with month, week and agenda views, and `.ics` export
- PDF, Excel and CSV reports; searchable and filterable tables
- Internal mail, in-app notifications, due-date reminders and optional email copies
- Annual ISO plan, document library, member management and audit trail

| Tasks | Calendar |
| --- | --- |
| ![Tasks](docs/tasks.jpg) | ![Calendar](docs/calendar.jpg) |

| Reports | Internal mail |
| --- | --- |
| ![Reports](docs/reports.jpg) | ![Messages](docs/messages.jpg) |

## Try it (Windows)

1. Install [Node.js](https://nodejs.org) 24 or later.
2. Install MySQL 8 — the easiest way is [WampServer](https://www.wampserver.com/en/). Start it and wait until it is running.
3. Download this project (green **Code** button → **Download ZIP**) and extract it.
4. Double-click `start.bat`. The first run installs the packages, so it needs an internet connection.
5. The portal opens at http://localhost:4000. Sign in with a demo account below.

The database is created automatically with sample data. The default settings expect MySQL user `root` with no
password on port 3306; if yours differ, edit `.env` (created on first run) and start again.

On macOS or Linux: `cp .env.example .env`, then `npm install`, `npm run build`, `npm start`.

### Things to try

1. Sign in as `head` and assign a task to Academic Staff.
2. Sign in as `academic`, accept the task and submit it for confirmation.
3. Sign in as `head` again, confirm it, then download a report as PDF.

## Demo accounts

All use the password `Demo@1234`.

| Username | Role |
| --- | --- |
| admin | System Administrator |
| head | Management Head |
| academic | Academic Staff (can assign to academic staff) |
| lecturer | Academic Staff |
| office | Non-Academic Staff |
| itsup | IT Supervisor |

These are for local demonstration only. For real use, set `DEMO_DATA=0` in `.env` **before the first
start**: only `admin` is created and it must change its password at first sign-in.

## Notifications and mail

- **In the app:** bell menu, pop-up alerts, a notification centre, and optional desktop alerts.
- **Reminders:** checked hourly for tasks due within three days, due today, or overdue.
- **Internal mail:** inbox, starred, sent and trash, several recipients, department broadcast, forward and attachments.
- **Email copies (optional):** off until you add a mail account; see *Email setup* below.

## Reports, filters and calendar

- **Reports:** compliance summary, task register, overdue tasks, staff performance and audit trail (administrator),
  filtered and downloaded as PDF, Excel or CSV.
- **Tables:** search, filters, sortable columns, paging and CSV export of the filtered rows.
- **Calendar:** month, week and agenda views; event types, time and venue; edit and delete; `.ics` export
  for Outlook or Google Calendar.

## Task cycle

Assigned → accepted (in progress) → submitted → confirmed (completed).
An assignee may decline with a reason; a reviewer may return or cancel with a reason.
Nobody can confirm their own work. Every step is recorded in the task history and the audit trail.

## Email setup (optional)

Email is off until you give the application a mail account. Without it everything else works, including in-app
notifications and internal mail.

1. Open the `.env` file in the project folder with Notepad. `start.bat` creates it on the first run.
2. Fill in your mail account. This is a Gmail example:

   ```ini
   SMTP_HOST=smtp.gmail.com
   SMTP_PORT=587
   SMTP_USER=youraddress@gmail.com
   SMTP_PASSWORD=your-16-letter-app-password
   MAIL_FROM=youraddress@gmail.com
   APP_URL=http://localhost:4000
   ```

3. Gmail needs an [app password](https://myaccount.google.com/apppasswords), not your normal password. Turn on
   2-Step Verification first. Other providers give you their own host, port and password.
4. Restart the application (close the window and run `start.bat` again).
5. Sign in as `admin`, add your email under *Account settings*, then open *Email delivery* and press
   **Send me a test**. If it fails, the error is shown in the delivery log on the same page.

On a hosted server, set `APP_URL` to your own `https://` address so that the links in emails work.
Some hosting providers block outgoing SMTP ports, so always send a test. Never commit or share your `.env` file.

Each person receives email only if their account has an address and *Email me my notifications* is ticked.
See *Which notifications are emailed* below.

## Development

- `npm run dev:api` and `npm run dev:web` — live reload (web on http://localhost:5173)
- `npm run typecheck`
- `npm test` — API tests; needs MySQL running, uses a throw-away `nibm_iso_test` database

## Hosting on a server

1. Install Node.js 24 and MySQL 8. Create a MySQL user for this application only, with its own password.
2. Copy the project, without `node_modules`, `.env` and `uploads`, then run `npm install` and `npm run build`.
3. Create `.env` with: the database user, `DEMO_DATA=0` (before the first start), `APP_URL=https://your-address`
   and the `SMTP_*` values (see *Email setup*).
4. Put a reverse proxy with an HTTPS certificate (Caddy, nginx or IIS) in front of `http://127.0.0.1:4000`.
5. Keep `npm start` running as a service, and back up the database and the `uploads` folder.

### Which notifications are emailed

Task assignments, progress and comments, annual plan tasks, internal messages, new, changed or cancelled events,
and due-date reminders.
