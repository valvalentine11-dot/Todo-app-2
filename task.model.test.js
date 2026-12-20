const { connectTestDB, clearDB, closeTestDB } = require('./setup');
const { createUser, createTask } = require('./helpers');
const Task = require('../models/Task');

beforeAll(async () => connectTestDB());
afterEach(async () => clearDB());
afterAll(async () => closeTestDB());

describe('Task model', () => {
  it('defaults status to pending', async () => {
    const { user } = await createUser('erin');
    const task = await createTask(user);
    expect(task.status).toBe('pending');
  });

  it('accepts overdue as a status and rejects unknown ones', async () => {
    const { user } = await createUser('frank');
    await expect(createTask(user, { status: 'overdue' })).resolves.toBeDefined();
    await expect(new Task({ title: 'x', user: user._id, dueDate: new Date(), status: 'archived' }).validate()).rejects.toThrow();
  });

  it('requires a title, a due date and a user', async () => {
    const { user } = await createUser('gina');
    await expect(new Task({ user: user._id, dueDate: new Date() }).validate()).rejects.toThrow();
    await expect(new Task({ title: 'No due date', user: user._id }).validate()).rejects.toThrow();
    await expect(new Task({ title: 'Orphan', dueDate: new Date() }).validate()).rejects.toThrow();
  });
});
