import qrcode from 'qrcode-generator';
import jsQR from 'jsqr';

const PENDING_KEY = 'rof-lan-autorejoin';
const LAN_REJOIN_PARAM = 'rof-lan-rejoin';

export function encodeLanQrPayload({ host, port = 24180, mode = 'zombie', map = 'lenj' }) {
  const cleanHost = String(host || '').trim();
  const cleanPort = Number.isInteger(Number(port)) && Number(port) >= 1024 && Number(port) <= 65535 ? Number(port) : 24180;
  const cleanMode = mode === 'training' ? 'training' : 'zombie';
  const cleanMap = String(map || 'lenj').replace(/[^a-z0-9_-]/gi, '');
  return `ROF1|${cleanHost}|${cleanPort}|${cleanMode}|${cleanMap}`;
}

export function parseLanQrPayload(raw) {
  const text = String(raw || '').trim();
  if (!text) return null;
  if (text.startsWith('ROF1|')) {
    const [, host, portRaw, mode, map] = text.split('|');
    if (!isValidHost(host)) return null;
    const port = clampPort(portRaw);
    return { host: host.trim(), port, mode: mode === 'training' ? 'training' : 'zombie', map: map || '' };
  }
  if (text.startsWith('{')) {
    try {
      const obj = JSON.parse(text);
      if (!isValidHost(obj?.host)) return null;
      return {
        host: String(obj.host).trim(),
        port: clampPort(obj.port),
        mode: obj.mode === 'training' ? 'training' : 'zombie',
        map: typeof obj.map === 'string' ? obj.map : '',
      };
    } catch { return null; }
  }
  const m = text.match(/^([a-z0-9.-]{3,64})(?::(\d{4,5}))?$/i);
  if (m && isValidHost(m[1])) {
    return { host: m[1], port: clampPort(m[2]), mode: 'zombie', map: '' };
  }
  return null;
}

function clampPort(p) {
  const n = Number(p);
  return Number.isInteger(n) && n >= 1024 && n <= 65535 ? n : 24180;
}

function isValidHost(host) {
  if (typeof host !== 'string') return false;
  const h = host.trim();
  if (!h || h === '127.0.0.1' || h.length > 64) return false;
  return /^(?:\d{1,3}\.){3}\d{1,3}$/.test(h) || /^[a-z0-9.-]+$/i.test(h);
}

