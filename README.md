# Todo Application — Assessment 3 (continued)

Node.js/Express + MongoDB + EJS todo app with JWT auth, due dates, automatic
overdue handling, and real-time WebSocket + email notifications.

## Requirements → implementation

| # | Requirement | Where |
|---|---|---|
| 1 | Task has a due date | `models/Task.js` (`dueDate`, required), create form in `views/tasks.ejs` |
| 2 | Overdue state | `status` enum: `pending / overdue / completed / deleted` |
| 3 | Auto-move to overdue when due date passed and not completed | `services/taskService.js → sweepOverdue()`, run by `services/scheduler.js` every 30s, at startup, and when a user loads their list |
| 4 | Overdue → real-time WebSocket + email to owner | `notifyOverdue()` in `taskService.js`, `services/notifier.js`, `utils/mailer.js` |
| 5 | Completed → real-time WebSocket to owner | `setCompleted()` in `taskService.js` |
| 6 | Users only get their own notifications | Sockets are registered per user id (`services/notifier.js`); every send targets one user id |
| 7 | WebSocket authenticated with the same JWT | `services/socketServer.js` verifies the JWT during the upgrade handshake (cookie, `Authorization: Bearer`, or `?token=`); invalid/missing → HTTP 401, wrong Origin → 403; socket is closed (code 4401) when its token expires |
| 8 | Disconnected users get no live messages but see correct state on return | Nothing is queued; state lives in MongoDB. Page loads sweep + read from DB, and the browser refreshes the list on reconnect |

Design notes:
- **Exactly-once notification.** A task flips to `overdue` with one atomic `findOneAndUpdate({status:'pending', dueDate:{$lt:now}})`; only the process that wins the update sends the notification, so the scheduler and page-load sweeps can't double-send.
- **Missed while asleep/down.** The scheduler sweeps immediately on startup, so tasks that went overdue while the server was off are fixed and notified on boot.
- **Email failures never break anything.** They're logged and the task still becomes overdue.

## Local setup

```bash
npm install
cp .env.example .env    # fill in MONGO_URI and JWT_SECRET
npm run dev             # or: npm start
```

Open http://localhost:3000, register (username, email, password), add a task
with a due date a minute or two ahead, and watch it flip to **overdue** with a
toast notification. Open the app in two tabs to see completion notifications
arrive in the other tab.

Without email settings, "emails" are just written to the log
(`[email not configured] would send to ...`).

## Environment variables

| Variable | Purpose |
|---|---|
| `MONGO_URI` | MongoDB connection string |
| `JWT_SECRET` | Signs login tokens (falls back to `SESSION_SECRET`; required in production) |
| `OVERDUE_CHECK_MS` | Overdue check interval, default `30000` |
| `MAIL_FROM` | Sender, e.g. `Todo App <you@example.com>` |
| `BREVO_API_KEY` | Send email over Brevo's HTTPS API (recommended on Render) |
| `SMTP_HOST` `SMTP_PORT` `SMTP_USER` `SMTP_PASS` | Send email over SMTP instead |

## Tests

```bash
npm test
```

40 tests: models, JWT auth, task CRUD/isolation, overdue sweep (exactly-once,
concurrent sweeps, email failure, scheduler), and the WebSocket server
(auth by cookie/Bearer/query, bad/expired/forged tokens, cross-origin refusal,
token-expiry close, per-user delivery, no replay for disconnected users).

## WebSocket protocol

Connect to `/ws` (same origin; the browser sends the auth cookie automatically).
Server → client JSON messages:

```json
{ "type": "task.overdue",   "message": "Task \"X\" is now overdue",        "task": { "id": "...", "title": "X", "status": "overdue",   "dueDate": "..." }, "at": "..." }
{ "type": "task.completed", "message": "Task \"X\" marked as completed",   "task": { "id": "...", "title": "X", "status": "completed", "dueDate": "..." }, "at": "..." }
```

Non-browser clients can authenticate with `Authorization: Bearer <jwt>`.

## Deploying on Render

1. Push to GitHub. Render → **New → Web Service** → pick the repo.
2. Build command `npm install`, start command `npm start`.
3. Environment variables: `MONGO_URI`, `JWT_SECRET` (or keep `SESSION_SECRET`), `NODE_ENV=production`, plus `MAIL_FROM` and `BREVO_API_KEY` for email.
4. Atlas → Network Access must allow `0.0.0.0/0`.

Notes:
- Render supports WebSockets on web services; no extra config needed.
- **Render's free tier blocks outbound SMTP**, so use `BREVO_API_KEY` (HTTPS) rather than `SMTP_*` there. The sender in `MAIL_FROM` must be verified in your Brevo account.
- Free instances sleep after inactivity; overdue checks pause while asleep and catch up (with emails) as soon as the service wakes.

## Project structure

```
todo-app/
├── app.js                 # Express app (no listen — used by tests)
├── server.js              # HTTP server + WebSocket + scheduler
├── config/db.js
├── models/{User,Task}.js
├── routes/{auth,tasks}.js
├── middleware/auth.js     # JWT auth (cookie or Bearer)
├── services/
│   ├── taskService.js     # overdue sweep, complete/reopen, notifications
│   ├── scheduler.js       # periodic sweep
│   ├── socketServer.js    # authenticated /ws endpoint
│   └── notifier.js        # per-user socket registry
├── utils/{jwt,mailer,logger}.js
├── views/                 # EJS
├── tests/
└── docs/ER-diagram.md
```
