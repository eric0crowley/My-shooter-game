// v1.9.7 — the internet relay: one small Node process, all rooms in memory.
//
// Why a relay and not a game server: the netcode in src/main.js is already host-authoritative.
// The host sends `state` at 10 Hz, every guest sends its own `player` state, and the host
// resolves damage. A relay only has to move those frames between players, which is why this
// file has no game rules in it and can run on the smallest free tier available.
//
// Run it:
//   node server/relay.mjs                 # listens on 0.0.0.0:8787
//   PORT=9000 node server/relay.mjs
//   wss://your-host/  -> clients pick a room; GET /health for a liveness probe
//
// Deploying it for free: docs/HOSTING-FA.md.

import http from 'node:http';
import { WebSocketServer } from 'ws';
import { RoomRegistry, makeRoomCode, normalizeRoomCode } from './rooms.mjs';

const PORT = Number(process.env.PORT || 8787);
const HOST = process.env.HOST || '0.0.0.0';
const MAX_BYTES = Number(process.env.MAX_BYTES || 64 * 1024);
const IDLE_MS = Number(process.env.IDLE_MS || 90_000);
const RATE_LIMIT = Number(process.env.RATE_LIMIT || 240); // messages/second/peer, well above the 10 Hz game loop

export function createRelayServer({ port = PORT, host = HOST, idleMs = IDLE_MS, rateLimit = RATE_LIMIT, registry = new RoomRegistry() } = {}) {
  const server = http.createServer((req, res) => {
    if (req.url === '/health') {
      res.writeHead(200, { 'content-type': 'application/json', 'access-control-allow-origin': '*' });
      res.end(JSON.stringify({ ok: true, rooms: registry.rooms.size, peers: [...registry.rooms.values()].reduce((n, r) => n + r.peers.size, 0) }));
      return;
    }
    res.writeHead(404, { 'content-type': 'text/plain' });
    res.end('Rage of Fight relay. WebSocket only; /health for a probe.\n');
  });

  const wss = new WebSocketServer({ server, maxPayload: MAX_BYTES });

  /** @type {Map<import('ws').WebSocket, {peerId?: string, code?: string, tokens: number, last: number}>} */
  const sessions = new Map();

  const sendJson = (ws, payload) => {
    if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(payload));
  };
  const toRoom = (code, payload, exceptId = null, onlyId = null) => {
    for (const [ws, session] of sessions) {
      if (session.code !== code) continue;
      if (exceptId && session.peerId === exceptId) continue;
      if (onlyId && session.peerId !== onlyId) continue;
      sendJson(ws, payload);
    }
  };

  wss.on('connection', (ws) => {
    // Token bucket: a client sending 10 Hz needs ~10 tokens a second; anything past the
    // limit is dropped instead of being fanned out to the room.
    sessions.set(ws, { tokens: rateLimit, last: Date.now() });

    ws.on('message', (raw) => {
      const session = sessions.get(ws);
      if (!session) return;
      if (raw.length > MAX_BYTES) { sendJson(ws, { t: 'error', code: 'too-large' }); return; }
      const now = Date.now();
      session.tokens = Math.min(rateLimit, session.tokens + ((now - session.last) / 1000) * rateLimit);
      session.last = now;
      if (session.tokens < 1) return; // silently drop; the game loop re-sends in 100 ms
      session.tokens -= 1;

      let msg = null;
      try { msg = JSON.parse(raw.toString()); } catch { sendJson(ws, { t: 'error', code: 'bad-json' }); return; }
      if (!msg || typeof msg.t !== 'string') { sendJson(ws, { t: 'error', code: 'bad-frame' }); return; }

      if (msg.t === 'hello') {
        if (session.code) { sendJson(ws, { t: 'error', code: 'already-joined' }); return; }
        const wanted = msg.room ? normalizeRoomCode(msg.room) : makeRoomCode();
        const join = registry.join(wanted, { name: msg.name, create: !msg.room || msg.create === true });
        if (!join.ok) { sendJson(ws, { t: 'error', code: join.error }); return; }
        session.code = join.code;
        session.peerId = join.peer.id;
        sendJson(ws, {
          t: 'welcome',
          code: join.code,
          peerId: join.peer.id,
          isHost: join.isHost,
          hostId: join.hostId,
          peers: join.peers.map(p => ({ peerId: p.id, name: p.name })),
        });
        toRoom(join.code, { t: 'peer-joined', peerId: join.peer.id, name: join.peer.name }, join.peer.id);
        return;
      }

      if (!session.code || !session.peerId) { sendJson(ws, { t: 'error', code: 'not-joined' }); return; }
      registry.touch(session.code, session.peerId);

      if (msg.t === 'msg') {
        const to = typeof msg.to === 'string' ? msg.to : null;
        const frame = { t: 'msg', from: session.peerId, data: msg.data };
        for (const peerId of registry.recipients(session.code, session.peerId, to)) {
          toRoom(session.code, frame, null, peerId);
        }
        return;
      }
      if (msg.t === 'bye') { ws.close(1000, 'bye'); return; }
      sendJson(ws, { t: 'error', code: 'unknown-frame' });
    });

    ws.on('close', () => {
      const session = sessions.get(ws);
      sessions.delete(ws);
      if (!session?.code || !session?.peerId) return;
      const left = registry.leave(session.code, session.peerId);
      if (!left.ok) return;
      toRoom(left.code, { t: 'peer-left', peerId: session.peerId, hostMigrated: left.hostMigrated, hostId: left.newHostId });
      if (left.newHostId) toRoom(left.code, { t: 'host', peerId: left.newHostId });
    });

    ws.on('error', () => { try { ws.close(); } catch { /* already gone */ } });
  });

  function sweepIdle() {
    const dropped = registry.sweep({ idleMs });
    const expired = new Set(dropped.map(p => p.peerId));
    for (const [ws, session] of sessions) {
      if (!expired.has(session.peerId)) continue;
      sessions.delete(ws);
      ws.close(4000, 'idle');
    }
    const migrations = new Set();
    for (const {code, peerId, hostMigrated} of dropped) {
      toRoom(code, { t: 'peer-left', peerId, reason: 'idle' });
      if (hostMigrated) migrations.add(code);
    }
    for (const code of migrations) {
      const peerId = registry.room(code)?.hostId;
      if (peerId) toRoom(code, { t: 'host', peerId });
    }
  }
  const sweeper = setInterval(sweepIdle, Math.max(5_000, idleMs / 3));
  sweeper.unref?.();

  return {
    server,
    wss,
    registry,
    sweepIdle,
    listen: () => new Promise((resolve) => server.listen(port, host, () => resolve(server.address()))),
    close: () => new Promise((resolve) => {
      clearInterval(sweeper);
      for (const ws of sessions.keys()) { try { ws.close(); } catch { /* ignore */ } }
      wss.close(() => server.close(() => resolve()));
    }),
  };
}

// Only start listening when run directly (tests import createRelayServer).
if (import.meta.url === `file://${process.argv[1]}`) {
  const relay = createRelayServer();
  relay.listen().then((address) => {
    console.log(`Rage of Fight relay on ws://${HOST}:${address.port}  (health: http://${HOST}:${address.port}/health)`);
  });
  const shutdown = () => { relay.close().then(() => process.exit(0)); };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
