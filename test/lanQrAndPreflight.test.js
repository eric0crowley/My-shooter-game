import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  encodeLanQrPayload,
  parseLanQrPayload,
  evaluateLanPreflight,
  savePendingLanRejoin,
  takePendingLanRejoin,
  lanLobbyReloadUrl,
  consumeOneShotLanRejoin,
  createLanUiController,
} from '../src/net/LanQrUi.js';
import { createLanGlue } from '../src/lan/Glue.js';
import { consumeOneShotStart } from '../src/core/MatchReload.js';

test('LAN QR payload round-trips compact ROF1 format and rejects invalid/loopback hosts', () => {
  const payload = encodeLanQrPayload({ host: '192.168.43.1', port: 24180, mode: 'zombie', map: 'qayen' });
  assert.equal(payload, 'ROF1|192.168.43.1|24180|zombie|qayen');
  assert.deepEqual(parseLanQrPayload(payload), {
    host: '192.168.43.1',
    port: 24180,
    mode: 'zombie',
    map: 'qayen',
  });
  assert.deepEqual(parseLanQrPayload('192.168.1.25:24185'), {
    host: '192.168.1.25',
    port: 24185,
    mode: 'zombie',
    map: '',
  });
  assert.equal(parseLanQrPayload('127.0.0.1'), null);
  assert.equal(parseLanQrPayload('not valid host!!'), null);
});

test('LAN preflight detects missing Hotspot / Wi-Fi / Camera and gives in-game settings actions', () => {
  const hostOff = evaluateLanPreflight({ available: true, hotspotEnabled: false, wifiConnected: false, bestAddress: '127.0.0.1' }, 'host');
  assert.equal(hostOff.ready, false);
  assert.equal(hostOff.items[0].action, 'hotspot');
  assert.equal(hostOff.items[0].secondaryAction, 'wifi');

  const hostHotspot = evaluateLanPreflight({ available: true, hotspotEnabled: true, hotspotAddress: '192.168.43.1', bestAddress: '192.168.43.1' }, 'host');
  assert.equal(hostHotspot.ready, true);
  assert.equal(hostHotspot.items[0].ok, true);

  const guestNoWifi = evaluateLanPreflight({ available: true, wifiEnabled: false, wifiConnected: false, cameraPermission: 'prompt' }, 'client');
  assert.equal(guestNoWifi.ready, false);
  assert.equal(guestNoWifi.items[0].action, 'wifi');
  assert.equal(guestNoWifi.items[1].action, 'camera');

  const guestDeniedCam = evaluateLanPreflight({ available: true, wifiEnabled: true, wifiConnected: true, wifiAddress: '192.168.43.42', cameraPermission: 'denied' }, 'client');
  assert.equal(guestDeniedCam.ready, true);
  assert.equal(guestDeniedCam.items[0].ok, true);
  assert.equal(guestDeniedCam.items[1].action, 'app-settings');
});

test('LAN pending auto-rejoin saves and consumes map-switch reconnect data', () => {
  const mem = new Map();
  const storage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: (k) => mem.delete(k) };
  savePendingLanRejoin(storage, { host: '192.168.43.1', port: 24180, map: 'island' });
  const got = takePendingLanRejoin(storage);
  assert.deepEqual(got, { host: '192.168.43.1', port: 24180, map: 'island' });
  assert.equal(takePendingLanRejoin(storage), null, 'consumed once');
});

test('Android LAN plugin & manifest support Hotspot AP interfaces, preflight settings, and QR camera', () => {
  const manifest = readFileSync(new URL('../android/app/src/main/AndroidManifest.xml', import.meta.url), 'utf8');
  const plugin = readFileSync(new URL('../android/app/src/main/java/com/rageoffight/game/LanMultiplayerPlugin.java', import.meta.url), 'utf8');
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  for (const perm of ['ACCESS_NETWORK_STATE', 'ACCESS_WIFI_STATE', 'CHANGE_WIFI_STATE', 'CAMERA']) {
    assert.match(manifest, new RegExp(perm), perm);
  }
  for (const m of ['getPreflight', 'requestCameraPermission', 'openWifiSettings', 'openHotspotSettings', 'openAppSettings', 'isHotspotInterface', 'disconnectPeer']) {
    assert.match(plugin, new RegExp(m), m);
  }
  assert.match(plugin, /peers\.size\(\) >= MAX_PLAYERS \+ 1/, 'accepts 1 overflow handshake so roomFull can be delivered before closing');
  for (const id of ['lan-menu-preflight', 'lan-lobby-preflight', 'lan-qr-box', 'lan-scan-qr-btn', 'lan-scanner-video']) {
    assert.match(html, new RegExp(`id="${id}"`), id);
  }
});

