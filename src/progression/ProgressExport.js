// v1.9.8 — moving progress between phones, without a cloud.
//
// v1.9.6 turned Android's cloud backup off on purpose (a restore could fork one save into two
// contradictory profiles), which left a real gap: change phones and everything is gone. This is
// the replacement — a self-contained recovery code (and the same payload as JSON for a file).
//
// Design rules, because this touches a player's whole save:
//  • export carries ONLY the progression keys (never settings, never dev overrides);
//  • the code carries a checksum, so a truncated or hand-edited code is rejected before any write;
//  • import is one atomic commit — every key lands or nothing does;
//  • a newer schema version is refused rather than half-understood.

import { ProgressStore, PROGRESS_KEYS } from './ProgressStore.js';

export const EXPORT_PREFIX = 'ROFP1-';
export const EXPORT_VERSION = 1;
export const MAX_CODE_LENGTH = 24_000;

/** 32-bit FNV-1a in base36 — short, and good enough to catch a dropped character. */
export function checksum(text) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(36);
}

/** Read every managed key. `at` is informational; the import never trusts it for anything. */
export function collectProgress(storage, { now = Date.now } = {}) {
  const store = new ProgressStore(storage);
  const keys = {};
  for (const key of PROGRESS_KEYS) keys[key] = store.getItem(key) ?? null;
  return { v: EXPORT_VERSION, at: now(), keys };
}

/** Validate the shape of an export payload. Returns an error string, or null when it is fine. */
export function validateExport(state) {
  if (!state || typeof state !== 'object' || Array.isArray(state)) return 'payload is not an object';
  if (state.v !== EXPORT_VERSION) return `unsupported version ${String(state.v)}`;
  if (!Number.isFinite(state.at)) return 'missing timestamp';
  if (!state.keys || typeof state.keys !== 'object' || Array.isArray(state.keys)) return 'missing keys';
  const unknown = Object.keys(state.keys).filter(k => !PROGRESS_KEYS.includes(k));
  if (unknown.length) return `unmanaged key: ${unknown[0]}`;
  for (const [key, value] of Object.entries(state.keys)) {
    if (value !== null && typeof value !== 'string') return `${key} is not text`;
    if (typeof value === 'string' && value.length > 40_000) return `${key} is too large`;
  }
  return null;
}

const toB64 = (text) => (typeof btoa === 'function'
  ? btoa(unescape(encodeURIComponent(text)))
  : Buffer.from(text, 'utf8').toString('base64')).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

const fromB64 = (text) => {
  const b64 = text.replace(/-/g, '+').replace(/_/g, '/');
  return typeof atob === 'function'
    ? decodeURIComponent(escape(atob(b64)))
    : Buffer.from(b64, 'base64').toString('utf8');
};

/** `ROFP1-<base64url payload>.<checksum>` */
export function encodeProgress(state) {
  const error = validateExport(state);
  if (error) throw new Error(`cannot export progress: ${error}`);
  const json = JSON.stringify(state);
  return `${EXPORT_PREFIX}${toB64(json)}.${checksum(json)}`;
}

export function decodeProgress(code) {
  if (typeof code !== 'string') return { ok: false, error: 'no-code' };
  const text = code.trim();
  if (!text) return { ok: false, error: 'no-code' };
  if (text.length > MAX_CODE_LENGTH) return { ok: false, error: 'too-long' };
  if (text.startsWith('{')) return decodeJsonPayload(text);   // a pasted .json file
  if (!text.startsWith(EXPORT_PREFIX)) return { ok: false, error: 'wrong-prefix' };
  const body = text.slice(EXPORT_PREFIX.length);
  const dot = body.lastIndexOf('.');
  if (dot <= 0 || dot === body.length - 1) return { ok: false, error: 'no-checksum' };
  const payloadText = body.slice(0, dot);
  const expected = body.slice(dot + 1);
  if (!/^[A-Za-z0-9_-]+$/.test(payloadText)) return { ok: false, error: 'bad-body' };

  let json = '';
  try { json = fromB64(payloadText); } catch { return { ok: false, error: 'bad-body' }; }
  if (checksum(json) !== expected) return { ok: false, error: 'checksum' };
  let state = null;
  try { state = JSON.parse(json); } catch { return { ok: false, error: 'bad-json' }; }
  const error = validateExport(state);
  if (error) return { ok: false, error };
  return { ok: true, state };
}

/** The same payload as a readable file, for players who cannot paste a long code. */
export function exportJson(state, { pretty = false } = {}) {
  const error = validateExport(state);
  if (error) throw new Error(`cannot export progress: ${error}`);
  return pretty ? JSON.stringify(state, null, 2) : JSON.stringify(state);
}

export function decodeJsonPayload(text) {
  let state = null;
  try { state = JSON.parse(text); } catch { return { ok: false, error: 'bad-json' }; }
  const error = validateExport(state);
  if (error) return { ok: false, error };
  return { ok: true, state };
}

/** Suggested file name for a save file; the timestamp makes two exports distinguishable. */
export function exportFileName(at = Date.now()) {
  const d = new Date(at);
  const pad = (n) => String(n).padStart(2, '0');
  return `rage-of-fight-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}.json`;
}

/** What the player is about to overwrite/restore — for the confirmation line. */
export function summarise(state) {
  const read = (key) => {
    try { return JSON.parse(state.keys?.[key] ?? 'null'); } catch { return null; }
  };
  const wallet = read('rof-wallet-v1') || {};
  const profile = read('rof-profile-v1') || {};
  const stats = profile.stats || {};
  return {
    coins: Number(wallet.coins) || 0,
    crates: Number(wallet.crates) || 0,
    xp: Number(stats.xp) || 0,
    matches: Number(stats.matches) || 0,
    wins: Number(stats.wins) || 0,
    at: Number(state.at) || 0,
  };
}

/** One atomic commit: every key is written or none is. */
export function applyProgress(storage, state, { now = Date.now } = {}) {
  const error = validateExport(state);
  if (error) return { ok: false, error };
  const store = new ProgressStore(storage);
  const result = store.commit((stage) => {
    for (const key of PROGRESS_KEYS) {
      const value = Object.prototype.hasOwnProperty.call(state.keys, key) ? state.keys[key] : null;
      if (value === null || value === undefined) stage.removeItem(key);
      else stage.setItem(key, value);
    }
    return { importedAt: now(), from: state.at, keys: PROGRESS_KEYS.length };
  });
  return result.ok ? { ok: true, value: result.value } : { ok: false, error: result.error?.message || 'commit failed' };
}

/** Import straight from the code a player pasted. */
export function importProgress(storage, code, options) {
  const decoded = decodeProgress(code);
  if (!decoded.ok) return { ok: false, error: decoded.error, summary: null };
  const applied = applyProgress(storage, decoded.state, options);
  return { ...applied, summary: summarise(decoded.state) };
}

/** Human text for the error codes, in the language the rest of the UI uses. */
export function explainError(code) {
  return ({
    'no-code': 'کدی وارد نشده است.',
    'too-long': 'کد بیش از حد طولانی است.',
    'wrong-prefix': 'این کد مربوط به این بازی نیست (باید با ROFP1- شروع شود).',
    'no-checksum': 'کد ناقص است؛ احتمالاً کامل کپی نشده.',
    'bad-body': 'کد آسیب دیده است.',
    checksum: 'کد دستکاری شده یا ناقص است (چک‌سام نمی‌خورد).',
    'bad-json': 'محتوای کد خوانا نیست.',
    'unsupported version': 'این کد از نسخهٔ جدیدتری است؛ بازی را به‌روز کن.',
  })[code] || 'این کد معتبر نیست.';
}
