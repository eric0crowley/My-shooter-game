// v1.3 player card: name, avatar, frame (unlocked by level), level from XP and
// career stats. Pure data helpers + a small DOM controller for the menu.

import { DEFAULT_MMR, normalizeMmr, rankTierForMmr, computeMmrUpdate } from './SeasonalRank.js';

export const PROFILE_KEY = 'rof-profile-v1';
export const AVATARS = [
  { id: 'star', glyph: '★', bg: ['#ffcf6b', '#c4701f'] },
  { id: 'skull', glyph: '☠', bg: ['#d9dde2', '#5b636c'] },
  { id: 'blade', glyph: '⚔', bg: ['#9fd7ff', '#2a6fa8'] },
  { id: 'eagle', glyph: '✦', bg: ['#ffe58a', '#9b6b12'] },
  { id: 'flame', glyph: '✹', bg: ['#ff9a5a', '#a8281c'] },
  { id: 'scope', glyph: '◎', bg: ['#8ff0c0', '#1d7a55'] },
  { id: 'bio', glyph: '☣', bg: ['#c9ff6b', '#4f7a12'] },
  { id: 'crown', glyph: '♛', bg: ['#e4b3ff', '#6a2fa0'] },
];
export const FRAMES = [
  { id: 'none', name: 'ساده', level: 1, color: 'rgba(255,255,255,.25)' },
  { id: 'bronze', name: 'برنزی', level: 3, color: '#c98a4b' },
  { id: 'silver', name: 'نقره‌ای', level: 6, color: '#d6dde4' },
  { id: 'gold', name: 'طلایی', level: 10, color: '#ffcf55' },
  { id: 'diamond', name: 'الماس', level: 15, color: '#7fe8ff' },
  { id: 'mythic', name: 'اسطوره‌ای', level: 25, color: '#ff3b4a' },
];
export const MAX_LEVEL = 50;
export const XP_CURVE_VERSION = 2;
const faNum = new Intl.NumberFormat('fa-IR', { useGrouping: true, maximumFractionDigits: 0 });

/** Legacy v1.3 curve kept only so existing saves migrate without losing levels. */
export const legacyXpForLevel = (n) => 300 + 100 * n;
/** XP needed to go from level n to n+1 (v1.9.27 rebalance: ~6 won matches to Lv 5). */
export const xpForLevel = (n) => 750 + 300 * n + 20 * n * n;

function levelProgress(xp, curveFn) {
  let level = 1, rest = Math.max(0, Math.floor(Number(xp) || 0));
  while (level < MAX_LEVEL && rest >= curveFn(level)) { rest -= curveFn(level); level++; }
  const need = level >= MAX_LEVEL ? 0 : curveFn(level);
  return { level, into: rest, need, progress: need ? rest / need : 1 };
}
function totalXpAtLevel(targetLevel, curveFn) {
  let total = 0;
  for (let lv = 1; lv < targetLevel; lv++) total += curveFn(lv);
  return total;
}
/** Grandfather legacy v1 XP onto the new curve so existing players never drop a level. */
export function migrateLegacyXp(legacyXp) {
  const clean = Math.max(0, Math.floor(Number(legacyXp) || 0));
  if (clean === 0) return 0;
  const old = levelProgress(clean, legacyXpForLevel);
  const base = totalXpAtLevel(old.level, xpForLevel);
  if (old.level >= MAX_LEVEL) return base;
  return base + Math.round(old.progress * xpForLevel(old.level));
}
/** { level, into, need, progress } for a total XP amount. */
export function levelFromXp(xp) { return levelProgress(xp, xpForLevel); }
/** XP for one match: score plus bonuses for kills, headshots and a win. */
export function matchXp({ score = 0, kills = 0, headshots = 0, won = false, bonus = 0 } = {}) {
  return Math.max(0, Math.round(score * .5 + kills * 20 + headshots * 10 + (won ? 150 : 0) + 25 + (Number(bonus) || 0))); // bonus: v1.4 daily challenges
}