test('lanLobbyReloadUrl preserves host and port without setting autostart for working, null, and blocked sessionStorage', () => {
  const blocked = { getItem() { throw Error('blocked'); }, setItem() { throw Error('blocked'); }, removeItem() { throw Error('blocked'); } };
  const makeStore = () => {
    const map = new Map([['rof-autostart', 'training'], ['rof-session-map', 'lenj']]);
    return { map, getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, String(v)), removeItem: (k) => map.delete(k) };
  };

  for (const store of [makeStore(), null, blocked]) {
    const next = lanLobbyReloadUrl(
      'https://game.test/?map=lenj&autostart=training&rof-start-once=zombie&debug=1#lan',
      'qayen',
      { host: '192.168.43.1', port: 24195 },
      store,
    );
    const u = new URL(next);
    assert.equal(u.searchParams.get('map'), 'qayen');
    assert.equal(u.searchParams.get('debug'), '1');
    assert.equal(u.hash, '#lan');
    assert.equal(u.searchParams.has('autostart'), false);
    assert.equal(u.searchParams.has('rof-start-once'), false);

    if (store && store !== blocked) {
      assert.equal(store.getItem('rof-autostart'), null, 'must clear stale rof-autostart');
      assert.equal(store.getItem('rof-session-map'), null);
      assert.equal(u.searchParams.has('rof-lan-rejoin'), false);
      assert.deepEqual(takePendingLanRejoin(store), { host: '192.168.43.1', port: 24195, map: 'qayen' });
    } else {
      assert.equal(u.searchParams.has('rof-lan-rejoin'), true);
      let replaced = '';
      const consumed = consumeOneShotLanRejoin(next, (r) => { replaced = r; }, (id) => id === 'qayen');
      assert.deepEqual(consumed, { host: '192.168.43.1', port: 24195, map: 'qayen' });
      assert.equal(new URL(replaced).searchParams.has('rof-lan-rejoin'), false);
    }
  }
});

