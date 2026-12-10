// P0-DEVICE-FIX (4.1): Boot sentinel + one-shot quarantine + safe recovery to 'range'.
// Never bypasses LoadingReadiness or dismisses loading on a wall-clock timer;
// instead detects a failed/stalled previous boot and recovers once on next launch.

export const BOOT_SENTINEL_KEY = 'rof-boot-sentinel-v1';
export const BOOT_QUARANTINE_KEY = 'rof-boot-quarantine-v1';
export const SAFE_MAP_ID = 'range';

function safeJsonParse(raw) {
  if (!raw || typeof raw !== 'string') return null;
  try { return JSON.parse(raw); } catch { return null; }
}

export function readBootSentinel(storage) {
  try { return safeJsonParse(storage?.getItem?.(BOOT_SENTINEL_KEY)); } catch { return null; }
}

export function armBootSentinel(storage, { mapId = SAFE_MAP_ID, mode = null, phase = 'boot-start', now = Date.now() } = {}) {
  if (typeof storage?.setItem !== 'function') return false;
  try {
    storage.setItem(BOOT_SENTINEL_KEY, JSON.stringify({ mapId, mode: mode || null, phase, ts: now }));
    return true;
  } catch {
    return false;
  }
}

export function advanceBootSentinel(storage, phase) {
  if (typeof storage?.setItem !== 'function') return false;
  const prev = readBootSentinel(storage);
  if (!prev) return false;
  try {
    storage.setItem(BOOT_SENTINEL_KEY, JSON.stringify({ ...prev, phase }));
    return true;
  } catch {
    return false;
  }
}

export function clearBootSentinel(storage) {
  if (typeof storage?.removeItem !== 'function') return false;
  try { storage.removeItem(BOOT_SENTINEL_KEY); return true; } catch { return false; }
}

export function readBootQuarantine(storage) {
  try { return safeJsonParse(storage?.getItem?.(BOOT_QUARANTINE_KEY)); } catch { return null; }
}

export function clearBootQuarantine(storage) {
  try { storage?.removeItem?.(BOOT_QUARANTINE_KEY); return true; } catch { return false; }
}

export function cleanBootUrl(href = null, defaultMap = SAFE_MAP_ID) {
  if (!href) return null;
  try {
    const url = new URL(href);
    let changed = false;
    if (url.searchParams.has('map') && url.searchParams.get('map') !== defaultMap) {
      url.searchParams.delete('map');
      changed = true;
    }
    if (url.searchParams.has('autostart')) { url.searchParams.delete('autostart'); changed = true; }
    if (url.searchParams.has('rof-start-once')) { url.searchParams.delete('rof-start-once'); changed = true; }
    return changed ? url.toString() : null;
  } catch {
    return null;
  }
}

export function quarantineBootTarget({ storage, sessionStore, hist = null, loc = null, mapId = null, mode = null, phase = 'unknown', defaultMap = SAFE_MAP_ID } = {}) {
  clearBootSentinel(storage);
  const quarantine = { mapId: mapId || null, mode: mode || null, phase: phase || 'unknown', recoveredAt: Date.now() };
  try { storage?.setItem?.(BOOT_QUARANTINE_KEY, JSON.stringify(quarantine)); } catch { /* ignore */ }
  try { storage?.setItem?.('rof-map-v1', defaultMap); } catch { /* ignore */ }
  try {
    sessionStore?.removeItem?.('rof-session-map');
    sessionStore?.removeItem?.('rof-autostart');
  } catch { /* private mode */ }
  const cleanUrl = cleanBootUrl(loc?.href || null, defaultMap);
  if (cleanUrl && hist?.replaceState) {
    try { hist.replaceState(hist.state, '', cleanUrl); } catch { /* restricted */ }
  }
  return { recovered: true, mapId: defaultMap, failedMapId: quarantine.mapId, failedMode: quarantine.mode, failedPhase: quarantine.phase, cleanUrl };
}

/**
 * Inspect the previous boot sentinel. If the previous boot never reached a
 * healthy checkpoint, clear the sentinel (one-shot), quarantine the failing
 * target, reset persisted map/autostart state to SAFE_MAP_ID ('range'), and
 * sanitize URL launch flags so reload cannot loop.
 */
export function evaluateBootRecovery({ storage, sessionStore, href = null, defaultMap = SAFE_MAP_ID } = {}) {
  const sentinel = readBootSentinel(storage);
  if (!sentinel) return { recovered: false, mapId: null, cleanUrl: null };
  return quarantineBootTarget({
    storage,
    sessionStore,
    loc: href ? { href } : null,
    mapId: sentinel.mapId,
    mode: sentinel.mode,
    phase: sentinel.phase,
    defaultMap,
  });
}

export function recoverLoadingToSafeMenu({
  loadingReadiness = null,
  storage = null,
  sessionStore = null,
  hist = null,
  loc = null,
  mapId = null,
  mode = null,
  reason = 'boot-stalled',
  err = null,
  lang = 'fa',
  onRecovered = null,
} = {}) {
  const error = err instanceof Error ? err : new Error(String(err || reason));
  if (loadingReadiness?.pending) {
    for (const key of [...loadingReadiness.pending]) {
      loadingReadiness.fail(key, error, { fallbackReady: true });
    }
  }
  const recovery = quarantineBootTarget({ storage, sessionStore, hist, loc, mapId, mode, phase: reason });
  const message = bootRecoveryMessage(recovery, lang);
  onRecovered?.({ recovery, message, error });
  return { recovery, message, error };
}

export function showSafeBootButton(doc = null, lang = 'fa', onTrigger = null) {
  const btn = doc?.getElementById?.('loading-safe-boot');
  if (!btn) return false;
  btn.textContent = lang === 'en' ? 'Return to Safe Menu' : 'بازگشت به منوی امن';
  btn.hidden = false;
  if (typeof onTrigger === 'function' && !btn.dataset?.safeBootBound) {
    if (btn.dataset) btn.dataset.safeBootBound = '1';
    btn.addEventListener?.('click', () => onTrigger());
  }
  return true;
}

export function shouldClearBootSentinel({
  readinessReady = false,
  loadingDone = false,
  loadingMatch = false,
  loadingMatchPrepared = false,
  loadingMatchRejected = false,
  firstWorldFramePending = true,
  menuFrameRendered = false,
  fatalFailure = false,
  contextLost = false,
} = {}) {
  if (!readinessReady || !loadingDone || fatalFailure || contextLost || loadingMatchRejected) return false;
  if (loadingMatch) return !!loadingMatchPrepared && !firstWorldFramePending;
  return !!menuFrameRendered;
}

export function bootRecoveryMessage(recovery, lang = 'fa') {
  if (!recovery?.recovered) return '';
  if (lang === 'en') {
    return 'Previous map load did not finish cleanly. Returned safely to Training Range; you can choose another mode or retry.';
  }
  return 'بارگذاری نقشهٔ قبلی ناتمام ماند؛ برای جلوگیری از گیر افتادن، به حالت امن (میدان تیر) برگشتید.';
}

export function bootstrapSafeBoot({ win = null, hist = null, loc = null } = {}) {
  let storage = null, sessionStore = null;
  try { storage = win?.localStorage || null; } catch { /* blocked */ }
  try { sessionStore = win?.sessionStorage || null; } catch { /* private mode */ }
  const recovery = evaluateBootRecovery({ storage, sessionStore, href: loc?.href || null });
  if (recovery.cleanUrl && hist?.replaceState) {
    try { hist.replaceState(hist.state, '', recovery.cleanUrl); } catch { /* restricted */ }
  }
  return { storage, sessionStore, recovery };
}
