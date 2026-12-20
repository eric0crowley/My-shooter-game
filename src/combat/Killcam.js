const FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
const fa = n => String(n).replace(/\d/g, d => FA_DIGITS[d]);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export const KILLCAM_SAMPLE_HZ = 20;
export const KILLCAM_DURATION_SEC = 3.5;
export const KILLCAM_SLOTS = Math.round(KILLCAM_SAMPLE_HZ * KILLCAM_DURATION_SEC); // 70 slots fixed memory

/**
 * Fixed-memory 20Hz circular ring buffer recording player & primary threat
 * kinematics with zero per-frame allocations during active gameplay.
 */
export class KillcamRingBuffer {
  constructor(capacity = KILLCAM_SLOTS, sampleHz = KILLCAM_SAMPLE_HZ) {
    this.capacity = Math.max(10, capacity | 0);
    this.sampleInterval = 1 / Math.max(5, sampleHz);
    this.slots = Array.from({ length: this.capacity }, () => ({
      time: 0,
      px: 0, py: 0, pz: 0, pyaw: 0, ppitch: 0,
      kx: 0, ky: 0, kz: 0, kyaw: 0,
      shotFlash: 0,
      weaponId: 'rifle',
    }));
    this.head = 0;
    this.count = 0;
    this.accum = 0;
  }

  reset() {
    this.head = 0;
    this.count = 0;
    this.accum = 0;
  }

  sample(dt, {
    time = 0,
    playerPos = null,
    playerYaw = 0,
    playerPitch = 0,
    killerPos = null,
    killerYaw = 0,
    shotFlash = 0,
    weaponId = 'rifle',
  } = {}) {
    if (!(dt > 0)) return false;
    this.accum += dt;
    if (this.accum < this.sampleInterval) return false;
    this.accum %= this.sampleInterval;

    const s = this.slots[this.head];
    s.time = Number(time) || 0;
    s.px = playerPos?.x || 0;
    s.py = playerPos?.y || 1.6;
    s.pz = playerPos?.z || 0;
    s.pyaw = playerYaw || 0;
    s.ppitch = playerPitch || 0;
    s.kx = killerPos?.x ?? s.px;
    s.ky = killerPos?.y ?? s.py;
    s.kz = killerPos?.z ?? s.pz;
    s.kyaw = killerYaw || 0;
    s.shotFlash = shotFlash > 0 ? 1 : 0;
    s.weaponId = weaponId || 'rifle';

    this.head = (this.head + 1) % this.capacity;
    if (this.count < this.capacity) this.count++;
    return true;
  }

  /** Freeze an ordered snapshot (oldest -> newest) for Killcam / POTM playback. */
  snapshot() {
    const n = this.count;
    if (!n) return [];
    const out = new Array(n);
    const start = this.count === this.capacity ? this.head : 0;
    for (let i = 0; i < n; i++) {
      const src = this.slots[(start + i) % this.capacity];
      out[i] = { ...src };
    }
    return out;
  }
}

export class KillcamRecorder {
  constructor(maxEntries = 16) {
    this.maxEntries = maxEntries;
    this.events = [];
  }

  reset() {
    this.events.length = 0;
  }

  record({
    killer = 'You',
    victim = 'Bot',
    weapon = 'Rifle',
    headshot = false,
    melee = false,
    distance = 0,
    chain = 1,
    points = 100,
    time = 0,
    killerPos = null,
    victimPos = null,
  } = {}) {
    const dist = Math.max(0, Math.round(Number(distance) || 0));
    const impactScore = points + (headshot ? 95 : 0) + (melee ? 85 : 0) + Math.max(0, chain - 1) * 110 + Math.min(90, dist * 1.5);
    this.events.push({
      killer: String(killer),
      victim: String(victim),
      weapon: String(weapon),
      headshot: !!headshot,
      melee: !!melee,
      distance: dist,
      chain: Math.max(1, chain | 0),
      points: points | 0,
      time: Number(time) || 0,
      impactScore,
      killerPos: killerPos ? { x: killerPos.x, y: killerPos.y, z: killerPos.z } : null,
      victimPos: victimPos ? { x: victimPos.x, y: victimPos.y, z: victimPos.z } : null,
    });
    if (this.events.length > this.maxEntries) this.events.shift();
  }

  selectPotm() {
    if (!this.events.length) return null;
    let best = this.events[0];
    for (let i = 1; i < this.events.length; i++) {
      if (this.events[i].impactScore > best.impactScore) best = this.events[i];
    }
    return best;
  }

