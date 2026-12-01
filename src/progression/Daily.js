// v1.4 daily challenges (roadmap §9). Three challenges per local calendar
// day, picked deterministically from the date (same three all day, new ones
// at midnight). Progress is saved in localStorage; a finished challenge pays
// coins at once and XP with the next match result.

export const DAILY_KEY = 'rof-daily-v1';

// ev: the event that advances it; best: progress is the best single value (not a sum)
export const DAILY_POOL = Object.freeze([
  { id: 'kills', ev: 'kill', n: [15, 25], text: (n) => `${n} حذف در هر حالت`, coins: 120, xp: 150 },
  { id: 'heads', ev: 'headshot', n: [5, 8], text: (n) => `${n} هدشات`, coins: 140, xp: 170 },
  { id: 'zombies', ev: 'zombie', n: [20, 35], text: (n) => `${n} زامبی در حالت بقا`, coins: 130, xp: 150 },
  { id: 'teamwin', ev: 'teamwin', n: [1, 2], text: (n) => `${n} برد در نبرد تیمی یا تسلط`, coins: 160, xp: 200 },
  { id: 'flags', ev: 'flag', n: [3, 5], text: (n) => `${n} پرچم در حالت تسلط بگیر`, coins: 140, xp: 170 },
  { id: 'streak', ev: 'streak', n: [2, 3], text: (n) => `${n} بار کیل‌استریک استفاده کن`, coins: 120, xp: 150 },
  { id: 'chain', ev: 'chain', n: [5, 7], best: true, text: (n) => `زنجیرهٔ ${n} حذف بدون مردن`, coins: 150, xp: 180 },
  { id: 'sndround', ev: 'sndround', n: [2, 3], text: (n) => `${n} راند جست‌وجو و نابودی ببر`, coins: 150, xp: 180 },
  { id: 'gglevel', ev: 'gglevel', n: [6, 10], text: (n) => `${n} بار در گان‌گیم سلاح بالا ببر`, coins: 120, xp: 150 },
]);
export const DAILY_COUNT = 3;
const fa = new Intl.NumberFormat('fa-IR', { useGrouping: false });

/** Local calendar day as YYYY-MM-DD. */
export function dayKey(date = new Date()) {
  const p = (v) => String(v).padStart(2, '0');
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}`;
}

function hash(str) { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
function rng(seed) { let s = seed || 1; return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) % 100000) / 100000; }; }

/** The day's challenges: [{ id, ev, need, text, coins, xp, best }]. */
export function dailyFor(key) {
  const r = rng(hash('rof-daily/' + key));
  const pool = DAILY_POOL.slice(), out = [];
  while (out.length < DAILY_COUNT && pool.length) {
    const c = pool.splice(Math.floor(r() * pool.length), 1)[0];
    const need = c.n[0] + Math.floor(r() * (c.n[1] - c.n[0] + 1));
    out.push({ id: c.id, ev: c.ev, need, best: !!c.best, text: c.text(fa.format(need)), coins: c.coins, xp: c.xp });
  }
  return out;
}

export class DailyChallenges {
  constructor(storage = null, now = () => new Date()) {
    this.storage = storage; this.now = now;
    this.load();
  }
  load() {
    let d = {};
    try { d = JSON.parse(this.storage?.getItem(DAILY_KEY) || '{}') || {}; } catch { d = {}; }
    this.day = typeof d.day === 'string' ? d.day : '';
    this.progress = d.progress && typeof d.progress === 'object' ? d.progress : {};
    this.done = d.done && typeof d.done === 'object' ? d.done : {};
    this.pendingXp = Number.isSafeInteger(d.pendingXp) && d.pendingXp >= 0 ? d.pendingXp : 0;
    this.lastEventSeq = Number.isSafeInteger(d.lastEventSeq) && d.lastEventSeq >= 0 ? d.lastEventSeq : 0;
    this.claimed = Object.fromEntries(Object.entries(d.claimed || {}).filter(([k,v]) => /^\d{4}-\d{2}-\d{2}\/[a-z]+$/.test(k) && v === true));
    // Legacy done challenges already paid coins; never infer/reissue old XP.
    for (const [id, done] of Object.entries(this.done)) if (done === true) this.claimed[`${this.day}/${id}`] = true;
    this.ensureToday();
  }
  save() { try { this.storage?.setItem(DAILY_KEY, JSON.stringify({ day: this.day, progress: this.progress, done: this.done, pendingXp: this.pendingXp, claimed: this.claimed, lastEventSeq: this.lastEventSeq })); } catch { /* optional */ } }
  /** Rolls over at local midnight. */
  ensureToday() {
    const k = dayKey(this.now());
    if (k !== this.day) { this.day = k; this.progress = {}; this.done = {}; this.save(); }
    this.list = dailyFor(this.day);
    return this.list;
  }
  /** Advance every challenge listening to `ev`. Returns the challenges this finished. */
  record(ev, amount = 1) {
    this.ensureToday();
    const finished = [];
    for (const c of this.list) {
      if (c.ev !== ev || this.done[c.id]) continue;
      const v = Math.max(0, Number(amount) || 0);
      this.progress[c.id] = c.best ? Math.max(this.progress[c.id] || 0, v) : (this.progress[c.id] || 0) + v;
      if (this.progress[c.id] >= c.need) { this.progress[c.id] = c.need; this.done[c.id] = true; finished.push(c); }
    }
    if (finished.length || this.list.some(c => c.ev === ev)) this.save();
    return finished;
  }
  status() { this.ensureToday(); return this.list.map(c => ({ ...c, have: Math.min(c.need, this.progress[c.id] || 0), done: !!this.done[c.id] })); }
}

/** DOM: the play page panel. */
export function renderDaily(root, daily, fmt = (n) => String(n)) {
  if (!root) return;
  const rows = daily.status().map(c => {
    const li = document.createElement('li'); li.className = c.done ? 'done' : '';
    li.innerHTML = '<span class="t"></span><span class="bar"><i></i></span><small></small><b></b>';
    li.querySelector('.t').textContent = (c.done ? '✓ ' : '') + c.text;
    li.querySelector('i').style.width = `${Math.round(c.have / c.need * 100)}%`;
    li.querySelector('small').textContent = c.done ? 'انجام شد' : `${fmt(c.have)} از ${fmt(c.need)}`;
    li.querySelector('b').textContent = `${fmt(c.coins)} ◈`;
    return li;
  });
  const h = document.createElement('p'); h.className = 'map-label'; h.textContent = 'چالش‌های امروز';
  const ul = document.createElement('ul'); ul.className = 'daily-list'; ul.append(...rows);
  const pending = document.createElement('p'); pending.className = 'daily-pending-xp';
  pending.textContent = `XP ذخیره‌شده برای پایان مسابقهٔ انفرادی بعدی: ${fmt(daily.pendingXp)}`;
  root.replaceChildren(h, ul, pending);
}
