// v1.4 killstreaks + skill cards (roadmap §9). Pure logic; the menu renderer
// at the bottom only touches the DOM when it is called.
//
// • Killstreaks are earned by kills in one life (the S&D / zombie modes do
//   not use them). Earned rewards wait in a queue until the player taps the
//   streak button, and survive death (like CoD).
// • A skill card is one passive bonus for the non-zombie modes; it reuses the
//   zombie perk modifiers at one stack.

export const STREAKS_KEY = 'rof-streaks-v1';

export const KILLSTREAKS = Object.freeze([
  { id: 'resupply', kills: 2, icon: '✚', name: 'تدارکات', text: 'پر شدن مهمات، نارنجک و سلامتی' },
  { id: 'uav', kills: 3, icon: '◉', name: 'پهپاد شناسایی', text: 'همهٔ دشمن‌ها ۲۵ ثانیه روی رادار', duration: 25 },
  { id: 'airstrike', kills: 5, icon: '✈', name: 'حملهٔ هوایی', text: 'پنج انفجار در خطی که نشانه گرفته‌ای' },
  { id: 'barrage', kills: 7, icon: '☄', name: 'آتش توپخانه', text: 'گلوله‌باران سه دشمن (بدون نشانه‌گیری)' },
]);
export const MAX_STREAKS = 3;

export const SKILL_CARDS = Object.freeze([
  { id: 'hands', icon: '↻', name: 'دست فرز', text: 'خشاب‌گذاری ۲۰٪ سریع‌تر', perk: 'hands' },
  { id: 'legs', icon: '»', name: 'پای سبک', text: '+۸٪ سرعت حرکت', perk: 'legs' },
  { id: 'tough', icon: '✚', name: 'پوست کلفت', text: '+۲۵ حداکثر سلامتی', perk: 'tough' },
  { id: 'recover', icon: '♥', name: 'نفس دوباره', text: 'بازیابی سلامتی زودتر شروع می‌شود', perk: 'recover' },
]);

export const STREAK_MODES = ['training', 'tdm', 'dom', 'hp'];
export const usesStreaks = (mode) => STREAK_MODES.includes(mode);
export const usesSkillCard = (mode) => mode !== 'zombie';
export function shouldShowEnemyOnRadar(enemy, uavActive) {
  return Boolean(uavActive && enemy && enemy.alive && enemy.team !== 'ally');
}

export function defaultStreakPrefs() { return { streaks: ['resupply', 'uav', 'airstrike'], skill: 'hands' }; }

export function normalizeStreakPrefs(data = {}) {
  const ids = new Set(KILLSTREAKS.map(s => s.id));
  let streaks = Array.isArray(data.streaks) ? [...new Set(data.streaks.filter(id => ids.has(id)))].slice(0, MAX_STREAKS) : null;
  if (!streaks || !streaks.length) streaks = defaultStreakPrefs().streaks;
  const skill = SKILL_CARDS.some(c => c.id === data.skill) ? data.skill : defaultStreakPrefs().skill;
  return { streaks: sortStreaks(streaks), skill };
}
export const sortStreaks = (ids) => ids.slice().sort((a, b) => getStreak(a).kills - getStreak(b).kills);
export const getStreak = (id) => KILLSTREAKS.find(s => s.id === id) || null;
export const getSkill = (id) => SKILL_CARDS.find(c => c.id === id) || null;

export function loadStreakPrefs(storage) {
  try { return normalizeStreakPrefs(JSON.parse(storage?.getItem(STREAKS_KEY) || '{}')); } catch { return defaultStreakPrefs(); }
}
export function saveStreakPrefs(storage, prefs) {
  try { storage?.setItem(STREAKS_KEY, JSON.stringify(normalizeStreakPrefs(prefs))); return true; } catch { return false; }
}

/** Toggle a streak in the selection, keeping 1..MAX_STREAKS (a full selection drops the oldest pick). */
export function toggleStreak(prefs, id) {
  if (!getStreak(id)) return prefs;
  let list = prefs.streaks.slice();
  if (list.includes(id)) { if (list.length > 1) list = list.filter(x => x !== id); }
  else { list.push(id); if (list.length > MAX_STREAKS) list.splice(list.findIndex(x => x !== id), 1); } // full: drop the cheapest pick
  return normalizeStreakPrefs({ ...prefs, streaks: list });
}

/** Skill card → zombie-perk stacks it grants. */
export function skillPerks(skillId) { const c = getSkill(skillId); return c ? { [c.perk]: 1 } : {}; }

export class StreakTracker {
  constructor(selected = defaultStreakPrefs().streaks) { this.setSelected(selected); this.reset(); }
  setSelected(ids) { this.selected = sortStreaks(ids.filter(getStreak)); }
  reset() { this.ready = []; this.used = 0; }
  /** Call after a kill with the life streak; returns the streaks earned by this kill. */
  onKill(lifeStreak) {
    const earned = [];
    for (const id of this.selected) {
      if (getStreak(id).kills === lifeStreak && !this.ready.includes(id)) { this.ready.push(id); earned.push(id); }
    }
    return earned;
  }
  /** Next reward the button would use (the oldest earned). */
  get next() { return this.ready[0] || null; }
  use() { const id = this.ready.shift() || null; if (id) this.used++; return id; }
  /** Progress to the next selected streak for the HUD: { id, have, need } or null. */
  progress(lifeStreak) {
    const s = this.selected.map(getStreak).find(x => x.kills > lifeStreak);
    return s ? { id: s.id, have: lifeStreak, need: s.kills } : null;
  }
}

/** Airstrike pattern: `n` impact points along the aim direction centred on the target. */
export function airstrikePoints(target, yaw, n = 5, spacing = 3.2) {
  const dx = -Math.sin(yaw), dz = -Math.cos(yaw), out = [];
  for (let i = 0; i < n; i++) { const k = (i - (n - 1) / 2) * spacing; out.push({ x: target.x + dx * k, z: target.z + dz * k }); }
  return out;
}

/** DOM: render the skill-card + killstreak pickers into `root`. */
export function renderStreakMenu(root, prefs, onChange, fmt = (n) => String(n)) {
  if (!root) return;
  const card = (item, on, extra) => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'streak-card' + (on ? ' on' : ''); b.setAttribute('aria-pressed', String(on));
    b.innerHTML = '<i></i><strong></strong><small></small>' + (extra ? '<em></em>' : '');
    b.querySelector('i').textContent = item.icon; b.querySelector('strong').textContent = item.name; b.querySelector('small').textContent = item.text;
    if (extra) b.querySelector('em').textContent = extra;
    return b;
  };
  const skills = SKILL_CARDS.map(c => { const b = card(c, prefs.skill === c.id); b.addEventListener('click', () => onChange({ ...prefs, skill: c.id })); return b; });
  const streaks = KILLSTREAKS.map(s => { const b = card(s, prefs.streaks.includes(s.id), `${fmt(s.kills)} حذف`); b.addEventListener('click', () => onChange(toggleStreak(prefs, s.id))); return b; });
  const h = (t) => { const p = document.createElement('p'); p.className = 'loadout-label'; p.textContent = t; return p; };
  const row = (list) => { const d = document.createElement('div'); d.className = 'streak-row'; d.append(...list); return d; };
  root.replaceChildren(h('کارت مهارت (یکی)'), row(skills), h(`کیل‌استریک (${fmt(MAX_STREAKS)} تا)`), row(streaks));
}
