const request = require('supertest');
const { connectTestDB, clearDB, closeTestDB } = require('./setup');
const { createUser, createTask, HOUR, sleep } = require('./helpers');
const Task = require('../models/Task');
const taskService = require('../services/taskService');
const notifier = require('../services/notifier');
const mailer = require('../utils/mailer');
const scheduler = require('../services/scheduler');

let app;
let sendToUser;
let sendMail;

beforeAll(async () => {
  await connectTestDB();
  app = require('../app');
});
beforeEach(() => {
  sendToUser = jest.spyOn(notifier, 'sendToUser');
  sendMail = jest.spyOn(mailer, 'sendMail').mockResolvedValue({});
});
afterEach(async () => {
  jest.restoreAllMocks();
  await clearDB();
});
afterAll(async () => closeTestDB());

const past = () => new Date(Date.now() - HOUR);

describe('Overdue sweep', () => {
  it('moves pending tasks past their due date to overdue', async () => {
    const { user } = await createUser('olivia');
    const late = await createTask(user, { title: 'Late', dueDate: past() });
    const onTime = await createTask(user, { title: 'On time' });

    const flipped = await taskService.sweepOverdue();

    expect(flipped.map((t) => String(t._id))).toEqual([String(late._id)]);
    expect((await Task.findById(late._id)).status).toBe('overdue');
    expect((await Task.findById(late._id)).overdueAt).toBeInstanceOf(Date);
    expect((await Task.findById(onTime._id)).status).toBe('pending');
  });

  it('never marks completed or deleted tasks overdue', async () => {
    const { user } = await createUser('paul');
    const done = await createTask(user, { status: 'completed', dueDate: past() });
    const gone = await createTask(user, { status: 'deleted', dueDate: past() });

    expect(await taskService.sweepOverdue()).toHaveLength(0);
    expect((await Task.findById(done._id)).status).toBe('completed');
    expect((await Task.findById(gone._id)).status).toBe('deleted');
    expect(sendMail).not.toHaveBeenCalled();
  });

  it('notifies the owner once, by WebSocket and by email', async () => {
    const { user } = await createUser('quinn');
    const task = await createTask(user, { title: 'Pay rent', dueDate: past() });

    await taskService.sweepOverdue();

    expect(sendToUser).toHaveBeenCalledTimes(1);
    const [targetId, payload] = sendToUser.mock.calls[0];
    expect(String(targetId)).toBe(String(user._id));
    expect(payload).toMatchObject({ type: 'task.overdue', task: { id: String(task._id), status: 'overdue' } });

    expect(sendMail).toHaveBeenCalledTimes(1);
    expect(sendMail.mock.calls[0][0]).toMatchObject({ to: 'quinn@example.com', subject: 'Overdue: Pay rent' });

    // Running the sweep again must not re-notify.
    await taskService.sweepOverdue();
    expect(sendToUser).toHaveBeenCalledTimes(1);
    expect(sendMail).toHaveBeenCalledTimes(1);
  });

  it('does not double-notify when sweeps run concurrently', async () => {
    const { user } = await createUser('rita');
    await createTask(user, { dueDate: past() });

    await Promise.all([taskService.sweepOverdue(), taskService.sweepOverdue(), taskService.sweepOverdue(user._id)]);

    expect(sendToUser).toHaveBeenCalledTimes(1);
    expect(sendMail).toHaveBeenCalledTimes(1);
  });

  it('a failing email provider does not break the sweep', async () => {
    sendMail.mockRejectedValue(new Error('smtp down'));
    const { user } = await createUser('sam');
    const task = await createTask(user, { dueDate: past() });

    const flipped = await taskService.sweepOverdue();
    expect(flipped).toHaveLength(1);
    expect((await Task.findById(task._id)).status).toBe('overdue');
  });

  it('shows the correct state on page load even if the scheduler never ran', async () => {
    const { user, cookie } = await createUser('tina');
    await createTask(user, { title: 'Forgotten', dueDate: past() });

    const res = await request(app).get('/tasks?status=overdue').set('Cookie', cookie);
    expect(res.text).toContain('Forgotten');
    expect(res.text).toContain('badge overdue');
  });

  it('only sweeps the requesting user when scoped by user id', async () => {
    const a = await createUser('ursula');
    const b = await createUser('victor');
    const ta = await createTask(a.user, { dueDate: past() });
    const tb = await createTask(b.user, { dueDate: past() });

    await taskService.sweepOverdue(a.user._id);

    expect((await Task.findById(ta._id)).status).toBe('overdue');
    expect((await Task.findById(tb._id)).status).toBe('pending');
  });
});

describe('Completion notification', () => {
  it('notifies only the task owner when a task is completed', async () => {
    const a = await createUser('wendy');
    const b = await createUser('xavier');
    const task = await createTask(a.user, { title: 'Ship it' });

    await request(app).put(`/tasks/${task._id}/status`).set('Cookie', a.cookie).send({ status: 'completed' });

    expect(sendToUser).toHaveBeenCalledTimes(1);
    const [targetId, payload] = sendToUser.mock.calls[0];
    expect(String(targetId)).toBe(String(a.user._id));
    expect(String(targetId)).not.toBe(String(b.user._id));
    expect(payload).toMatchObject({ type: 'task.completed', task: { id: String(task._id), status: 'completed' } });
  });

  it('does not re-notify if the task is already completed', async () => {
    const { user, cookie } = await createUser('yara');
    const task = await createTask(user);
    const complete = () => request(app).put(`/tasks/${task._id}/status`).set('Cookie', cookie).send({ status: 'completed' });

    await complete();
    await complete();
    expect(sendToUser).toHaveBeenCalledTimes(1);
  });
});

describe('Scheduler', () => {
  it('periodically marks due tasks overdue', async () => {
    const { user } = await createUser('zane');
    const task = await createTask(user, { dueDate: new Date(Date.now() + 150) });

    scheduler.start(50);
    await sleep(600);
    scheduler.stop();

    expect((await Task.findById(task._id)).status).toBe('overdue');
    expect(sendToUser).toHaveBeenCalledTimes(1);
  });
});