  selectFinalKill() {
    return this.events.length ? this.events[this.events.length - 1] : null;
  }
}

export function renderPostMatchBreakdown({ stats, mmrUpdate = null, practice = false, potm = null, finalKill = null, lang = 'fa' } = {}) {
  const en = lang === 'en';
  const num = n => (en ? String(n) : fa(n));
  const you = stats?.you || { kills: 0, deaths: 0, headshots: 0, score: 0 };
  const kd = you.deaths > 0 ? (you.kills / you.deaths).toFixed(2) : Number(you.kills || 0).toFixed(2);
  const dmg = Math.round(stats?.damageDealt || 0);
  const shots = stats?.shots || 0;
  const hits = stats?.hits || 0;
  const melee = stats?.meleeKills || 0;
  const tacticals = stats?.tacticalUses || 0;

  let mmrHtml = '';
  if (!mmrUpdate && practice) {
    // Practice must never read as a ranked loss: say plainly that nothing moved.
    mmrHtml = '<div class="pm-rank-row pm-practice-row">'
      + `<span class="pm-rank-badge">◈ <b>${en ? 'Practice' : 'تمرین'}</b></span>`
      + `<span class="pm-rank-mmr">${en ? 'Ranked MMR unchanged' : 'رتبه تغییر نکرد'}</span></div>`;
  }
  if (mmrUpdate) {
    const sign = mmrUpdate.delta >= 0 ? '+' : '';
    const tierName = en ? mmrUpdate.tier.en : mmrUpdate.tier.fa;
    const promo = mmrUpdate.promoted
      ? `<em class="pm-promo">${en ? 'PROMOTED!' : 'ارتقا رتبه!'}</em>`
      : '';
    mmrHtml = `<div class="pm-rank-row" style="--rank-color:${mmrUpdate.tier.color}">`
      + `<span class="pm-rank-badge">${mmrUpdate.tier.glyph} <b>${esc(tierName)}</b></span>`
      + `<span class="pm-rank-mmr">${num(mmrUpdate.newMmr)} MMR <small class="${mmrUpdate.delta >= 0 ? 'up' : 'down'}">(${sign}${num(mmrUpdate.delta)})</small></span>`
      + `${promo}</div>`;
  }

  const clip = potm || finalKill;
  let killcamHtml = '';
  if (clip) {
    const label = potm ? (en ? 'PLAY OF THE MATCH' : 'بهترین لحظهٔ مسابقه') : (en ? 'FINAL KILLCAM' : 'بازپخش حذف پایانی');
    const tags = [
      clip.headshot ? (en ? 'HEADSHOT' : 'هدشات') : '',
      clip.melee ? (en ? 'MELEE' : 'ضربهٔ چاقو') : '',
      clip.chain >= 2 ? (en ? `${clip.chain}x MULTI` : `زنجیره ${num(clip.chain)}×`) : '',
      clip.distance > 0 ? `${num(clip.distance)}m` : '',
    ].filter(Boolean).map(t => `<i>${esc(t)}</i>`).join('');
    killcamHtml = `<div class="pm-killcam">`
      + `<div class="pm-kc-head"><span>🎬 ${label}</span><small>${esc(clip.weapon)}</small></div>`
      + `<div class="pm-kc-feed"><strong>${esc(clip.killer)}</strong><em>✕</em><span>${esc(clip.victim)}</span></div>`
      + `<div class="pm-kc-tags">${tags}</div>`
      + `<div class="pm-kc-bar"><span></span></div>`
      + `</div>`;
  }

  const metricsHtml = `<div class="pm-metrics">`
    + `<span><small>${en ? 'K/D' : 'نسبت K/D'}</small><strong>${kd}</strong></span>`
    + `<span><small>${en ? 'Damage' : 'آسیب'}</small><strong>${num(dmg)}</strong></span>`
    + `<span><small>${en ? 'Shots / Hits' : 'شلیک / اصابت'}</small><strong>${num(shots)} / ${num(hits)}</strong></span>`
    + `<span><small>${en ? 'Melee / Tac' : 'چاقو / تاکتیکی'}</small><strong>${num(melee)} / ${num(tacticals)}</strong></span>`
    + `</div>`;

  return `<div class="pm-breakdown">${mmrHtml}${metricsHtml}${killcamHtml}</div>`;
}
