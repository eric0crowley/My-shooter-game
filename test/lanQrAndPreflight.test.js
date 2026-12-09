import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  encodeLanQrPayload,
  parseLanQrPayload,
  evaluateLanPreflight,
  savePendingLanRejoin,
  takePendingLanRejoin,
} from '../src/net/LanQrUi.js';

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
  for (const m of ['getPreflight', 'requestCameraPermission', 'openWifiSettings', 'openHotspotSettings', 'openAppSettings', 'isHotspotInterface']) {
    assert.match(plugin, new RegExp(m), m);
  }
  for (const id of ['lan-menu-preflight', 'lan-lobby-preflight', 'lan-qr-box', 'lan-scan-qr-btn', 'lan-scanner-video']) {
    assert.match(html, new RegExp(`id="${id}"`), id);
  }
});
