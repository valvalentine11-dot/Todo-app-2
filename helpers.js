const WebSocket = require('ws');
const User = require('../models/User');
const Task = require('../models/Task');
const { signToken } = require('../utils/jwt');

const HOUR = 60 * 60 * 1000;

async function createUser(username, extra = {}) {
  const user = await User.create({
    username,
    email: `${username.toLowerCase()}@example.com`,
    password: 'password1',
    ...extra
  });
  return { user, token: signToken(user), cookie: `token=${signToken(user)}` };
}

function createTask(user, overrides = {}) {
  return Task.create({
    title: 'Test task',
    user: user._id,
    dueDate: new Date(Date.now() + HOUR),
    ...overrides
  });
}

// Opens a WebSocket and records every message it receives from the moment of
// connection. Rejects with { status } if the handshake is refused.
function openSocket(port, { headers, query = '' } = {}) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws${query}`, { headers });
    const inbox = [];
    ws.on('message', (data) => inbox.push(JSON.parse(data.toString())));
    ws.once('open', () => resolve({ ws, inbox }));
    ws.once('unexpected-response', (req, res) => {
      ws.terminate();
      reject(Object.assign(new Error('handshake refused'), { status: res.statusCode }));
    });
    ws.once('error', reject);
  });
}

async function waitFor(fn, timeoutMs = 3000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const value = fn();
    if (value) return value;
    await new Promise((r) => setTimeout(r, 25));
  }
  return null;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

module.exports = { HOUR, createUser, createTask, openSocket, waitFor, sleep };
