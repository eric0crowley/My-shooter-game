import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import {
  SessionTransport,
  normalizeRelayUrl,
  normalizeRoomCode,
  loadSavedRelayUrl,
  saveRelayUrl,
  runRelayLobbyAction,
} from '../src/net/SessionTransport.js';
import { EN } from '../src/core/I18n.js';

const root = fileURLToPath(new URL('..', import.meta.url));

class FakeSocket {
  constructor(url) {
    this.url = url;
    this.readyState = 1;
    this.sent = [];
    this.listeners = new Map();
    queueMicrotask(() => this.emit('open', {}));
  }
  addEventListener(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push(fn);
  }
  emit(type, payload) {
    for (const fn of this.listeners.get(type) || []) fn(payload);
  }
  send(raw) {
    const frame = JSON.parse(raw);
    this.sent.push(frame);
    if (frame.t === 'hello') {
      queueMicrotask(() => {
        this.emit('message', {
          data: JSON.stringify({
            t: 'welcome',
            code: frame.create ? 'AB12' : frame.room,
            peerId: frame.create ? 'peer-host' : 'peer-client',
            isHost: !!frame.create,
            peers: [],
          }),
        });
      });
    }
  }
  close() {
    this.readyState = 3;
    this.emit('close', {});
  }
}

test('3.3 SessionTransport validates relay URLs, room codes, and persists preferences', () => {
  assert.equal(normalizeRelayUrl('wss://rof-relay.example.com/'), 'wss://rof-relay.example.com');
  assert.equal(normalizeRelayUrl('ws://192.168.1.5:8787'), 'ws://192.168.1.5:8787');
  assert.equal(normalizeRelayUrl('https://not-websocket.example.com'), '');
  assert.equal(normalizeRoomCode(' ab-12! '), 'AB12');

  const store = new Map();
  const storage = {
    getItem: k => store.get(k) ?? null,
    setItem: (k, v) => store.set(k, v),
    removeItem: k => store.delete(k),
  };
  saveRelayUrl(storage, 'wss://relay.rof.test/');
  assert.equal(loadSavedRelayUrl(storage), 'wss://relay.rof.test');
});

test('3.3 SessionTransport forwards pre-registered listeners across LAN <-> Relay switches', async () => {
  const transport = new SessionTransport({ WebSocketImpl: FakeSocket });
  const received = [];
  await transport.listen('message', (ev) => received.push(ev));

  transport.setMode('relay', 'wss://relay.rof.test');
  assert.equal(transport.isRelay, true);
  assert.equal(transport.available, true);

  const hostInfo = await transport.startHost();
  assert.equal(hostInfo.roomCode, 'AB12');
  assert.equal(transport.role, 'host');

  transport.relay.handleFrame({ t: 'msg', from: 'peer-2', data: { type: 'join', name: 'سارا' } });
  assert.equal(received.length, 1);
  assert.equal(received[0].peerId, 'peer-2');
  assert.equal(received[0].message.type, 'join');

  await transport.close();
});

test('3.3 runRelayLobbyAction hosts and joins rooms cleanly through menu inputs', async () => {
  const elements = {
    'relay-url-input': { value: 'wss://relay.rof.test', focus() {} },
    'relay-room-input': { value: 'ab12', focus() {} },
    'relay-menu-status': { textContent: '', classList: { toggle() {} } },
  };
  const fakeDoc = { getElementById: (id) => elements[id] || null };
  const store = new Map();
  const storage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: k => store.delete(k) };
  const transport = new SessionTransport({ WebSocketImpl: FakeSocket });
  const roles = [];
  const statuses = [];
  const addressEl = { textContent: '' };

  const hostRes = await runRelayLobbyAction({
    isHost: true,
    document: fakeDoc,
    storage,
    lanTransport: transport,
    openLanLobby: (r) => roles.push(r),
    lanListenersReady: Promise.resolve(),
    setLanStatus: (m) => statuses.push(m),
    addressEl,
  });
  assert.equal(hostRes.roomCode, 'AB12');
  assert.match(addressEl.textContent, /AB12/);

  const joinRes = await runRelayLobbyAction({
    isHost: false,
    document: fakeDoc,
    storage,
    lanTransport: transport,
    openLanLobby: (r) => roles.push(r),
    lanListenersReady: Promise.resolve(),
    setLanStatus: (m) => statuses.push(m),
    addressEl,
    getLocalId: () => 'guest-1',
    getPlayerName: () => 'مهمان',
  });
  assert.equal(joinRes.roomCode, 'AB12');
  assert.deepEqual(roles, ['host', 'client']);

  await transport.close();
});

test('3.3 index.html and I18n expose online relay room controls cleanly', () => {
  const html = readFileSync(root + 'index.html', 'utf8');
  for (const id of ['relay-url-input', 'relay-room-input', 'relay-host-btn', 'relay-join-btn', 'relay-menu-status']) {
    assert.ok(html.includes(`id="${id}"`), `index.html missing #${id}`);
  }
  const selectors = new Set(EN.map(entry => entry[0]));
  assert.ok(selectors.has('#relay-host-btn'));
  assert.ok(selectors.has('#relay-join-btn'));
});