/** Evaluates device preflight snapshot into actionable in-game checklist items. */
export function evaluateLanPreflight(info = {}, role = 'menu') {
  if (info.available === false) {
    return {
      ready: false,
      items: [{
        id: 'native',
        ok: false,
        label: 'بازی گروهی شبکه‌ای روی نسخهٔ نصبی اندروید (APK) فعال است.',
        actionLabel: null,
        action: null,
      }],
    };
  }
  const hasIp = !!info.bestAddress && info.bestAddress !== '127.0.0.1';
  if (role === 'host') {
    const hotspotOn = !!info.hotspotEnabled || !!info.hotspotAddress;
    const wifiOn = !!info.wifiConnected || !!info.wifiAddress;
    const netOk = hotspotOn || (wifiOn && hasIp);
    const items = [{
      id: 'host-net',
      ok: netOk,
      label: hotspotOn
        ? `هات‌اسپات روشن است (${info.hotspotAddress || info.bestAddress}) — بقیه به این وای‌فای وصل شوند.`
        : wifiOn && hasIp
          ? `متصل به وای‌فای (${info.bestAddress}) — یا هات‌اسپات را روشن کن.`
          : 'هات‌اسپات و وای‌فای خاموش‌اند؛ هات‌اسپات گوشی را روشن کن تا بقیه وصل شوند.',
      actionLabel: hotspotOn ? null : 'روشن کردن هات‌اسپات',
      action: hotspotOn ? null : 'hotspot',
      secondaryLabel: netOk ? null : 'تنظیمات وای‌فای',
      secondaryAction: netOk ? null : 'wifi',
    }];
    return { ready: netOk, items };
  }

  if (role === 'client') {
    const wifiOn = !!info.wifiEnabled;
    const wifiConn = !!info.wifiConnected;
    const camOk = info.cameraPermission === 'granted';
    const items = [
      {
        id: 'guest-wifi',
        ok: wifiOn && wifiConn,
        label: !wifiOn
          ? 'وای‌فای گوشی خاموش است — روشن کن و به هات‌اسپات میزبان وصل شو.'
          : !wifiConn
            ? 'وای‌فای روشن است ولی هنوز به هات‌اسپات میزبان وصل نشده‌ای.'
            : `به وای‌فای متصل شدی (${info.wifiAddress || info.bestAddress || 'آماده'}).`,
        actionLabel: wifiOn && wifiConn ? null : (wifiOn ? 'انتخاب وای‌فای میزبان' : 'روشن کردن وای‌فای'),
        action: wifiOn && wifiConn ? null : 'wifi',
      },
      {
        id: 'guest-cam',
        ok: camOk,
        label: camOk ? 'دسترسی دوربین برای اسکن QR آماده است.' : 'برای اسکن بارکد میزبان، دسترسی دوربین لازم است (یا IP را دستی بزن).',
        actionLabel: camOk ? null : 'فعال‌سازی دوربین',
        action: camOk ? null : (info.cameraPermission === 'denied' ? 'app-settings' : 'camera'),
      },
    ];
    return { ready: wifiOn && wifiConn, items };
  }

  // Menu overview tab: show quick readiness summary for either role
  const netReady = !!info.hotspotEnabled || !!info.wifiConnected || hasIp;
  return {
    ready: netReady,
    items: [
      {
        id: 'menu-hotspot',
        ok: !!info.hotspotEnabled || !!info.wifiConnected,
        label: info.hotspotEnabled
          ? `هات‌اسپات روشن است (${info.hotspotAddress || info.bestAddress})`
          : info.wifiConnected
            ? `متصل به وای‌فای (${info.wifiAddress || info.bestAddress})`
            : 'برای میزبانی هات‌اسپات را روشن کن یا به وای‌فای میزبان وصل شو.',
        actionLabel: info.hotspotEnabled ? null : 'روشن کردن هات‌اسپات',
        action: info.hotspotEnabled ? null : 'hotspot',
        secondaryLabel: info.wifiConnected ? null : 'تنظیمات وای‌فای',
        secondaryAction: info.wifiConnected ? null : 'wifi',
      },
    ],
  };
}

export function renderQrCode(container, text) {
  if (!container) return false;
  if (!text) {
    container.replaceChildren();
    container.hidden = true;
    return false;
  }
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  container.innerHTML = qr.createSvgTag({ cellSize: 5, margin: 2, scalable: true });
  container.hidden = false;
  return true;
}

export function renderPreflightList(container, items, onAction) {
  if (!container) return;
  container.replaceChildren();
  for (const item of items) {
    const row = document.createElement('div');
    row.className = `lan-check-item ${item.ok ? 'ok' : 'warn'}`;
    const dot = document.createElement('span');
    dot.className = 'lan-check-dot';
    dot.textContent = item.ok ? '✓' : '!';
    const txt = document.createElement('span');
    txt.className = 'lan-check-text';
    txt.textContent = item.label;
    row.append(dot, txt);
    if (item.action && item.actionLabel) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'secondary-button lan-check-btn';
      btn.textContent = item.actionLabel;
      btn.addEventListener('click', () => onAction(item.action));
      row.append(btn);
    }
    if (item.secondaryAction && item.secondaryLabel) {
      const btn2 = document.createElement('button');
      btn2.type = 'button';
      btn2.className = 'secondary-button lan-check-btn';
      btn2.textContent = item.secondaryLabel;
      btn2.addEventListener('click', () => onAction(item.secondaryAction));
      row.append(btn2);
    }
    container.append(row);
  }
}

