const request = require('supertest');
const { connectTestDB, clearDB, closeTestDB } = require('./setup');
const { createUser, createTask, HOUR } = require('./helpers');
const Task = require('../models/Task');

let app;

beforeAll(async () => {
  await connectTestDB();
  app = require('../app');
});
afterEach(async () => clearDB());
afterAll(async () => closeTestDB());

const future = (ms = HOUR) => new Date(Date.now() + ms).toISOString();
const idOf = (html, re) => html.match(re)[1];

describe('Task routes', () => {
  it('creates a task with a due date for the logged-in user', async () => {
    const { cookie } = await createUser('taskuser1');
    const res = await request(app)
      .post('/tasks')
      .set('Cookie', cookie)
      .type('form')
      .send({ title: 'Buy milk', description: 'From the store', dueDate: future() });
    expect(res.status).toBe(302);

    const list = await request(app).get('/tasks').set('Cookie', cookie);
    expect(list.text).toContain('Buy milk');
    expect(list.text).toContain('datetime=');
  });

  it('requires a valid future due date', async () => {
    const { cookie } = await createUser('taskuser2');
    const post = (body) => request(app).post('/tasks').set('Cookie', cookie).type('form').send(body);

    expect((await post({ title: 'No date' })).status).toBe(400);
    expect((await post({ title: 'Bad date', dueDate: 'tomorrow-ish' })).status).toBe(400);
    expect((await post({ title: 'Past date', dueDate: future(-HOUR) })).status).toBe(400);
    expect((await post({ title: '', dueDate: future() })).status).toBe(400);
  });

  it('completes a task and filters by status', async () => {
    const { user, cookie } = await createUser('taskuser3');
    const task = await createTask(user, { title: 'Finish thesis' });

    const res = await request(app)
      .put(`/tasks/${task._id}/status`)
      .set('Cookie', cookie)
      .type('form')
      .send({ status: 'completed' });
    expect(res.status).toBe(302);
    expect((await Task.findById(task._id)).completedAt).toBeInstanceOf(Date);

    const pending = await request(app).get('/tasks?status=pending').set('Cookie', cookie);
    expect(pending.text).not.toContain('Finish thesis');
    const completed = await request(app).get('/tasks?status=completed').set('Cookie', cookie);
    expect(completed.text).toContain('Finish thesis');
  });

  it('lets an overdue task be completed, and reopening a past-due task returns it to overdue', async () => {
    const { user, cookie } = await createUser('taskuser4');
    const task = await createTask(user, { status: 'overdue', dueDate: new Date(Date.now() - HOUR) });

    const put = (status) =>
      request(app).put(`/tasks/${task._id}/status`).set('Cookie', cookie).set('Accept', 'application/json').send({ status });

    expect((await put('completed')).body.task.status).toBe('completed');
    expect((await put('pending')).body.task.status).toBe('overdue');
  });

  it('soft deletes a task', async () => {
    const { user, cookie } = await createUser('taskuser5');
    const task = await createTask(user, { title: 'Temporary task' });

    const del = await request(app).delete(`/tasks/${task._id}`).set('Cookie', cookie);
    expect(del.status).toBe(302);
    expect((await Task.findById(task._id)).status).toBe('deleted');

    const list = await request(app).get('/tasks').set('Cookie', cookie);
    expect(list.text).not.toContain('Temporary task');
  });

  it('isolates tasks between users, including by direct id', async () => {
    const a = await createUser('isoUserA');
    const b = await createUser('isoUserB');
    const task = await createTask(a.user, { title: 'Only A can see this' });

    const listB = await request(app).get('/tasks').set('Cookie', b.cookie);
    expect(listB.text).not.toContain('Only A can see this');

    const put = await request(app).put(`/tasks/${task._id}/status`).set('Cookie', b.cookie).send({ status: 'completed' });
    expect(put.status).toBe(404);
    const del = await request(app).delete(`/tasks/${task._id}`).set('Cookie', b.cookie);
    expect(del.status).toBe(404);
    expect((await Task.findById(task._id)).status).toBe('pending');
  });

  it('returns 404 (not 500) for a malformed task id', async () => {
    const { cookie } = await createUser('taskuser6');
    const res = await request(app).delete('/tasks/not-an-id').set('Cookie', cookie);
    expect(res.status).toBe(404);
  });
});
