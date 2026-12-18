// Arcade-style combat feedback: points, multi-kills, killstreaks, kill feed,
// wave banners and a per-mode best score. Scoring is pure (testable); the
// DOM part only renders what ScoreKeeper decides.
const fa = new Intl.NumberFormat('fa-IR', { useGrouping: false, maximumFractionDigits: 0 });
export const BEST_KEY = 'rage-of-fight-best-v1';

export const KILL_POINTS = { bot: 100, walker: 100, stalker: 150, breaker: 300 };
export const VICTIM_NAMES = { bot: 'سرباز', walker: 'زامبی', stalker: 'زامبی دونده', breaker: 'زامبی غول‌پیکر' };
const CHAIN_NAMES = { 2: 'دوبل کیل', 3: 'تریپل کیل', 4: 'کوادرو کیل' };
const STREAK_NAMES = { 5: 'پنج حذف بی‌وقفه', 10: 'ده حذف · توقف‌ناپذیر', 15: 'پانزده حذف · بی‌رحم', 25: 'بیست‌وپنج حذف · افسانه' };
export const CHAIN_WINDOW = 4;

export class ScoreKeeper {
  constructor() { this.reset(); }
  reset() {
    this.score = 0; this.kills = 0; this.headshots = 0;
    this.streak = 0; this.bestStreak = 0; this.chain = 0; this.lastKillTime = -Infinity;
  }
  kill({ time = 0, victim = 'walker', headshot = false, explosion = false } = {}) {
    const bonuses = [];
    let points = KILL_POINTS[victim] ?? 100;
    if (headshot) { points += 50; bonuses.push({ label: 'هدشات', points: 50 }); this.headshots++; }
    if (explosion) { points += 25; bonuses.push({ label: 'انفجار', points: 25 }); }
    this.chain = time - this.lastKillTime <= CHAIN_WINDOW ? this.chain + 1 : 1;
    this.lastKillTime = time;
    let chainName = null;
    if (this.chain >= 2) {
      const bonus = 50 * (this.chain - 1);
      chainName = CHAIN_NAMES[this.chain] || 'مولتی کیل';
      points += bonus; bonuses.push({ label: chainName, points: bonus });
    }
    this.streak++; this.kills++;
    this.bestStreak = Math.max(this.bestStreak, this.streak);
    const streakName = STREAK_NAMES[this.streak] || null;
    if (streakName) { points += 100; bonuses.push({ label: 'زنجیرهٔ حذف', points: 100 }); }
    this.score += points;
    return { points, bonuses, chainName, streakName, victimName: VICTIM_NAMES[victim] || VICTIM_NAMES.walker };
  }
  died() { this.streak = 0; this.chain = 0; }
}

export function loadBest(storage, mode) {
  try { const v = JSON.parse(storage?.getItem(BEST_KEY) || '{}')[mode]; return Number.isFinite(v) && v > 0 ? Math.floor(v) : 0; }
  catch { return 0; }
}
export function saveBest(storage, mode, score) {
  try {
    const all = JSON.parse(storage?.getItem(BEST_KEY) || '{}');
    if (!(score > (all[mode] || 0))) return false;
    all[mode] = Math.floor(score); storage?.setItem(BEST_KEY, JSON.stringify(all)); return true;
  } catch { return false; }
}

