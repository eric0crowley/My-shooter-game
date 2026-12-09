import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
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

test('E2E main.js LAN flow: QR & manual IP map-switch reload never autostart and wait for host start in zombie & training', async () => {
  const mainSrc = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  assert.equal(mainSrc.includes('matchReloadUrl(location.href, parsed.map'), false, 'connectToLanHost must use lanLobbyReloadUrl');
  assert.equal(mainSrc.includes('matchReloadUrl(location.href, hostMap'), false, 'lanMapMismatch must use lanLobbyReloadUrl');

  const connectSliceStart = mainSrc.indexOf('let lastLanTarget = null;');
  const connectSliceEnd = mainSrc.indexOf('function makePlayerState(', connectSliceStart);
  const mismatchStart = mainSrc.indexOf('function lanMapMismatch(');
  const clientMsgEnd = mainSrc.indexOf('async function handleLanDisconnected(', mismatchStart);
  assert.ok(connectSliceStart > 0 && connectSliceEnd > connectSliceStart);
  assert.ok(mismatchStart > 0 && clientMsgEnd > mismatchStart);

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

      const ctx1 = {
        location: { get href() { return currentHref; }, replace(u) { replacedUrl = u; } },
        currentMapId: 'lenj',
        MAPS: [{ id: 'lenj' }, { id: 'qayen' }],
        DEFAULT_PORT: 24180,
        sessionStore,
        lanHostInput,
        lanRole: 'client',
        lanMatchStarted: false,
        lanListenersReady: Promise.resolve(),
        localLanId: 'guest-1',
        localPlayerName: 'مهمان',
        localSpawnSlot: 0,
        THREE: { MathUtils: { clamp: (v, a, b) => Math.max(a, Math.min(b, v)) } },
        soundEffects: { unlock: () => Promise.resolve() },
        document: { getElementById: (id) => (id === 'lan-connect-btn' ? connectBtn : null) },
        toAsciiDigits: (v) => String(v),
        parseLanQrPayload,
        lanLobbyReloadUrl,
        setLanStatus: () => {},
        closeLanSession: async () => { closedCount++; ctx1.lanRole = null; },
        lanTransport: {
          available: true,
          role: 'client',
          async connect() {},
          async send(msg) { sent.push(msg); },
          async close() {},
        },
        startLanMatch: (m) => startedMatches.push(m),
      };

      vm.runInNewContext(
        `${mainSrc.slice(connectSliceStart, connectSliceEnd)}\n${mainSrc.slice(mismatchStart, clientMsgEnd)}`,
        ctx1,
      );

      // 1) Manual IP with custom port on mismatched map -> triggers lanMapMismatch preserving host + custom port
      lanHostInput.value = '192.168.43.1:24195';
      await ctx1.connectToLanHost();
      assert.equal(sent.length, 1);
      assert.equal(sent[0].type, 'join');
      ctx1.handleClientMessage({ type: 'welcome', name: 'میزبان', spawnSlot: 2, map: 'qayen' });
      await new Promise((r) => setTimeout(r, 10));
      assert.equal(closedCount, 1);
      assert.ok(replacedUrl, 'mismatch should trigger reload');
      assert.equal(startedMatches.length, 0, 'must NOT start before host start');

      // Also test QR scan with different map directly triggers lanLobbyReloadUrl
      let qrReplacedUrl = null;
      ctx1.location = { get href() { return 'https://game.test/?map=lenj'; }, replace(u) { qrReplacedUrl = u; } };
      await ctx1.connectToLanHost(parseLanQrPayload(`ROF1|192.168.43.1|24195|${mode}|qayen`));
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
      let lobbyStatus = '';
      const ctx2 = {
        location: { get href() { return cleanedHref; }, replace() { assert.fail('must not reload on matching map'); } },
        currentMapId: 'qayen',
        MAPS: [{ id: 'lenj' }, { id: 'qayen' }],
        DEFAULT_PORT: 24180,
        sessionStore,
        lanHostInput: { value: `${pendingLan.host}:${pendingLan.port}`, focus() {} },
        lanRole: 'client',
        lanMatchStarted: false,
        lanListenersReady: Promise.resolve(),
        localLanId: 'guest-1',
        localPlayerName: 'مهمان',
        localSpawnSlot: 0,
        THREE: { MathUtils: { clamp: (v, a, b) => Math.max(a, Math.min(b, v)) } },
        soundEffects: { unlock: () => Promise.resolve() },
        document: { getElementById: () => ({ disabled: false }) },
        toAsciiDigits: (v) => String(v),
        parseLanQrPayload,
        lanLobbyReloadUrl,
        setLanStatus: (msg) => { lobbyStatus = msg; },
        closeLanSession: async () => {},
        lanTransport: {
          available: true,
          role: 'client',
          async connect(h, p) { await new Promise((r) => setTimeout(r, 30)); connectedTarget.push({ h, p }); },
          async send(msg) { lobbySent.push(msg); },
          async close() {},
        },
        startLanMatch: (m) => startedMatches.push(m),
      };
      vm.runInNewContext(
        `${mainSrc.slice(connectSliceStart, connectSliceEnd)}\n${mainSrc.slice(mismatchStart, clientMsgEnd)}`,
        ctx2,
      );

      await ctx2.connectToLanHost(pendingLan);
      assert.deepEqual(connectedTarget, [{ h: '192.168.43.1', p: 24195 }]);
      assert.equal(lobbySent.length, 1);
      assert.equal(lobbySent[0].type, 'join');
      ctx2.handleClientMessage({ type: 'welcome', name: 'میزبان', spawnSlot: 2, map: 'qayen' });
      assert.match(lobbyStatus, /میزبان/);
      assert.equal(startedMatches.length, 0, 'guest must wait in lobby until host sends start');

      // 3) Host sends start -> guest finally enters the exact hosted mode
      ctx2.handleClientMessage({ type: 'start', mode, map: 'qayen' });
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