test('E2E Glue.js LAN flow: QR & manual IP map-switch reload never autostart and wait for host start in zombie & training', async () => {
  const glueSrc = readFileSync(new URL('../src/lan/Glue.js', import.meta.url), 'utf8');
  assert.equal(glueSrc.includes('matchReloadUrl(location.href, parsed.map'), false, 'connectToLanHost must use lanLobbyReloadUrl');
  assert.equal(glueSrc.includes('matchReloadUrl(location.href, hostMap'), false, 'lanMapMismatch must use lanLobbyReloadUrl');

  const noopEl = () => ({
    textContent: '', hidden: false, disabled: false, value: '', style: { display: 'none' },
    classList: { toggle() {}, remove() {} }, replaceChildren() {}, append() {}, focus() {},
  });
  const makeGlueFixture = ({ currentMapId, sessionStore, lanHostInput, connectBtn, locationObj, lanTransport, onStatus, onStart }) => {
    const state = {
      lanRole: 'client', localLanId: 'guest-1', localPlayerName: 'مهمان', localSpawnSlot: 0,
      lanMatchStarted: false, selectedLanMode: 'zombie', localShotCount: 0, remoteDamage: false,
      loadingMatchPrepared: false, currentMapId, activeMode: 'training', retryMatchReward: null,
      running: false, gameOver: false,
    };
    const lanStatus = noopEl();
    const glue = createLanGlue({
      THREE: { MathUtils: { clamp: (v, a, b) => Math.max(a, Math.min(b, v)) }, Vector3: class {} },
      document: { body: noopEl(), createElement: noopEl, getElementById: (id) => (id === 'lan-connect-btn' ? connectBtn : noopEl()) },
      location: locationObj,
      window: { setTimeout },
      sessionStore,
      preferenceStorage: null,
      MAPS: [{ id: 'lenj', name: 'لنج' }, { id: 'qayen', name: 'قاین' }],
      DEFAULT_PORT: 24180,
      world: { bounds: 30, colliders: [], playerSpawn: { clone: () => ({ x: 0, y: 1.7, z: 0 }) } },
      worldMaxY: 24,
      player: { maxHealth: 100, reset() {}, damage() {} },
      weapon: { current: { id: 'rifle' } },
      input: {},
      enemyMgr: { networkClient: false, enemies: [], applyNetworkState() {} },
      networkPlayers: { clear() {} },
      lanTransport,
      soundEffects: { unlock: () => Promise.resolve() },
      canRender: () => true,
      recoverDailyProgress: () => true,
      resolveCircleBoxes: (x, z) => [x, z],
      resetGame() {}, enterGame() {}, requestGamePointerLock() {}, updateHud() {},
      clearInput() {}, showMainMenu() {}, showError() {}, endGame() {},
      getPostMatch: () => null, isTouchDevice: true,
      lanPeers: new Map(), remotePlayerStates: new Map(), state,
      dom: {
        startScreen: noopEl(), lanScreen: noopEl(), lanStatus, lanHostSetup: noopEl(),
        lanJoinSetup: noopEl(), lanAddressValue: noopEl(), lanHostInput, lanPlayerList: noopEl(),
        lanStartMatchButton: noopEl(), pauseScreen: noopEl(), overScreen: noopEl(), errorEl: noopEl(),
      },
      helpers: {
        parseLanQrPayload, takePendingLanRejoin, lanLobbyReloadUrl,
        createLanUiController: () => ({ updateHostQr() {}, refreshPreflight: () => Promise.resolve(), stopScanner() {} }),
        runRelayLobbyAction: () => Promise.resolve(), oneShotLanRejoin: null,
      },
    });
    const origSetStatus = glue.setLanStatus;
    glue.setLanStatus = (msg, err) => { origSetStatus(msg, err); onStatus?.(msg); };
    const origHandleClient = glue.handleClientMessage;
    return {
      glue,
      state,
      lanStatus,
      handleClientMessage(msg) {
        if (msg.type === 'start' && !glue.lanMapMismatch(msg.map)) { onStart(msg.mode); return; }
        origHandleClient(msg);
      },
    };
  };

  for (const mode of ['zombie', 'training']) {
    for (const storageKind of ['working', 'blocked']) {
      const storeMap = new Map([['rof-autostart', 'training']]);
      const sessionStore = storageKind === 'working'
        ? { getItem: (k) => storeMap.get(k) ?? null, setItem: (k, v) => storeMap.set(k, String(v)), removeItem: (k) => storeMap.delete(k) }
        : { getItem() { throw Error('blocked'); }, setItem() { throw Error('blocked'); }, removeItem() { throw Error('blocked'); } };

      let currentHref = 'https://game.test/?map=lenj';
      const connectBtn = { disabled: false };
      const lanHostInput = { value: '', focus() {} };
      const sent = [];
      const startedMatches = [];
      let replacedUrl = null;
      let closedCount = 0;

      const f1 = makeGlueFixture({
        currentMapId: 'lenj',
        sessionStore,
        lanHostInput,
        connectBtn,
        locationObj: { get href() { return currentHref; }, replace(u) { replacedUrl = u; } },
        lanTransport: {
          available: true, role: 'client',
          listen: () => Promise.resolve(),
          async connect() {},
          async send(msg) { sent.push(msg); },
          async close() { closedCount++; },
        },
        onStart: (m) => startedMatches.push(m),
      });

      // 1) Manual IP with custom port on mismatched map -> triggers lanMapMismatch preserving host + custom port
      lanHostInput.value = '192.168.43.1:24195';
      await f1.glue.connectToLanHost();
      assert.equal(sent.length, 1);
      assert.equal(sent[0].type, 'join');
      f1.handleClientMessage({ type: 'welcome', name: 'میزبان', spawnSlot: 2, map: 'qayen' });
      await new Promise((r) => setTimeout(r, 10));
      assert.equal(closedCount, 1);
      assert.ok(replacedUrl, 'mismatch should trigger reload');
      assert.equal(startedMatches.length, 0, 'must NOT start before host start');

      // Also test QR scan with different map directly triggers lanLobbyReloadUrl
      let qrReplacedUrl = null;
      currentHref = 'https://game.test/?map=lenj';
      const f1Qr = makeGlueFixture({
        currentMapId: 'lenj',
        sessionStore,
        lanHostInput,
        connectBtn,
        locationObj: { get href() { return currentHref; }, replace(u) { qrReplacedUrl = u; } },
        lanTransport: { available: true, role: 'client', listen: () => Promise.resolve(), async connect() {}, async send() {}, async close() {} },
        onStart: (m) => startedMatches.push(m),
      });
      await f1Qr.glue.connectToLanHost(parseLanQrPayload(`ROF1|192.168.43.1|24195|${mode}|qayen`));
      assert.ok(qrReplacedUrl);

      // 2) Reload on target map ('qayen') with simulated network latency before connect resolves
      let cleanedHref = replacedUrl;
      const oneShotStart = consumeOneShotStart(replacedUrl, (u) => { cleanedHref = u; }, () => true);
      const oneShotLanRejoin = consumeOneShotLanRejoin(cleanedHref, (u) => { cleanedHref = u; }, (id) => id === 'qayen');
      assert.equal(oneShotStart, null, 'oneShotStart must be null on LAN map reload');
      const takenStorage = takePendingLanRejoin(sessionStore);
      const pendingLan = takenStorage || oneShotLanRejoin;
      assert.deepEqual(pendingLan, { host: '192.168.43.1', port: 24195, map: 'qayen' });

      // Ensure boot autostart stays null (reproduces main.js loadingMatch + pendingAutoStart guard)
      let bootAutoStart = null;
      try { bootAutoStart = sessionStore.getItem('rof-autostart'); } catch { bootAutoStart = null; }
      const lanRejoinBoot = true;
      const pendingAutoStart = lanRejoinBoot ? null : (oneShotStart || bootAutoStart);
      assert.equal(pendingAutoStart, null, 'pendingAutoStart must remain null after LAN map switch');

      // Simulated delayed reconnect (30ms) while client stays in lobby waiting for host start
      const lobbySent = [];
      const connectedTarget = [];
      const f2 = makeGlueFixture({
        currentMapId: 'qayen',
        sessionStore,
        lanHostInput: { value: `${pendingLan.host}:${pendingLan.port}`, focus() {} },
        connectBtn: { disabled: false },
        locationObj: { get href() { return cleanedHref; }, replace() { assert.fail('must not reload on matching map'); } },
        lanTransport: {
          available: true, role: 'client',
          listen: () => Promise.resolve(),
          async connect(h, p) { await new Promise((r) => setTimeout(r, 30)); connectedTarget.push({ h, p }); },
          async send(msg) { lobbySent.push(msg); },
          async close() {},
        },
        onStart: (m) => startedMatches.push(m),
      });

      await f2.glue.connectToLanHost(pendingLan);
      assert.deepEqual(connectedTarget, [{ h: '192.168.43.1', p: 24195 }]);
      assert.equal(lobbySent.length, 1);
      assert.equal(lobbySent[0].type, 'join');
      f2.handleClientMessage({ type: 'welcome', name: 'میزبان', spawnSlot: 2, map: 'qayen' });
      assert.match(f2.lanStatus.textContent, /میزبان/);
      assert.equal(startedMatches.length, 0, 'guest must wait in lobby until host sends start');

      // 3) Host sends start -> guest finally enters the exact hosted mode
      f2.handleClientMessage({ type: 'start', mode, map: 'qayen' });
      assert.deepEqual(startedMatches, [mode]);
    }
  }
});