export function savePendingLanRejoin(storage, data) {
  try {
    storage?.setItem(PENDING_KEY, JSON.stringify({
      host: String(data.host || ''),
      port: clampPort(data.port),
      map: String(data.map || ''),
      at: Date.now(),
    }));
  } catch { /* ignore */ }
}

export function takePendingLanRejoin(storage, maxAgeMs = 90000) {
  try {
    const raw = storage?.getItem(PENDING_KEY);
    if (!raw) return null;
    storage.removeItem(PENDING_KEY);
    const parsed = JSON.parse(raw);
    if (!parsed?.host || Date.now() - Number(parsed.at || 0) > maxAgeMs) return null;
    return { host: parsed.host, port: clampPort(parsed.port), map: parsed.map || '' };
  } catch { return null; }
}

/** Build a map-change handoff for the LAN guest lobby WITHOUT triggering match autostart. */
export function lanLobbyReloadUrl(href, mapId, rejoin, sessionStore) {
  const host = String(rejoin?.host || '').trim();
  const port = clampPort(rejoin?.port);
  let sessionSaved = false;
  try {
    if (sessionStore && isValidHost(host)) {
      sessionStore.removeItem('rof-session-map');
      sessionStore.removeItem('rof-autostart');
      savePendingLanRejoin(sessionStore, { host, port, map: mapId });
      const stored = sessionStore.getItem(PENDING_KEY);
      sessionSaved = typeof stored === 'string' && stored.includes(host);
    }
  } catch { sessionSaved = false; }
  const url = new URL(href);
  url.searchParams.delete('autostart');
  url.searchParams.delete('rof-start-once');
  url.searchParams.set('map', mapId);
  if (sessionSaved || !isValidHost(host)) {
    url.searchParams.delete(LAN_REJOIN_PARAM);
  } else {
    const cleanMap = String(mapId || '').replace(/[^a-z0-9_-]/gi, '');
    url.searchParams.set(LAN_REJOIN_PARAM, `${host}|${port}|${cleanMap}`);
  }
  return url.toString();
}

/** Consume only the one-shot LAN rejoin URL param; preserve unrelated URL flags. */
export function consumeOneShotLanRejoin(href, replace, isMap = () => true) {
  const url = new URL(href);
  const raw = url.searchParams.get(LAN_REJOIN_PARAM);
  if (raw === null) return null;
  url.searchParams.delete(LAN_REJOIN_PARAM);
  try { replace?.(url.toString()); } catch { /* restricted history */ }
  const [hostRaw, portRaw, mapRaw] = raw.split('|');
  if (!isValidHost(hostRaw)) return null;
  const map = mapRaw || '';
  if (map && !isMap(map)) return null;
  return { host: hostRaw.trim(), port: clampPort(portRaw), map };
}

export function startQrScanner({ videoEl, onScan, onError }) {
  let stopped = false;
  let stream = null;
  let timer = null;
  const canvas = typeof document !== 'undefined' ? document.createElement('canvas') : null;
  const ctx = canvas?.getContext('2d', { willReadFrequently: true });

  const stop = () => {
    stopped = true;
    if (timer) { clearTimeout(timer); timer = null; }
    if (stream) {
      for (const track of stream.getTracks()) track.stop();
      stream = null;
    }
    if (videoEl) {
      videoEl.pause?.();
      videoEl.srcObject = null;
    }
  };

  const scanFrame = async () => {
    if (stopped || !videoEl || !ctx) return;
    if (videoEl.readyState >= 2 && videoEl.videoWidth > 0 && videoEl.videoHeight > 0) {
      const w = Math.min(640, videoEl.videoWidth);
      const h = Math.round((videoEl.videoHeight / videoEl.videoWidth) * w);
      canvas.width = w;
      canvas.height = h;
      ctx.drawImage(videoEl, 0, 0, w, h);
      const img = ctx.getImageData(0, 0, w, h);
      const decoded = jsQR(img.data, w, h, { inversionAttempts: 'dontInvert' });
      if (decoded?.data) {
        const parsed = parseLanQrPayload(decoded.data);
        if (parsed) {
          stop();
          onScan(parsed);
          return;
        }
      }
    }
    if (!stopped) timer = setTimeout(scanFrame, 140);
  };

  (async () => {
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('دوربین در این دستگاه پشتیبانی نمی‌شود.');
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false,
      });
      if (stopped) { stop(); return; }
      videoEl.srcObject = stream;
      await videoEl.play();
      scanFrame();
    } catch (err) {
      stop();
      onError?.(err?.message || 'باز کردن دوربین ممکن نشد؛ دسترسی دوربین را بررسی کن.');
    }
  })();

  return { stop };
}

