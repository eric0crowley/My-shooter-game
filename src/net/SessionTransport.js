// Roadmap 3.3 — Unified transport adapter switching cleanly between offline LAN
// (Capacitor native plugin) and internet WebSocket RelayTransport without
// duplicating match networking glue in main.js.

import { LanTransport, DEFAULT_PORT } from './LanTransport.js';
import { RelayTransport } from './RelayTransport.js';

export const RELAY_URL_STORAGE_KEY = 'rof-relay-url';

export function normalizeRelayUrl(raw) {
  const s = String(raw || '').trim().replace(/\/+$/, '');
  if (!s) return '';
  if (!/^wss?:\/\/[^\s]+$/i.test(s)) return '';
  return s;
}

export function normalizeRoomCode(raw) {
  return String(raw || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
}

export function loadSavedRelayUrl(storage) {
  try {
    return normalizeRelayUrl(storage?.getItem?.(RELAY_URL_STORAGE_KEY) || '');
  } catch {
    return '';
  }
}

export function saveRelayUrl(storage, url) {
  const normalized = normalizeRelayUrl(url);
  try {
    if (normalized) storage?.setItem?.(RELAY_URL_STORAGE_KEY, normalized);
    else storage?.removeItem?.(RELAY_URL_STORAGE_KEY);
  } catch { /* optional storage */ }
  return normalized;
}

export class SessionTransport {
  constructor({ lan = new LanTransport(), WebSocketImpl = globalThis.WebSocket, relayUrl = '' } = {}) {
    this.lan = lan;
    this.WebSocketImpl = WebSocketImpl;
    this.mode = 'lan'; // 'lan' | 'relay'
    this.relayUrl = normalizeRelayUrl(relayUrl);
    this.relay = null;
    this.registeredListeners = []; // [{ eventName, callback }]
    this.relayBound = new WeakSet();
  }

  get isRelay() {
    return this.mode === 'relay';
  }

  get active() {
    return this.isRelay ? this.relay : this.lan;
  }

  get role() {
    return this.active?.role || null;
  }

  get available() {
    if (this.isRelay) return !!this.relay?.available;
    return !!this.lan?.available;
  }

  setMode(mode, relayUrl = this.relayUrl) {
    this.mode = mode === 'relay' ? 'relay' : 'lan';
    if (relayUrl !== undefined) {
      const clean = normalizeRelayUrl(relayUrl);
      if (clean) this.relayUrl = clean;
    }
    if (this.isRelay) {
      if (!this.relay || this.relay.url !== this.relayUrl) {
        void this.relay?.close();
        this.relay = new RelayTransport({ url: this.relayUrl, WebSocketImpl: this.WebSocketImpl });
      }
      this.bindRelayListeners(this.relay);
    }
    return this;
  }

  bindRelayListeners(relay) {
    if (!relay || this.relayBound.has(relay)) return;
    this.relayBound.add(relay);
    for (const entry of this.registeredListeners) this.bindEntry(entry, relay);
  }

  bindEntry(entry, relay) {
    void entry.handle?.then(handle => handle.remove());
    entry.handle = relay.listen(entry.eventName, payload => {
      if (this.active === relay) entry.callback(payload);
    });
  }

  async listen(eventName, callback) {
    const entry = { eventName, callback };
    this.registeredListeners.push(entry);
    if (this.relay) this.bindEntry(entry, this.relay);
    const lanHandle = await this.lan.listen(eventName, callback);
    return {
      remove: async () => {
        this.registeredListeners = this.registeredListeners.filter(item => item !== entry);
        await (await entry.handle)?.remove();
        await lanHandle?.remove?.();
      },
    };
  }

  async getPreflight() {
    return this.lan.getPreflight();
  }

  async requestCameraPermission() {
    return this.lan.requestCameraPermission();
  }

  async openWifiSettings() {
    return this.lan.openWifiSettings();
  }

  async openHotspotSettings() {
    return this.lan.openHotspotSettings();
  }

  async openAppSettings() {
    return this.lan.openAppSettings();
  }

  async startHost(port = DEFAULT_PORT) {
    if (this.isRelay) {
      if (!this.relay) throw new Error('آدرس سرور آنلاین تنظیم نشده است.');
      return this.relay.startHost();
    }
    return this.lan.startHost(port);
  }

  async connect(target, extra = DEFAULT_PORT) {
    if (this.isRelay) {
      if (!this.relay) throw new Error('آدرس سرور آنلاین تنظیم نشده است.');
      const code = normalizeRoomCode(target);
      if (!code) throw new Error('کد اتاق نامعتبر است.');
      return this.relay.connect(code, typeof extra === 'string' ? extra : 'مهمان');
    }
    return this.lan.connect(target, extra);
  }

  async send(message) {
    return this.active?.send(message);
  }

  async sendTo(peerId, message) {
    return this.active?.sendTo(peerId, message);
  }

  async disconnectPeer(peerId) {
    return this.active?.disconnectPeer?.(peerId);
  }

  async close(role = this.role) {
    await this.relay?.close(role);
    await this.lan?.close(role);
  }
}

export function bindRelayUrlInput(document, storage, transport) {
  const urlEl = document?.getElementById?.('relay-url-input');
  if (!urlEl) return null;
  const saved = loadSavedRelayUrl(storage);
  if (saved && !urlEl.value) urlEl.value = saved;
  urlEl.addEventListener('change', () => {
    const clean = saveRelayUrl(storage, urlEl.value);
    if (clean) transport?.setMode?.('lan', clean);
  });
  return urlEl;
}

export async function runRelayLobbyAction({
  isHost,
  document,
  storage,
  lanTransport,
  soundEffects,
  openLanLobby,
  lanListenersReady,
  lanUi,
  setLanStatus,
  addressEl,
  getLocalId,
  getPlayerName,
  DEFAULT_PORT: port = DEFAULT_PORT,
}) {
  void soundEffects?.unlock?.().catch?.(() => {});
  const urlEl = document?.getElementById?.('relay-url-input');
  const roomEl = document?.getElementById?.('relay-room-input');
  const menuStatusEl = document?.getElementById?.('relay-menu-status');
  const setMenuMsg = (msg, err = false) => {
    if (!menuStatusEl) return;
    menuStatusEl.textContent = msg || '';
    menuStatusEl.classList.toggle('error', !!err);
  };
  const url = normalizeRelayUrl(urlEl?.value || lanTransport.relayUrl);
  if (!url) {
    setMenuMsg('اول نشانی معتبر سرور Relay (مثل wss://...) را وارد کن.', true);
    urlEl?.focus?.();
    return false;
  }
  saveRelayUrl(storage, url);
  const code = isHost ? '' : normalizeRoomCode(roomEl?.value);
  if (!isHost && !code) {
    setMenuMsg('کد اتاق آنلاین را وارد کن.', true);
    roomEl?.focus?.();
    return false;
  }
  setMenuMsg('');
  lanTransport.setMode('relay', url);
  openLanLobby(isHost ? 'host' : 'client');
  lanUi?.updateHostQr?.('', port);
  try {
    await lanListenersReady;
    if (isHost) {
      const res = await lanTransport.startHost();
      if (addressEl) addressEl.textContent = `کد اتاق: ${res.roomCode}`;
      setLanStatus(`اتاق آنلاین ساخته شد! کد ${res.roomCode} را به دوستانت بده تا از بخش آنلاین بپیوندند.`);
      return res;
    }
    const res = await lanTransport.connect(code, getPlayerName?.() || 'مهمان');
    await lanTransport.send({ type: 'join', playerId: getLocalId?.(), name: getPlayerName?.() || 'مهمان' });
    if (addressEl) addressEl.textContent = `اتاق: ${res.roomCode}`;
    setLanStatus('به اتاق آنلاین وصل شدی؛ منتظر شروع بازی از سوی میزبان بمان.');
    return res;
  } catch (error) {
    setLanStatus(error?.message || 'اتصال به سرور آنلاین ناموفق بود.', true);
    return false;
  }
}

export { DEFAULT_PORT };
