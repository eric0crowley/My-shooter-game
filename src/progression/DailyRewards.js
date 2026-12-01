import { DailyChallenges, DAILY_KEY, dailyFor, dayKey } from './Daily.js';
import { Wallet } from './Crates.js';

export const DAILY_OUTBOX_KEY = 'rof-daily-outbox-v1';
const safe = n => Number.isSafeInteger(n) && n >= 0;
const validEvent = e => e && typeof e.ev === 'string' && /^[a-z]+$/.test(e.ev) && Number.isFinite(e.amount) && e.amount >= 0;

/** Called only on detached models inside a ProgressStore transaction. */
export function claimDailyRewards(daily, wallet, candidates) {
  const paid = [];
  for (const c of candidates) {
    const key = `${daily.day}/${c.id}`;
    if (daily.claimed[key]) continue;
    if (!Number.isSafeInteger(daily.pendingXp + c.xp)) throw new Error('Pending XP overflow');
    daily.claimed[key] = true;
    daily.pendingXp += c.xp;
    wallet.earn(c.coins);
    paid.push({ id: c.id, text: c.text, coins: c.coins, xp: c.xp });
  }
  daily.save();
  return paid;
}

/** Durable write-ahead FIFO. Acknowledgment travels in the SAME atomic value
 * as challenge progress, coins and XP. Crash before cleanup safely replays it.
 * One active writer per origin; no browser-data-loss/cross-tab guarantee.
 * If even the intent cannot be written, it stays volatile and is NOT accepted. */
export class DailyJournal {
  constructor(store) { this.store = store; this.volatile = []; }
  read() {
    const raw = this.store.getItem(DAILY_OUTBOX_KEY);
    if (raw == null) return { schemaVersion: 1, nextSeq: 1, entries: [] };
    const d = JSON.parse(raw);
    if (d?.schemaVersion !== 1 || !safe(d.nextSeq) || d.nextSeq < 1 || !Array.isArray(d.entries)) throw new Error('Unsupported/damaged daily journal');
    let previous = 0;
    for (const e of d.entries) {
      if (!safe(e.seq) || e.seq <= previous || e.seq >= d.nextSeq || !Number.isFinite(e.at) || !Number.isFinite(new Date(e.at).getTime())
        || !Array.isArray(e.events) || !e.events.length || !e.events.every(validEvent)) throw new Error('Invalid daily journal entry');
      previous = e.seq;
    }
    return d;
  }
  submit(ev, amount = 1, at = Date.now()) {
    if (!validEvent({ ev, amount }) || !Number.isFinite(at) || !Number.isFinite(new Date(at).getTime()))
      return { ok: false, accepted: false, completed: [], error: new Error('Invalid daily event') };
    // Do not synchronously rewrite a growing wallet/ledger on every irrelevant
    // kill or for a challenge already paid. Always drain older intents first.
    const day = dayKey(new Date(at));
    const spec = dailyFor(day).find(c => c.ev === ev);
    if (!spec || amount === 0) return this.recover();
    try {
      const saved = JSON.parse(this.store.getItem(DAILY_KEY) || '{}');
      if (saved.claimed?.[`${day}/${spec.id}`] === true) return this.recover();
    } catch { /* Preserve the event below; recovery will surface storage damage. */ }
    this.volatile.push({ at, events: [{ ev, amount }] });
    return this.recover();
  }
  recover() {
    const completed = [];
    let accepted = false;
    try {
      const outbox = this.read();
      if (this.volatile.length) {
        const ack = JSON.parse(this.store.getItem(DAILY_KEY) || '{}').lastEventSeq ?? 0;
        if (!safe(ack)) throw new Error('Invalid daily acknowledgment');
        let seq = Math.max(outbox.nextSeq, ack + 1);
        if (!safe(seq + this.volatile.length)) throw new Error('Daily event sequence overflow');
        const entries = this.volatile.map(e => ({ ...e, seq: seq++ }));
        this.store.setItem(DAILY_OUTBOX_KEY, JSON.stringify({ ...outbox, nextSeq: seq, entries: [...outbox.entries, ...entries] }));
        outbox.nextSeq = seq; outbox.entries.push(...entries); this.volatile = [];
      }
      accepted = outbox.entries.length > 0;
      while (outbox.entries.length) {
        const entry = outbox.entries[0];
        const r = this.store.transaction(stage => {
          const ack = JSON.parse(stage.getItem(DAILY_KEY) || '{}').lastEventSeq || 0;
          if (entry.seq <= ack) return { completed: [], replayed: true };
          const daily = new DailyChallenges(stage, () => new Date(entry.at));
          const wallet = new Wallet(stage, () => entry.at);
          const candidates = entry.events.flatMap(e => daily.record(e.ev, e.amount));
          const paid = claimDailyRewards(daily, wallet, candidates);
          daily.lastEventSeq = entry.seq; daily.save();
          return { completed: paid, replayed: false };
        });
        if (!r.ok) throw r.error;
        completed.push(...r.value.completed);
        outbox.entries.shift();
        // A cleanup failure leaves the acknowledged entry on disk, not half a reward.
        this.store.setItem(DAILY_OUTBOX_KEY, JSON.stringify(outbox));
      }
      return { ok: true, accepted: true, completed };
    } catch (error) { return { ok: false, accepted, completed, error }; }
  }
}