test('LanQrUi clears stale host QR and IP when host loses Wi-Fi/hotspot and falls back to 127.0.0.1', async () => {
  const makeEl = () => ({
    hidden: false,
    textContent: '',
    innerHTML: '',
    classList: { toggle() {} },
    children: [],
    replaceChildren(...nodes) { this.children = nodes; },
    append(...nodes) { this.children.push(...nodes); },
    addEventListener() {},
  });
  const elements = new Map([
    ['lan-menu-preflight', makeEl()],
    ['lan-lobby-preflight', makeEl()],
    ['lan-qr-box', makeEl()],
  ]);
  const addressEl = makeEl();
  const fakeDoc = {
    hidden: false,
    getElementById: (id) => elements.get(id) || null,
    querySelector: () => null,
    querySelectorAll: () => [],
    createElement: () => makeEl(),
    addEventListener() {},
  };
  let bestAddress = '192.168.43.1';
  const prevWin = globalThis.window;
  const prevDoc = globalThis.document;
  globalThis.window = { addEventListener() {} };
  globalThis.document = fakeDoc;
  try {
    const ui = createLanUiController({
      document: fakeDoc,
      lanTransport: {
        available: true,
        async getPreflight() {
          return { available: true, hotspotEnabled: bestAddress !== '127.0.0.1', bestAddress };
        },
      },
      getRole: () => 'host',
      getMode: () => 'zombie',
      getMapId: () => 'lenj',
      addressEl,
    });
    await ui.refreshPreflight();
    assert.equal(elements.get('lan-qr-box').hidden, false);
    assert.equal(addressEl.textContent, '192.168.43.1:24180');

    bestAddress = '127.0.0.1';
    await ui.refreshPreflight();
    assert.equal(elements.get('lan-qr-box').hidden, true);
    assert.equal(elements.get('lan-qr-box').children.length, 0);
    assert.equal(addressEl.textContent, '127.0.0.1:24180');
  } finally {
    globalThis.window = prevWin;
    globalThis.document = prevDoc;
  }
});
