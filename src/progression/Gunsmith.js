// v1.2 Gunsmith (roadmap §8, CODM + Zula ideas). Pure data and rules, unit-tested:
//  • 9 attachment slots, at most 5 attachments at once;
//  • every attachment has a pro AND a con (stat multipliers);
//  • attachments unlock with weapon level (kills with that weapon model);
//  • builds are per weapon model; named presets + a share code.
// The Weapon applies `buildStats()`; the view model shows simple attachment
// meshes (GunsmithView.js). Skins never change stats; attachments do.

export const GUNSMITH_KEY = 'rof-gunsmith-v1';
export const MAX_ATTACHMENTS = 5;
export const MAX_PRESETS = 6;
export const WEAPON_LEVEL_KILLS = [0, 5, 15, 30, 50]; // kills for level 1..5

export const GS_SLOTS = [
  { id: 'optic', name: 'دوربین' },
  { id: 'laser', name: 'لیزر' },
  { id: 'muzzle', name: 'دهانه' },
  { id: 'barrel', name: 'لوله' },
  { id: 'underbarrel', name: 'زیر لوله' },
  { id: 'ammo', name: 'خشاب' },
  { id: 'reargrip', name: 'دستهٔ عقب' },
  { id: 'stock', name: 'قنداق' },
  { id: 'perk', name: 'مهارت' },
];

// fx: damage, fireRate (rpm ×), spread (×, lower = more accurate), range (falloff ×),
// recoil (×), mobility (move speed ×), ads (aim time ×, lower = faster), mag (×),
// reload (time ×), hip (hip-fire spread ×). `for`: weapon slots it fits (default all).
export const ATTACHMENTS = [
  { id: 'reddot', slot: 'optic', name: 'رد دات', level: 1, for: ['rifle', 'pistol', 'shotgun'], fx: { ads: 1.04, spread: .95 }, optic: { fov: 52, reticle: 'dot', color: '#ff3b3b' } },
  { id: 'holo', slot: 'optic', name: 'هولوگرافیک', level: 2, for: ['rifle', 'shotgun'], fx: { ads: 1.08, spread: .92 }, optic: { fov: 46, reticle: 'holo', color: '#ff5a3a' } },
  { id: 'acog', slot: 'optic', name: 'ACOG', level: 4, for: ['rifle'], fx: { ads: 1.25, spread: .85, mobility: .97 }, optic: { fov: 28, reticle: 'acog', color: '#ffb43a' } },
  { id: 'laser', slot: 'laser', name: 'لیزر تاکتیکی', level: 2, fx: { hip: .78, ads: 1.03 }, laser: '#ff2a2a' },
  { id: 'laser2', slot: 'laser', name: 'لیزر سبز قدرتی', level: 4, fx: { hip: .66, ads: 1.02, mobility: .98 }, laser: '#3bff5a' },
  { id: 'suppressor', slot: 'muzzle', name: 'صداخفه‌کن', level: 1, fx: { range: 1.1, ads: 1.08 }, quiet: true },
  { id: 'compensator', slot: 'muzzle', name: 'جبران‌گر', level: 2, for: ['rifle', 'pistol', 'sniper'], fx: { recoil: .85, spread: 1.05 } },
  { id: 'flashhider', slot: 'muzzle', name: 'سرشعله‌خفه‌کن', level: 3, fx: { recoil: .93, range: .97 }, noFlash: true },
  { id: 'longbarrel', slot: 'barrel', name: 'لولهٔ بلند', level: 2, fx: { range: 1.25, spread: .92, mobility: .95, ads: 1.08 } },
  { id: 'shortbarrel', slot: 'barrel', name: 'لولهٔ کوتاه', level: 3, fx: { mobility: 1.05, ads: .9, range: .85 } },
  { id: 'vgrip', slot: 'underbarrel', name: 'دستهٔ عمودی', level: 1, for: ['rifle', 'shotgun', 'sniper'], fx: { recoil: .88, ads: 1.06 } },
  { id: 'agrip', slot: 'underbarrel', name: 'دستهٔ زاویه‌دار', level: 3, for: ['rifle', 'shotgun', 'sniper'], fx: { ads: .9, recoil: .95, spread: 1.03 } },
  { id: 'extmag', slot: 'ammo', name: 'خشاب بلند', level: 2, fx: { mag: 1.5, reload: 1.15, ads: 1.05, mobility: .98 } },
  { id: 'fastmag', slot: 'ammo', name: 'خشاب سریع', level: 3, fx: { reload: .75, mag: .85 } },
  { id: 'stipple', slot: 'reargrip', name: 'دستهٔ زبر', level: 1, fx: { recoil: .95, ads: 1.03 } },
  { id: 'quickgrip', slot: 'reargrip', name: 'دستهٔ سبک', level: 4, fx: { ads: .92, recoil: 1.05 } },
  { id: 'lightstock', slot: 'stock', name: 'قنداق سبک', level: 2, for: ['rifle', 'shotgun', 'sniper'], fx: { mobility: 1.06, recoil: 1.08 } },
  { id: 'heavystock', slot: 'stock', name: 'قنداق سنگین', level: 3, for: ['rifle', 'shotgun', 'sniper'], fx: { recoil: .85, mobility: .95 } },
  { id: 'nostock', slot: 'stock', name: 'بدون قنداق', level: 5, for: ['rifle', 'shotgun'], fx: { mobility: 1.1, ads: .85, recoil: 1.2 } },
  { id: 'sleight', slot: 'perk', name: 'دست‌چالاک', level: 2, fx: { reload: .85 } },
  { id: 'fmj', slot: 'perk', name: 'گلولهٔ زره‌شکن', level: 3, fx: { damage: 1.06, fireRate: .97 } },
  { id: 'rapid', slot: 'perk', name: 'ماشهٔ سبک', level: 4, for: ['rifle', 'pistol'], fx: { fireRate: 1.08, recoil: 1.06 } },
];

