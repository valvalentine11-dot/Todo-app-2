const { connectTestDB, clearDB, closeTestDB } = require('./setup');
const User = require('../models/User');

beforeAll(async () => {
  await connectTestDB();
  await User.init(); // build unique indexes before testing them
});
afterEach(async () => clearDB());
afterAll(async () => closeTestDB());

const make = (username, extra = {}) =>
  User.create({ username, email: `${username}@example.com`, password: 'secret123', ...extra });

describe('User model', () => {
  it('hashes the password before saving', async () => {
    const user = await make('alice');
    expect(user.password).not.toBe('secret123');
  });

  it('validates the correct password and rejects a wrong one', async () => {
    const user = await make('bob');
    expect(await user.comparePassword('secret123')).toBe(true);
    expect(await user.comparePassword('wrongpass')).toBe(false);
  });

  it('enforces unique usernames and unique emails', async () => {
    await make('dave');
    await expect(make('dave', { email: 'other@example.com' })).rejects.toThrow();
    await expect(make('dave2', { email: 'dave@example.com' })).rejects.toThrow();
  });

  it('requires a valid email', async () => {
    await expect(make('erin', { email: 'not-an-email' })).rejects.toThrow();
    await expect(User.create({ username: 'frank', password: 'secret123' })).rejects.toThrow();
  });
});