export class CombatFeedView {
  constructor(root = document.body) {
    this.feed = root.querySelector('#kill-feed');
    this.popup = root.querySelector('#score-popup');
    this.banner = root.querySelector('#center-banner');
    this.scoreEl = root.querySelector('#points-value');
    this.timers = new Set();
  }
  later(fn, ms) { const t = setTimeout(() => { this.timers.delete(t); fn(); }, ms); this.timers.add(t); }
  clear() {
    for (const t of this.timers) clearTimeout(t);
    this.timers.clear();
    clearTimeout(this.bannerTimer);
    clearTimeout(this.burstTimer);
    this.burstCount = this.burstPoints = 0;
    this.feed?.replaceChildren();
    if (this.popup) this.popup.replaceChildren();
    if (this.banner) this.banner.className = '';
    this.setScore(0);
  }
  setScore(v) { if (this.scoreEl) this.scoreEl.textContent = fa.format(v); }
  kill(result, weaponName, { headshot = false, explosion = false } = {}) {
    if (this.feed) {
      const row = document.createElement('div');
      row.className = 'feed-row' + (headshot ? ' headshot' : '');
      const you = document.createElement('b'); you.textContent = 'شما';
      const gun = document.createElement('span'); gun.className = 'feed-weapon'; gun.textContent = explosion ? 'انفجار' : weaponName;
      const icon = document.createElement('i'); icon.textContent = headshot ? '◎' : explosion ? '✹' : '▸';
      const victim = document.createElement('em'); victim.textContent = result.victimName;
      row.append(you, gun, icon, victim);
      this.feed.prepend(row);
      while (this.feed.children.length > 5) this.feed.lastChild.remove();
      this.later(() => row.classList.add('fade'), 3800);
      this.later(() => row.remove(), 4400);
    }
    if (this.popup) {
      // Keep simultaneous eliminations readable without stacking popups over the aim point.
      // The scorekeeper breaks the chain on death, even within this display window.
      if (!result.chainName || !this.burstCount) {
        this.burstCount = this.burstPoints = 0;
      }
      this.burstCount++;
      this.burstPoints += result.points;
      clearTimeout(this.burstTimer);
      const box = document.createElement('div');
      box.className = 'pop';
      const main = document.createElement('strong'); main.textContent = `+${fa.format(this.burstPoints)}`;
      box.append(main);
      if (this.burstCount > 1) {
        box.classList.add('burst');
        const count = document.createElement('small');
        count.textContent = `${fa.format(this.burstCount)} حذف پیاپی`;
        box.append(count);
      }
      for (const b of result.bonuses) {
        if (this.burstCount > 1 && b.label === result.chainName) continue;
        const s = document.createElement('small'); s.textContent = `${b.label} +${fa.format(b.points)}`; box.append(s);
      }
      this.popup.replaceChildren(box);
      this.burstTimer = setTimeout(() => {
        this.burstCount = this.burstPoints = 0;
        box.classList.add('fade');
      }, 1100);
    }
    if (result.streakName) this.showBanner(result.streakName, 'زنجیرهٔ حذف', 'streak');
    else if (result.chainName && result.chainName !== 'دوبل کیل') this.showBanner(result.chainName, '', 'chain');
  }
  teammateKill(enemy) {
    if (!this.feed) return;
    const row = document.createElement('div'); row.className = 'feed-row mate';
    const who = document.createElement('b'); who.textContent = 'هم‌تیمی';
    const icon = document.createElement('i'); icon.textContent = '▸';
    const victim = document.createElement('em'); victim.textContent = VICTIM_NAMES[enemy?.kind === 'bot' ? 'bot' : (enemy?.role || 'walker')] || '';
    row.append(who, icon, victim);
    this.feed.prepend(row);
    while (this.feed.children.length > 5) this.feed.lastChild.remove();
    this.later(() => row.classList.add('fade'), 3800);
    this.later(() => row.remove(), 4400);
  }
  teammateDown(name = 'هم‌تیمی') {
    if (!this.feed) return;
    const row = document.createElement('div'); row.className = 'feed-row mate-down';
    const who = document.createElement('b'); who.textContent = name || 'هم‌تیمی';
    const icon = document.createElement('i'); icon.textContent = '✕';
    const status = document.createElement('em'); status.textContent = 'زمین خورد';
    row.append(who, icon, status);
    this.feed.prepend(row);
    while (this.feed.children.length > 5) this.feed.lastChild.remove();
    this.later(() => row.classList.add('fade'), 3800);
    this.later(() => row.remove(), 4400);
  }
  /** v1.3 S&D: a kill the player did not make. killerAlly colours the killer blue, otherwise red. */
  botKill(killer, victim, { killerAlly = false, explosion = false } = {}) {
    if (!this.feed) return;
    const row = document.createElement('div'); row.className = 'feed-row ' + (killerAlly ? 'mate' : 'foe');
    const who = document.createElement('b'); who.textContent = killer || '';
    const icon = document.createElement('i'); icon.textContent = explosion ? '✹' : '▸';
    const v = document.createElement('em'); v.textContent = victim || '';
    row.append(who, icon, v);
    this.feed.prepend(row);
    while (this.feed.children.length > 5) this.feed.lastChild.remove();
    this.later(() => row.classList.add('fade'), 3800);
    this.later(() => row.remove(), 4400);
  }
  /** AAA-P1-6: bilingual tactical radio callout line in #kill-feed. */
  callout(text, kind = 'info') {
    if (!this.feed || !text) return;
    const row = document.createElement('div');
    row.className = `feed-row callout callout-${kind}`;
    const icon = document.createElement('i'); icon.textContent = '◉';
    const msg = document.createElement('em'); msg.textContent = text;
    row.append(icon, msg);
    this.feed.prepend(row);
    while (this.feed.children.length > 5) this.feed.lastChild.remove();
    this.later(() => row.classList.add('fade'), 2100);
    this.later(() => row.remove(), 2600);
  }
  showBanner(title, sub = '', kind = 'wave') {
    if (!this.banner) return;
    this.banner.replaceChildren();
    const h = document.createElement('strong'); h.textContent = title;
    this.banner.append(h);
    if (sub) { const s = document.createElement('small'); s.textContent = sub; this.banner.append(s); }
    this.banner.className = `show ${kind}`;
    clearTimeout(this.bannerTimer);
    this.bannerTimer = setTimeout(() => { this.banner.className = ''; }, 2200);
  }
}