const faN = new Intl.NumberFormat('fa-IR', { maximumFractionDigits: 1 });
const FX_LABEL = {
  damage: ['آسیب', 1], fireRate: ['سرعت شلیک', 1], spread: ['دقت', -1], range: ['برد', 1], recoil: ['کنترل لگد', -1],
  mobility: ['تحرک', 1], ads: ['سرعت نشانه‌گیری', -1], mag: ['خشاب', 1], reload: ['سرعت خشاب‌گذاری', -1], hip: ['دقت بدون نشانه', -1],
};

export const getAttachment = (id) => ATTACHMENTS.find(a => a.id === id) || null;
export const fits = (att, weaponSlot) => !!att && (!att.for || att.for.includes(weaponSlot));

/** Pros and cons as short Persian lines: [{ text, good }]. */
export function attachmentNotes(att) {
  const out = [];
  for (const [k, v] of Object.entries(att?.fx || {})) {
    const [label, dir] = FX_LABEL[k] || [k, 1];
    const pct = Math.round(Math.abs(v - 1) * 100);
    if (!pct) continue;
    const good = (v > 1 ? 1 : -1) * dir > 0;
    out.push({ text: `${good ? '+' : '−'}${faN.format(pct)}٪ ${label}`, good });
  }
  if (att?.quiet) out.push({ text: 'شلیک بی‌صدا', good: true });
  if (att?.noFlash) out.push({ text: 'بدون فلش دهانه', good: true });
  if (att?.optic) out.push({ text: `بزرگ‌نمایی ×${faN.format(Math.round(75 / att.optic.fov * 10) / 10)}`, good: true });
  return out;
}

export function weaponLevel(kills = 0) {
  let l = 1; for (let i = 0; i < WEAPON_LEVEL_KILLS.length; i++) if (kills >= WEAPON_LEVEL_KILLS[i]) l = i + 1;
  return l;
}

/** Clean a build: known attachments that fit, one per slot, max 5 (first wins). */
export function normalizeBuild(build, weaponSlot) {
  const out = {}; let n = 0;
  for (const s of GS_SLOTS) {
    const att = getAttachment(build?.[s.id]);
    if (att && att.slot === s.id && fits(att, weaponSlot) && n < MAX_ATTACHMENTS) { out[s.id] = att.id; n++; }
  }
  return out;
}

/** Can `attId` be equipped now? Returns '' or a Persian reason. */
export function canEquip(build, attId, weaponSlot, level = 99) {
  const att = getAttachment(attId);
  if (!att || !fits(att, weaponSlot)) return 'روی این سلاح نصب نمی‌شود';
  if (att.level > level) return `سطح ${att.level} سلاح لازم است`;
  const count = Object.keys(build || {}).filter(k => k !== att.slot && build[k]).length;
  if (count >= MAX_ATTACHMENTS) return `حداکثر ${MAX_ATTACHMENTS} قطعه`;
  return '';
}

