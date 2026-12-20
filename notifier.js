// Registry of live WebSocket connections, keyed by user id.
// Messages are only ever delivered to sockets owned by the target user, and are
// never queued: a user who is offline simply reads the correct state from the DB
// the next time they load the page.

const OPEN = 1;
const connections = new Map(); // userId -> Set<WebSocket>

function add(userId, ws) {
  const key = String(userId);
  if (!connections.has(key)) connections.set(key, new Set());
  connections.get(key).add(ws);
}

function remove(userId, ws) {
  const key = String(userId);
  const set = connections.get(key);
  if (!set) return;
  set.delete(ws);
  if (set.size === 0) connections.delete(key);
}

// Returns how many live connections the message was delivered to.
function sendToUser(userId, payload) {
  const set = connections.get(String(userId));
  if (!set) return 0;
  const data = JSON.stringify(payload);
  let delivered = 0;
  for (const ws of set) {
    if (ws.readyState === OPEN) {
      ws.send(data);
      delivered += 1;
    }
  }
  return delivered;
}

function connectionCount(userId) {
  const set = connections.get(String(userId));
  return set ? set.size : 0;
}

module.exports = { add, remove, sendToUser, connectionCount };