const STAT_KEYS = ['matches', 'kills', 'headshots', 'wins', 'bestScore', 'xp'];
export function normalizeProfile(d = {}) {
  const stats = {};
  for (const k of STAT_KEYS) { const v = Math.floor(Number(d.stats?.[k])); stats[k] = Number.isFinite(v) && v > 0 ? v : 0; }
  stats.mmr = normalizeMmr(d.stats?.mmr ?? DEFAULT_MMR);
  if (d.curve !== XP_CURVE_VERSION && stats.xp > 0) stats.xp = migrateLegacyXp(stats.xp);
  const name = String(d.name ?? '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 14) || 'اپراتور';
  const avatar = AVATARS.some(a => a.id === d.avatar) ? d.avatar : 'star';
  const { level } = levelFromXp(stats.xp);
  const fr = FRAMES.find(f => f.id === d.frame);
  const frame = fr && fr.level <= level ? fr.id : 'none';
  return { name, avatar, frame, stats, curve: XP_CURVE_VERSION };
}
/** Adds one finished match; returns { profile, gained, levelUp, mmrUpdate }. */
export function recordMatch(profile, match) {
  const p = normalizeProfile(profile), before = levelFromXp(p.stats.xp).level;
  const gained = matchXp(match);
  p.stats.matches++; p.stats.kills += match.kills | 0; p.stats.headshots += match.headshots | 0;
  if (match.won) p.stats.wins++;
  p.stats.bestScore = Math.max(p.stats.bestScore, match.score | 0);
  p.stats.xp += gained;
  const mmrUpdate = match.ranked === false ? null : computeMmrUpdate(p.stats.mmr, match);
  if (mmrUpdate) p.stats.mmr = mmrUpdate.newMmr;
  const after = levelFromXp(p.stats.xp).level;
  return { profile: p, gained, levelUp: after > before ? after : 0, mmrUpdate };
}
export function loadProfile(storage) {
  try { return normalizeProfile(JSON.parse(storage?.getItem(PROFILE_KEY) || '{}')); } catch { return normalizeProfile(); }
}
export function saveProfile(storage, p) {
  try { storage?.setItem(PROFILE_KEY, JSON.stringify(normalizeProfile(p))); return true; } catch { return false; }
}
export const avatarOf = (p) => AVATARS.find(a => a.id === p.avatar) || AVATARS[0];
export const frameOf = (p) => FRAMES.find(f => f.id === p.frame) || FRAMES[0];

/** Menu controller: the top-bar chip + the #player-card dialog. */
export class PlayerCardUI {
  constructor({ storage, chip, dialog }) {
    this.storage = storage; this.chip = chip; this.dialog = dialog;
    this.profile = loadProfile(storage);
    chip?.addEventListener('click', () => this.open());
    dialog?.querySelector('[data-card-close]')?.addEventListener('click', () => this.close());
    dialog?.addEventListener('click', (e) => { if (e.target === dialog) this.close(); });
    this.nameInput = dialog?.querySelector('#card-name');
    this.nameInput?.addEventListener('change', () => { this.profile.name = this.nameInput.value; this.save(); });
    this.render();
  }
  save() { this.profile = normalizeProfile(this.profile); saveProfile(this.storage, this.profile); this.render(); }
  record(match) {
    const r = recordMatch(this.profile, match);
    this.profile = r.profile; saveProfile(this.storage, this.profile); this.render();
    return r;
  }
  open() { if (!this.dialog) return; this.render(); this.dialog.hidden = false; }
  close() { if (this.dialog) this.dialog.hidden = true; }
  paintAvatar(el, p = this.profile) {
    const a = avatarOf(p), f = frameOf(p);
    el.textContent = a.glyph;
    el.style.background = `linear-gradient(135deg, ${a.bg[0]}, ${a.bg[1]})`;
    el.style.setProperty('--frame', f.color);
    el.dataset.frame = f.id;
  }
  render() {
    const p = this.profile, lv = levelFromXp(p.stats.xp);
    if (this.chip) {
      const av = this.chip.querySelector('.player-rank'); if (av) this.paintAvatar(av);
      const nm = this.chip.querySelector('[data-player-name]'); if (nm) nm.textContent = p.name;
      const sub = this.chip.querySelector('[data-player-level]'); if (sub) sub.textContent = `سطح ${faNum.format(lv.level)}`;
      const bar = this.chip.querySelector('.player-xp i'); if (bar) bar.style.width = `${Math.round(lv.progress * 100)}%`;
    }
    const d = this.dialog; if (!d) return;
    this.paintAvatar(d.querySelector('.card-avatar'));
    if (this.nameInput && document.activeElement !== this.nameInput) this.nameInput.value = p.name;
    d.querySelector('[data-card-level]').textContent = `سطح ${faNum.format(lv.level)}`;
    d.querySelector('[data-card-xp]').textContent = lv.need ? `${faNum.format(lv.into)} / ${faNum.format(lv.need)} XP` : 'بیشترین سطح';
    d.querySelector('.card-xp i').style.width = `${Math.round(lv.progress * 100)}%`;
    const s = p.stats, kd = s.matches ? s.kills / s.matches : 0;
    const tier = rankTierForMmr(s.mmr);
    d.querySelector('.card-stats').innerHTML = [
      ['رتبه فصلی', `${tier.glyph} ${tier.fa} (${faNum.format(normalizeMmr(s.mmr))})`],
      ['بازی', s.matches], ['حذف', s.kills], ['هدشات', s.headshots], ['پیروزی', s.wins], ['رکورد امتیاز', s.bestScore],
      ['حذف در هر بازی', kd.toFixed(1)],
    ].map(([k, v]) => `<span><small>${k}</small><strong>${typeof v === 'number' ? faNum.format(v) : typeof v === 'string' && !/^\d+(\.\d+)?$/.test(v) ? v : new Intl.NumberFormat('fa-IR', { maximumFractionDigits: 1 }).format(Number(v))}</strong></span>`).join('');
    const avs = d.querySelector('.card-avatars'); avs.innerHTML = '';
    for (const a of AVATARS) {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'card-pick' + (a.id === p.avatar ? ' on' : '');
      b.textContent = a.glyph; b.style.background = `linear-gradient(135deg, ${a.bg[0]}, ${a.bg[1]})`; b.setAttribute('aria-label', a.id);
      b.addEventListener('click', () => { this.profile.avatar = a.id; this.save(); });
      avs.appendChild(b);
    }
    const frs = d.querySelector('.card-frames'); frs.innerHTML = '';
    for (const f of FRAMES) {
      const locked = f.level > lv.level;
      const b = document.createElement('button'); b.type = 'button'; b.className = 'card-frame' + (f.id === p.frame ? ' on' : '') + (locked ? ' locked' : '');
      b.style.setProperty('--frame', f.color); b.disabled = locked;
      b.innerHTML = `<i></i><small>${f.name}</small>${locked ? `<em>سطح ${faNum.format(f.level)}</em>` : ''}`;
      b.addEventListener('click', () => { this.profile.frame = f.id; this.save(); });
      frs.appendChild(b);
    }
  }
}