/**
 * Final weapon stats with a build applied. `stats` = applyModelStats() result
 * plus the base weapon fields (falloff, adsTime, adsFov, spread, …).
 */
export function buildStats(stats, build = {}) {
  const m = { damage: 1, fireRate: 1, spread: 1, range: 1, recoil: 1, mobility: 1, ads: 1, mag: 1, reload: 1, hip: 1 };
  let optic = null, laser = null, quiet = false, noFlash = false, muzzleDevice = null, underbarrel = null;
  let barrelDevice = null, ammoDevice = null, reargripDevice = null, stockDevice = null;
  for (const id of Object.values(build || {})) {
    const a = getAttachment(id); if (!a) continue;
    if (a.slot === 'muzzle') muzzleDevice = a.id;
    if (a.slot === 'underbarrel') underbarrel = a.id;
    if (a.slot === 'barrel') barrelDevice = a.id;
    if (a.slot === 'ammo') ammoDevice = a.id;
    if (a.slot === 'reargrip') reargripDevice = a.id;
    if (a.slot === 'stock') stockDevice = a.id;
    for (const [k, v] of Object.entries(a.fx)) m[k] *= v;
    if (a.optic) optic = a.optic; if (a.laser) laser = a.laser;
    quiet ||= !!a.quiet; noFlash ||= !!a.noFlash;
  }
  const out = { ...stats };
  out.damage = Math.max(1, Math.round(stats.damage * m.damage));
  out.fireRate = stats.fireRate / m.fireRate;
  out.spread = stats.spread * m.spread;
  if (stats.scopedSpread != null) out.scopedSpread = stats.scopedSpread * m.spread;
  out.mag = Math.max(1, Math.round(stats.mag * m.mag));
  out.reload = stats.reload * m.reload;
  out.recoil = (stats.recoil ?? 1) * m.recoil;
  out.adsTime = (stats.adsTime ?? .2) * m.ads;
  if (stats.falloff) out.falloff = [stats.falloff[0] * m.range, stats.falloff[1] * m.range, stats.falloff[2]];
  out.range = (stats.range ?? 100) * Math.max(1, m.range);
  out.mobility = m.mobility;
  out.hipMul = m.hip;
  if (optic && !stats.scoped) out.adsFov = optic.fov;
  out.optic = stats.scoped ? null : optic; out.laser = laser; out.quiet = quiet; out.noFlash = noFlash;
  out.muzzleDevice = muzzleDevice; out.underbarrel = underbarrel;
  out.barrelDevice = barrelDevice; out.ammoDevice = ammoDevice;
  out.reargripDevice = reargripDevice; out.stockDevice = stockDevice;
  out.muzzleVelMul = barrelDevice === 'longbarrel' ? 1.15 : barrelDevice === 'shortbarrel' ? 0.88 : 1;
  out.attachments = Object.values(build || {}).filter(Boolean).length;
  return out;
}

/** Seven stat bars (0..1) for the Gunsmith page, before → after. */
export function gunsmithBars(base, after) {
  const bar = (label, f) => ({ label, before: f(base), after: f(after) });
  const fall = s => (s.falloff ? s.falloff[1] : s.range || 60);
  return [
    bar('آسیب', s => Math.min(1, s.damage * (s.pellets || 1) / 110)),
    bar('سرعت شلیک', s => Math.min(1, 60 / s.fireRate / 800)),
    bar('دقت', s => Math.max(.05, Math.min(1, 1 - s.spread / .11))),
    bar('برد', s => Math.min(1, fall(s) / 120)),
    bar('کنترل لگد', s => Math.max(.05, Math.min(1, 1.4 - (s.recoil ?? 1) * .6))),
    bar('تحرک', s => Math.min(1, .6 * (s.mobility ?? 1))),
    bar('سرعت نشانه‌گیری', s => Math.max(.05, Math.min(1, .12 / (s.adsTime ?? .2)))),
  ];
}

