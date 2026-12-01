/** Single-origin, single-active-game progression. One localStorage setItem is
 * the commit point: wallet/profile/daily/streak/best and match receipt travel
 * together. Legacy keys stay untouched for recovery; settings pass through.
 * This is not a cross-tab/server database or a browser-data-loss backup. */
export const PROGRESS_KEY = 'rof-progress-v1';
export const PROGRESS_KEYS = Object.freeze(['rof-wallet-v1', 'rof-profile-v1', 'rof-daily-v1', 'rof-winstreak', 'rage-of-fight-best-v1']);
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const object = o => o && typeof o === 'object' && !Array.isArray(o);
export function createMatchId(crypto = globalThis.crypto) {
  if (crypto?.randomUUID) return 'match:' + crypto.randomUUID();
  if (!crypto?.getRandomValues) throw new Error('Secure random source unavailable');
  return 'match:' + [...crypto.getRandomValues(new Uint8Array(24))].map(x => x.toString(16).padStart(2, '0')).join('');
}
export class ProgressStore {
  constructor(storage) { this.storage = storage; }
  read() {
    const raw = this.storage?.getItem(PROGRESS_KEY);
    if (raw != null) {
      const d = JSON.parse(raw);
      if (![1, 2].includes(d?.schemaVersion) || !object(d.data) || !object(d.receipts) || !Number.isSafeInteger(d.revision) || d.revision < 0
        || Object.entries(d.data).some(([k,v]) => !PROGRESS_KEYS.includes(k) || (v !== null && typeof v !== 'string')))
        throw new Error('Unsupported or damaged progression schema; original data preserved');
      return d;
    }
    return { schemaVersion: 2, revision: 0, data: Object.fromEntries(PROGRESS_KEYS.map(k => [k, this.storage?.getItem(k) ?? null])), receipts: {} };
  }
  write(state) {
    if (!this.storage?.setItem) throw new Error('Persistent storage unavailable');
    const text = JSON.stringify({ ...state, schemaVersion: 2, revision: state.revision + 1 });
    this.storage.setItem(PROGRESS_KEY, text);
  }
  getItem(key) { return PROGRESS_KEYS.includes(key) ? (this.read().data[key] ?? null) : this.storage?.getItem(key) ?? null; }
  setItem(key, value) {
    if (!PROGRESS_KEYS.includes(key)) {
      if (!this.storage?.setItem) throw new Error('Persistent storage unavailable');
      return this.storage.setItem(key, String(value));
    }
    const state = this.read(); state.data[key] = String(value); this.write(state);
  }
  removeItem(key) {
    if (!PROGRESS_KEYS.includes(key)) return this.storage?.removeItem(key);
    const state = this.read(); state.data[key] = null; this.write(state);
  }
  transaction(calculate) { return this.commit(calculate); }
  once(matchId, calculate) {
    if (typeof matchId !== 'string') return { ok: false, duplicate: false, error: new Error('Invalid match ID') };
    return this.commit(calculate, matchId);
  }
  commit(calculate, matchId = null) {
    try {
      if (matchId !== null && (typeof matchId !== 'string' || !/^[a-zA-Z0-9:_-]{1,160}$/.test(matchId) || ['__proto__','constructor','prototype'].includes(matchId))) throw new Error('Invalid match ID');
      const state = this.read();
      if (matchId !== null && own(state.receipts, matchId)) return { ok: true, duplicate: true, value: state.receipts[matchId] };
      const stage = {
        getItem: key => state.data[key] ?? null,
        setItem: (key, value) => { if (!PROGRESS_KEYS.includes(key)) throw new Error('Unmanaged transaction key'); state.data[key] = String(value); },
        removeItem: key => { if (!PROGRESS_KEYS.includes(key)) throw new Error('Unmanaged transaction key'); state.data[key] = null; },
      };
      const value = calculate(stage);
      if (value === undefined || value?.then) throw new Error('A transaction must return a synchronous JSON receipt');
      if (matchId !== null) state.receipts[matchId] = value;
      this.write(state);
      return { ok: true, duplicate: false, value };
    } catch (error) { return { ok: false, duplicate: false, error }; }
  }
}
