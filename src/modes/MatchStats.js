// v1.6 full results (CODM-style scoreboard): per-player kills / deaths / score for team modes and S&D,
// the local player's accuracy and headshot rate, MVP and a persistent win streak. Pure (no DOM / three).

export const WIN_STREAK_KEY = 'rof-winstreak';
const FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
const fa = n => String(n).replace(/\d/g, d => FA_DIGITS[d]);

export class MatchStats {
  constructor() { this.reset(); }
  /** Actors use stable IDs. Strings remain supported only for unambiguous legacy names. */
  reset(roster = [], { youName = 'تو' } = {}) {
    this.rows = new Map();
    this.youName = youName;
    this.youRow = this.add({ id: 'local', name: youName }, 'ally', { you: true });
    const names = new Map([[youName, 1]]);
    for (const r of roster) if (r?.name) names.set(r.name, (names.get(r.name) || 0) + 1);
    roster.forEach((r, i) => {
      if (r?.name) this.add({ ...r, id: r.id ?? (names.get(r.name) > 1 ? `roster:${i}` : r.name) }, r.team === 'ally' ? 'ally' : 'enemy');
    });
    this.shots = 0; this.hits = 0; this.headHits = 0;
    this.damageDealt = 0; this.meleeKills = 0; this.tacticalUses = 0;
  }
  add(actor, team = 'enemy', { you = false } = {}) {
    const name = typeof actor === 'object' ? actor.name : actor;
    const id = typeof actor === 'object' ? (actor.id ?? name) : name;
    if (!name || name === '—' || id == null) return null;
    if (!this.rows.has(id)) this.rows.set(id, { id, name, team, you, kills: 0, deaths: 0, score: 0, headshots: 0 });
    return this.rows.get(id);
  }
  row(actor, team) {
    if (!actor || actor === '—') return null;
    if (typeof actor === 'object') {
      if (actor.id != null) return this.rows.get(actor.id) || this.add(actor, team ?? actor.team);
      return this.row(actor.name, team ?? actor.team);
    }
    const matches = [...this.rows.values()].filter(r => r.name === actor);
    // Never guess between two players just because their labels match.
    return matches.length > 1 ? null : matches[0] || this.add(actor, team);
  }
  get you() { return this.youRow; }
  shot() { this.shots++; }
  hit(headshot = false, damage = 0) {
    this.hits++;
    if (headshot) this.headHits++;
    if (damage > 0) this.damageDealt += Number(damage) || 0;
  }
  tacticalUsed() { this.tacticalUses++; }
  meleeKill() { this.meleeKills++; }
  /** A bot killed a bot (names as shown in the kill feed). */
  botKill(killer, victim, killerTeam = null) {
    const k = this.row(killer, killerTeam || undefined), v = this.row(victim, killerTeam ? (killerTeam === 'ally' ? 'enemy' : 'ally') : undefined);
    if (k && k !== v) { k.kills++; k.score += 100; }
    if (v) v.deaths++;
  }
  /** The local player killed `victim`; `points` = what the score keeper awarded. */
  playerKill(victim, { points = 100, headshot = false } = {}) {
    const y = this.you; y.kills++; y.score += points; if (headshot) y.headshots++;
    const v = this.row(victim, 'enemy'); if (v && v !== y) v.deaths++;
  }
  /** The local player died (killer name, or null for falls / explosions). */
  playerDied(killer = null) {
    this.you.deaths++;
    const k = this.row(killer, 'enemy'); if (k && k !== this.you) { k.kills++; k.score += 100; }
  }
  /** Shots that hit (pellets can exceed shots — clamped). */
  accuracy() { return this.shots ? Math.min(100, Math.round(100 * this.hits / this.shots)) : 0; }
  headshotRate() { return this.hits ? Math.min(100, Math.round(100 * this.headHits / this.hits)) : 0; }
  /** Rows of one team, best first (score, then kills, then fewer deaths). */
  table(team) {
    return [...this.rows.values()].filter(r => r.team === team)
      .sort((a, b) => b.score - a.score || b.kills - a.kills || a.deaths - b.deaths || (b.you ? 1 : 0) - (a.you ? 1 : 0));
  }
  /** MVP: most kills on the winning team (both teams on a draw / no result), fewer deaths breaks ties. */
  mvpRow(result = null) {
    const pool = [...this.rows.values()].filter(r => result === 'win' ? r.team === 'ally' : result === 'lose' ? r.team === 'enemy' : true);
    const best = pool.sort((a, b) => b.kills - a.kills || a.deaths - b.deaths || b.score - a.score)[0];
    return best && best.kills > 0 ? best : null;
  }
  mvp(result = null) { return this.mvpRow(result)?.name ?? null; }
}

/** Persistent win streak: a win adds one, a loss resets, a draw / modes without a result leave it. */
export function updateWinStreak(storage, result = null) {
  let s = { cur: 0, best: 0 };
  try { const v = JSON.parse(storage?.getItem(WIN_STREAK_KEY) || 'null'); if (v && Number.isFinite(v.cur) && Number.isFinite(v.best)) s = { cur: Math.max(0, v.cur | 0), best: Math.max(0, v.best | 0) }; } catch { /* corrupt */ }
  if (result === 'win') { s.cur++; s.best = Math.max(s.best, s.cur); } else if (result === 'lose') s.cur = 0;
  try { storage?.setItem(WIN_STREAK_KEY, JSON.stringify(s)); } catch { /* private mode */ }
  return s;
}

/** Scoreboard markup (strings escaped). labels: { ally, enemy, allyScore, enemyScore, k, d, score, mvp, you } */
export function boardHtml(stats, { result = null, lang = 'fa', allyScore = null, enemyScore = null } = {}) {
  const en = lang === 'en';
  const num = n => (en ? String(n) : fa(n));
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const mvp = stats.mvpRow(result);
  const team = (t) => {
    const rows = stats.table(t);
    const head = `<div class="board-head"><b>${t === 'ally' ? (en ? 'YOUR TEAM' : 'تیم شما') : (en ? 'ENEMY' : 'تیم دشمن')}</b>`
      + `${(t === 'ally' ? allyScore : enemyScore) != null ? `<strong>${num(t === 'ally' ? allyScore : enemyScore)}</strong>` : ''}`
      + `<span>${en ? 'K' : 'حذف'}</span><span>${en ? 'D' : 'مرگ'}</span><span>${en ? 'Score' : 'امتیاز'}</span></div>`;
    const body = rows.map((r, i) => `<div class="board-row${r.you ? ' you' : ''}${r === mvp ? ' mvp' : ''}">`
      + `<i>${num(i + 1)}</i><b>${esc(r.you ? (en ? 'You' : 'تو') : r.name)}${r === mvp ? '<em>MVP</em>' : ''}</b>`
      + `<span>${num(r.kills)}</span><span>${num(r.deaths)}</span><span>${num(r.score)}</span></div>`).join('');
    return `<div class="board-team ${t}">${head}${body}</div>`;
  };
  return team('ally') + team('enemy');
}