// ---------- persistence ----------
export class GunsmithStore {
  constructor(storage) {
    this.storage = storage;
    let d = {};
    try { d = JSON.parse(storage?.getItem(GUNSMITH_KEY) || '{}') || {}; } catch { d = {}; }
    this.builds = {}; // modelId → build
    if (d.builds && typeof d.builds === 'object') for (const [k, v] of Object.entries(d.builds)) if (v && typeof v === 'object') this.builds[k] = { ...v };
    this.kills = {};
    if (d.kills && typeof d.kills === 'object') for (const [k, v] of Object.entries(d.kills)) if (Number.isFinite(v) && v > 0) this.kills[k] = Math.floor(v);
    this.presets = Array.isArray(d.presets) ? d.presets.filter(p => p && typeof p.name === 'string' && p.code).slice(0, MAX_PRESETS) : [];
  }
  save() {
    try { this.storage?.setItem(GUNSMITH_KEY, JSON.stringify({ builds: this.builds, kills: this.kills, presets: this.presets })); return true; } catch { return false; }
  }
  build(modelId, weaponSlot) { return normalizeBuild(this.builds[modelId], weaponSlot); }
  level(modelId) { return weaponLevel(this.kills[modelId] || 0); }
  addKill(modelId) {
    const before = this.level(modelId);
    this.kills[modelId] = (this.kills[modelId] || 0) + 1; this.save();
    const after = this.level(modelId);
    return after > before ? after : 0;
  }
  setAttachment(modelId, weaponSlot, slotId, attId, level = this.level(modelId)) {
    const b = this.build(modelId, weaponSlot);
    if (!attId) { delete b[slotId]; this.builds[modelId] = b; this.save(); return ''; }
    const why = canEquip(b, attId, weaponSlot, level);
    if (why) return why;
    b[slotId] = attId; this.builds[modelId] = normalizeBuild(b, weaponSlot); this.save();
    return '';
  }
  savePreset(name, code) {
    const n = String(name || '').trim().slice(0, 18) || `لودآوت ${this.presets.length + 1}`;
    const i = this.presets.findIndex(p => p.name === n);
    if (i >= 0) this.presets[i].code = code;
    else { if (this.presets.length >= MAX_PRESETS) this.presets.shift(); this.presets.push({ name: n, code }); }
    this.save(); return n;
  }
  removePreset(name) { this.presets = this.presets.filter(p => p.name !== name); this.save(); }
}

// ---------- share code ----------
// "RF1-" + base64url(JSON) of { m: {slot: model}, s: {slot: skin}, b: {model: [att ids]} }
const toB64 = (s) => (typeof btoa === 'function' ? btoa(unescape(encodeURIComponent(s))) : Buffer.from(s, 'utf8').toString('base64')).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromB64 = (s) => { const t = s.replace(/-/g, '+').replace(/_/g, '/'); return typeof atob === 'function' ? decodeURIComponent(escape(atob(t))) : Buffer.from(t, 'base64').toString('utf8'); };

export function encodeShare(loadout, builds) {
  const m = {}, s = {}, b = {};
  for (const [slot, e] of Object.entries(loadout || {})) {
    m[slot] = e.model; if (e.skin && e.skin !== 'factory') s[slot] = e.skin;
    const ids = Object.values(builds?.[e.model] || {}).filter(Boolean);
    if (ids.length) b[e.model] = ids;
  }
  return 'RF1-' + toB64(JSON.stringify({ m, s, b }));
}

/** Returns { loadout: {slot: {model, skin?}}, builds: {model: build} } or null. Callers normalise. */
export function decodeShare(code) {
  try {
    const t = String(code || '').trim();
    if (!t.startsWith('RF1-')) return null;
    const d = JSON.parse(fromB64(t.slice(4)));
    if (!d || typeof d.m !== 'object') return null;
    const loadout = {};
    for (const [slot, model] of Object.entries(d.m)) if (typeof model === 'string') loadout[slot] = { model, ...(typeof d.s?.[slot] === 'string' ? { skin: d.s[slot] } : {}) };
    const builds = {};
    for (const [model, ids] of Object.entries(d.b || {})) {
      if (!Array.isArray(ids)) continue;
      const build = {};
      for (const id of ids) { const a = getAttachment(id); if (a && !build[a.slot]) build[a.slot] = a.id; }
      builds[model] = build;
    }
    return { loadout, builds };
  } catch { return null; }
}
