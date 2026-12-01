/** Bounded, in-memory evidence only. This never completes a readiness gate,
 * persists player data, sends network requests, or rescues a hung JS process. */
const LABELS = {
  fa: { runtime: 'اجرای بازی', world: 'جهان', menu: 'منو' },
  en: { runtime: 'runtime', world: 'world', menu: 'menu' },
};
const safeText = (value, fallback = 'Unknown error') => {
  try { return String(value?.message ?? value ?? fallback).slice(0, 300); }
  catch { return fallback; }
};
export class BootDiagnostics {
  constructor({ now = () => globalThis.performance?.now?.() ?? 0, maxEntries = 64, onEvent = null } = {}) {
    this.now = now;
    this.maxEntries = Number.isFinite(maxEntries) ? Math.max(1, Math.min(128, Math.floor(maxEntries))) : 64;
    this.onEvent = onEvent;
    this.events = []; this.errors = []; this.lastStage = 'boot';
    this.startedAt = this.time();
  }
  time() {
    try { const n = this.now(); return Number.isFinite(n) ? n : 0; } catch { return 0; }
  }
  mark(stage) {
    this.lastStage = safeText(stage, 'boot');
    const event = { stage: this.lastStage, atMs: Math.max(0, Math.round(this.time() - this.startedAt)) };
    this.events.push(event);
    if (this.events.length > this.maxEntries) this.events.shift();
    try { this.onEvent?.({ ...event }); } catch { /* Evidence must never block startup. */ }
  }
  failure(stage, error, { fallbackReady = false } = {}) {
    this.mark(stage);
    this.errors.push({ stage: this.lastStage, message: safeText(error), fallbackReady: !!fallbackReady });
    if (this.errors.length > this.maxEntries) this.errors.shift();
  }
  snapshot(pending = []) {
    return { lastStage: this.lastStage, pending: [...pending], ready: [...pending].length === 0,
      events: this.events.map(e => ({ ...e })), errors: this.errors.map(e => ({ ...e })) };
  }
}
export function loadingStatusText(snapshot, lang = 'fa') {
  const en = lang === 'en', labels = LABELS[en ? 'en' : 'fa'];
  const pending = snapshot.pending.map(key => labels[key] || key).join(en ? ', ' : '، ');
  const waiting = pending || (en ? 'match startup' : 'آغاز مسابقه');
  const last = snapshot.lastStage || 'boot';
  return en ? `Loading is taking longer than usual. Waiting for: ${waiting}. Last checkpoint: ${last}.`
    : `بارگذاری بیش از معمول طول کشیده؛ در انتظار: ${waiting}. آخرین مرحله: ${last}.`;
}
