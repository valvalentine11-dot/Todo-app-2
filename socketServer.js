const { WebSocketServer } = require('ws');
const { verifyToken, tokenFromRequest } = require('../utils/jwt');
const notifier = require('./notifier');
const logger = require('../utils/logger');

const WS_PATH = '/ws';
const MAX_TIMEOUT = 2 ** 31 - 1;

function reject(socket, status, text) {
  socket.write(`HTTP/1.1 ${status} ${text}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
  socket.destroy();
}

// Attaches an authenticated WebSocket endpoint at /ws to an http.Server.
// The handshake must carry the same JWT used by the HTTP API: the auth cookie
// (sent automatically by browsers), an Authorization: Bearer header, or ?token=.
function attachWebSocket(server) {
  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname !== WS_PATH) return socket.destroy();

    // Block cross-site WebSocket hijacking: a browser Origin must match our host.
    const origin = req.headers.origin;
    if (origin) {
      let originHost;
      try {
        originHost = new URL(origin).host;
      } catch (e) {
        originHost = null;
      }
      if (originHost !== req.headers.host) {
        logger.warn(`WebSocket rejected: origin ${origin} does not match host`);
        return reject(socket, 403, 'Forbidden');
      }
    }

    let user;
    try {
      const token = tokenFromRequest(req, url.searchParams);
      if (!token) throw new Error('missing token');
      user = verifyToken(token);
    } catch (err) {
      logger.warn(`WebSocket rejected: ${err.message}`);
      return reject(socket, 401, 'Unauthorized');
    }

    wss.handleUpgrade(req, socket, head, (ws) => {
      ws.user = user;
      wss.emit('connection', ws, req);
    });
  });

  wss.on('connection', (ws) => {
    const { id, username, exp } = ws.user;
    notifier.add(id, ws);
    logger.info(`WebSocket connected: ${username}`);

    ws.isAlive = true;
    ws.on('pong', () => {
      ws.isAlive = true;
    });

    // A socket must not outlive the JWT that authenticated it.
    const ms = Math.min(Math.max(exp * 1000 - Date.now(), 0), MAX_TIMEOUT);
    const expiryTimer = setTimeout(() => ws.close(4401, 'Token expired'), ms);

    ws.on('close', () => {
      clearTimeout(expiryTimer);
      notifier.remove(id, ws);
      logger.info(`WebSocket disconnected: ${username}`);
    });
    ws.on('error', (err) => logger.error(`WebSocket error (${username}): ${err.message}`));

    ws.send(JSON.stringify({ type: 'connected' }));
  });

  // Drop dead connections so they stop counting as "connected".
  const heartbeat = setInterval(() => {
    wss.clients.forEach((ws) => {
      if (!ws.isAlive) return ws.terminate();
      ws.isAlive = false;
      ws.ping();
    });
  }, 30000);
  heartbeat.unref();
  wss.on('close', () => clearInterval(heartbeat));

  return wss;
}

module.exports = { attachWebSocket, WS_PATH };
