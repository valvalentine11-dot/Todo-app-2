const request = require('supertest');
const { connectTestDB, clearDB, closeTestDB } = require('./setup');

let app;

beforeAll(async () => {
  await connectTestDB();
  app = require('../app');
});
afterEach(async () => clearDB());
afterAll(async () => closeTestDB());

const register = (agent, over = {}) =>
  agent.post('/register').type('form').send({ username: 'newuser', email: 'new@example.com', password: 'password1', ...over });

describe('Auth routes (JWT)', () => {
  it('registers a user, sets an httpOnly JWT cookie and redirects to /tasks', async () => {
    const res = await register(request(app));
    expect(res.status).toBe(302);
    expect(res.headers.location).toBe('/tasks');
    const cookie = res.headers['set-cookie'].find((c) => c.startsWith('token='));
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie.split(';')[0].split('.').length).toBe(3); // header.payload.signature
  });

  it('rejects bad input: short password, bad email, duplicates', async () => {
    expect((await register(request(app), { password: '123' })).status).toBe(400);
    expect((await register(request(app), { email: 'nope' })).status).toBe(400);

    await register(request(app));
    expect((await register(request(app), { email: 'other@example.com' })).status).toBe(409);
    expect((await register(request(app), { username: 'other' })).status).toBe(409);
  });

  it('logs in with correct credentials and rejects wrong ones', async () => {
    await register(request(app));
    const ok = await request(app).post('/login').type('form').send({ username: 'newuser', password: 'password1' });
    expect(ok.status).toBe(302);
    expect(ok.headers['set-cookie'].some((c) => c.startsWith('token='))).toBe(true);

    const bad = await request(app).post('/login').type('form').send({ username: 'newuser', password: 'wrongpassword' });
    expect(bad.status).toBe(401);
  });

  it('does not allow NoSQL operator injection in login', async () => {
    await register(request(app));
    const res = await request(app).post('/login').send({ username: { $ne: null }, password: { $ne: null } });
    expect(res.status).toBe(400);
  });

  it('blocks unauthenticated access: redirect for pages, 401 for JSON', async () => {
    const page = await request(app).get('/tasks');
    expect(page.status).toBe(302);
    expect(page.headers.location).toBe('/login');

    const api = await request(app).get('/tasks').set('Accept', 'application/json');
    expect(api.status).toBe(401);
  });

  it('rejects a tampered or garbage token', async () => {
    const res = await request(app).get('/tasks').set('Cookie', 'token=garbage.token.value');
    expect(res.status).toBe(302);
    expect(res.headers.location).toBe('/login');
  });

  it('accepts the JWT as a Bearer token too', async () => {
    const reg = await register(request(app));
    const token = reg.headers['set-cookie'].find((c) => c.startsWith('token=')).split(';')[0].slice(6);
    const res = await request(app).get('/tasks').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
  });

  it('logout clears the cookie', async () => {
    const res = await request(app).post('/logout');
    expect(res.status).toBe(302);
    expect(res.headers['set-cookie'].join(';')).toMatch(/token=;/);
  });
});