export function createLanUiController({
  document,
  lanTransport,
  getRole,
  getMode,
  setMode,
  getMapId,
  setHostInput,
  onHost,
  onJoin,
  onRelayHost,
  onRelayJoin,
  connectToHost,
  onStartMatch,
  onBack,
  setStatus,
  addressEl,
}) {
  const menuPreflightEl = document.getElementById('lan-menu-preflight');
  const lobbyPreflightEl = document.getElementById('lan-lobby-preflight');
  const qrBoxEl = document.getElementById('lan-qr-box');
  const scannerWrap = document.getElementById('lan-scanner-wrap');
  const scannerVideo = document.getElementById('lan-scanner-video');
  let activeScanner = null;
  let lastHostInfo = null;

  async function handleAction(action) {
    try {
      if (action === 'hotspot') await lanTransport.openHotspotSettings();
      else if (action === 'wifi') await lanTransport.openWifiSettings();
      else if (action === 'app-settings') await lanTransport.openAppSettings();
      else if (action === 'camera') await lanTransport.requestCameraPermission();
    } catch (e) {
      setStatus?.(e?.message || 'باز کردن تنظیمات ممکن نشد.', true);
    }
    await refreshPreflight();
  }

  function updateHostQr(address, port) {
    if (!qrBoxEl) return;
    const hostOnly = String(address || '').split(':')[0];
    if (!hostOnly || hostOnly === '127.0.0.1' || hostOnly === '—') {
      renderQrCode(qrBoxEl, '');
      return;
    }
    lastHostInfo = { host: hostOnly, port: Number(port) || 24180 };
    renderQrCode(qrBoxEl, encodeLanQrPayload({
      host: hostOnly,
      port: lastHostInfo.port,
      mode: getMode?.() || 'zombie',
      map: getMapId?.() || 'lenj',
    }));
  }

  async function refreshPreflight() {
    const info = await lanTransport.getPreflight().catch(() => ({ available: false }));
    const role = getRole?.();
    const menuEval = evaluateLanPreflight(info, 'menu');
    renderPreflightList(menuPreflightEl, menuEval.items, handleAction);
    if (lanTransport.isRelay && (role === 'host' || role === 'client')) {
      renderPreflightList(lobbyPreflightEl, [], handleAction);
      return info;
    }
    if (role === 'host' || role === 'client') {
      const lobbyEval = evaluateLanPreflight(info, role);
      renderPreflightList(lobbyPreflightEl, lobbyEval.items, handleAction);
      if (role === 'host') {
        const port = lastHostInfo?.port || 24180;
        if (info.bestAddress && info.bestAddress !== '127.0.0.1') {
          if (addressEl) addressEl.textContent = `${info.bestAddress}:${port}`;
          updateHostQr(info.bestAddress, port);
        } else {
          if (addressEl) addressEl.textContent = `127.0.0.1:${port}`;
          updateHostQr('', port);
        }
      }
    }
    return info;
  }

  function stopScanner() {
    if (activeScanner) {
      activeScanner.stop();
      activeScanner = null;
    }
    if (scannerWrap) scannerWrap.hidden = true;
  }

  async function startScanner() {
    stopScanner();
    if (!lanTransport.available) {
      setStatus?.('اسکن QR دوربین در APK اندروید فعال است.', true);
      return;
    }
    const perm = await lanTransport.requestCameraPermission().catch(() => ({ granted: false }));
    if (!perm?.granted) {
      setStatus?.('برای اسکن QR دسترسی دوربین لازم است؛ از دکمهٔ بالا اجازه بده یا IP را دستی وارد کن.', true);
      await refreshPreflight();
      return;
    }
    if (scannerWrap) scannerWrap.hidden = false;
    setStatus?.('دوربین را روی کیو‌آر کد گوشی میزبان بگیر…');
    activeScanner = startQrScanner({
      videoEl: scannerVideo,
      onScan: (parsed) => {
        stopScanner();
        setHostInput?.(`${parsed.host}${parsed.port && parsed.port !== 24180 ? ':' + parsed.port : ''}`);
        void connectToHost?.(parsed);
      },
      onError: (msg) => {
        stopScanner();
        setStatus?.(msg, true);
      },
    });
  }

  document.getElementById('lan-host-btn')?.addEventListener('click', () => onHost?.());
  document.getElementById('lan-join-btn')?.addEventListener('click', () => onJoin?.());
  document.getElementById('relay-host-btn')?.addEventListener('click', () => onRelayHost?.());
  document.getElementById('relay-join-btn')?.addEventListener('click', () => onRelayJoin?.());
  document.getElementById('lan-connect-btn')?.addEventListener('click', () => { void connectToHost?.(); });
  document.getElementById('lan-start-match-btn')?.addEventListener('click', () => onStartMatch?.());
  document.getElementById('lan-back-btn')?.addEventListener('click', () => onBack?.());
  document.getElementById('lan-copy-address')?.addEventListener('click', async () => {
    const address = addressEl?.textContent || '';
    try {
      await navigator.clipboard.writeText(address);
      setStatus?.('نشانی کپی شد؛ آن را در گوشی مهمان وارد کن.');
    } catch {
      setStatus?.('نشانی را با نگه‌داشتن انگشت روی متن انتخاب و کپی کن.');
    }
  });
  for (const button of document.querySelectorAll('[data-lan-mode]')) {
    button.addEventListener('click', () => {
      const next = button.dataset.lanMode === 'training' ? 'training' : 'zombie';
      setMode?.(next);
      for (const choice of document.querySelectorAll('[data-lan-mode]')) {
        choice.classList.toggle('selected', choice === button);
      }
      if (lastHostInfo) updateHostQr(lastHostInfo.host, lastHostInfo.port);
    });
  }
  document.getElementById('lan-menu-refresh-btn')?.addEventListener('click', () => { void refreshPreflight(); });
  document.getElementById('lan-host-refresh-btn')?.addEventListener('click', () => { void refreshPreflight(); });
  document.getElementById('lan-join-refresh-btn')?.addEventListener('click', () => { void refreshPreflight(); });
  document.getElementById('lan-scan-qr-btn')?.addEventListener('click', () => { void startScanner(); });
  document.getElementById('lan-scan-stop-btn')?.addEventListener('click', stopScanner);
  document.querySelector('[data-menu-tab="lan"]')?.addEventListener('click', () => { void refreshPreflight(); });
  window.addEventListener('focus', () => { if (getRole?.() || !document.querySelector('[data-menu-page="lan"]')?.hidden) void refreshPreflight(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && (getRole?.() || !document.querySelector('[data-menu-page="lan"]')?.hidden)) void refreshPreflight(); });

  void refreshPreflight();
  return { refreshPreflight, updateHostQr, stopScanner };
}

