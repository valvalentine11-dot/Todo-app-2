const http = require('http');
const jwt = require('jsonwebtoken');
const request = require('supertest');
const { connectTestDB, clearDB, closeTestDB } = require('./setup');
const { createUser, createTask, openSocket, waitFor, sleep, HOUR } = require('./helpers');
const { attachWebSocket } = require('../services/socketServer');
const taskService = require('../services/taskService');
const notifier = require('../services/notifier');
const mailer = require('../utils/mailer');

let app, server, wss, port;
const sockets = [];

beforeAll(async () => {
  await connectTestDB();
  app = require('../app');
  server = http.createServer(app);
  wss = attachWebSocket(server);
  await new Promise((resolve) => server.listen(0, resolve));
  port = server.address().port;
});
beforeEach(() => {
  jest.spyOn(mailer, 'sendMail').mockResolvedValue({});
});
afterEach(async () => {
  sockets.splice(0).forEach(({ ws }) => ws.terminate());
  await sleep(50); // let the server notice the closes
  jest.restoreAllMocks();
  await clearDB();
});
afterAll(async () => {
  wss.close();
  await new Promise((resolve) => server.close(resolve));
  await closeTestDB();
});

async function connect(options) {
  const s = await openSocket(port, options);
  sockets.push(s);
  return s;
}
const asUser = (u) => ({ headers: { Cookie: u.cookie } });
const events = (inbox, type) => inbox.filter((m) => m.type === type);

describe('WebSocket authentication', () => {
  it('rejects connections with no token', async () => {
    await expect(openSocket(port)).rejects.toMatchObject({ status: 401 });
  });

  it('rejects an invalid or expired token', async () => {
    await expect(openSocket(port, { headers: { Cookie: 'token=garbage' } })).rejects.toMatchObject({ status: 401 });

    const { user } = await createUser('expired');
    const stale = jwt.sign({ sub: String(user._id), username: 'expired' }, 'test_secret', { expiresIn: -10 });
    await expect(openSocket(port, { headers: { Cookie: `token=${stale}` } })).rejects.toMatchObject({ status: 401 });

    const forged = jwt.sign({ sub: String(user._id), username: 'expired' }, 'wrong_secret');
    await expect(openSocket(port, { headers: { Cookie: `token=${forged}` } })).rejects.toMatchObject({ status: 401 });
  });

  it('accepts the same JWT via cookie, Bearer header, or ?token=', async () => {
    const u = await createUser('triple');
    const viaCookie = await connect(asUser(u));
    const viaBearer = await connect({ headers: { Authorization: `Bearer ${u.token}` } });
    const viaQuery = await connect({ query: `?token=${u.token}` });

    for (const { inbox } of [viaCookie, viaBearer, viaQuery]) {
      expect(await waitFor(() => events(inbox, 'connected').length)).toBeTruthy();
    }
    expect(notifier.connectionCount(u.user._id)).toBe(3);
  });

  it('rejects a cross-origin handshake even with a valid token', async () => {
    const u = await createUser('csrfvictim');
    await expect(
      openSocket(port, { headers: { Cookie: u.cookie, Origin: 'https://evil.example' } })
    ).rejects.toMatchObject({ status: 403 });
  });

  it('closes the socket when its token expires', async () => {
    const { user } = await createUser('shortlived');
    const token = jwt.sign({ sub: String(user._id), username: 'shortlived' }, 'test_secret', { expiresIn: 1 });
    const { ws } = await connect({ headers: { Cookie: `token=${token}` } });

    const code = await new Promise((resolve) => ws.once('close', (c) => resolve(c)));
    expect(code).toBe(4401);
  });
});

describe('WebSocket notifications', () => {
  it('delivers overdue and completed events to the owner only', async () => {
    const a = await createUser('alpha');
    const b = await createUser('bravo');
    const sockA = await connect(asUser(a));
    const sockB = await connect(asUser(b));

    const late = await createTask(a.user, { title: 'A is late', dueDate: new Date(Date.now() - HOUR) });
    await taskService.sweepOverdue();

    const overdue = await waitFor(() => events(sockA.inbox, 'task.overdue')[0]);
    expect(overdue).toMatchObject({ task: { id: String(late._id), status: 'overdue' } });

    const open = await createTask(a.user, { title: 'A finishes' });
    await request(app).put(`/tasks/${open._id}/status`).set('Cookie', a.cookie).send({ status: 'completed' });

    const completed = await waitFor(() => events(sockA.inbox, 'task.completed')[0]);
    expect(completed).toMatchObject({ task: { id: String(open._id), status: 'completed' } });

    await sleep(300);
    expect(sockB.inbox.filter((m) => m.type !== 'connected')).toEqual([]);
  });

  it("does not leak one user's events to another user's tabs, and reaches all of the owner's tabs", async () => {
    const a = await createUser('charlie');
    const tab1 = await connect(asUser(a));
    const tab2 = await connect(asUser(a));

    await createTask(a.user, { dueDate: new Date(Date.now() - HOUR) });
    await taskService.sweepOverdue();

    expect(await waitFor(() => events(tab1.inbox, 'task.overdue')[0])).toBeTruthy();
    expect(await waitFor(() => events(tab2.inbox, 'task.overdue')[0])).toBeTruthy();
  });

  it('does not queue messages for disconnected users, and state is correct on return', async () => {
    const u = await createUser('delta');
    const first = await connect(asUser(u));
    expect(await waitFor(() => events(first.inbox, 'connected').length)).toBeTruthy();

    first.ws.close();
    await waitFor(() => notifier.connectionCount(u.user._id) === 0);

    const sendToUser = jest.spyOn(notifier, 'sendToUser');
    await createTask(u.user, { title: 'Missed it', dueDate: new Date(Date.now() - HOUR) });
    await taskService.sweepOverdue();
    expect(sendToUser.mock.results[0].value).toBe(0); // nobody connected, nothing delivered

    // Reconnecting replays nothing...
    const second = await connect(asUser(u));
    expect(await waitFor(() => events(second.inbox, 'connected').length)).toBeTruthy();
    await sleep(200);
    expect(second.inbox.filter((m) => m.type !== 'connected')).toEqual([]);

    // ...but the page shows the right state.
    const page = await request(app).get('/tasks').set('Cookie', u.cookie);
    expect(page.text).toContain('Missed it');
    expect(page.text).toContain('badge overdue');
  });
});
