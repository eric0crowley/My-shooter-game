// Loadout data: which (CC0 / MIT) weapon model each slot uses and which
// procedural skin is applied. Pure data + validation so it can be unit-tested
// and persisted without touching three.js.
import { SIGNATURE_SKINS, skinAllowed } from './SkinFx.js';
export const LOADOUT_KEY = 'rage-of-fight-loadout-v1';

export const WEAPON_MODELS = {
  rifle: [
    { id: 'carbine', name: 'کارابین OS-4', source: 'openstrike', stats: {}, blurb: 'متعادل' },
    { id: 'ak47', name: 'AK-47', source: 'cc0-guns', file: 'third-party/cc0-guns/ak47.glb', offset: [0, -.03, -.05], muzzle: .56, stats: { damage: 1.22, fireRate: 1.18, spread: 1.25, recoil: 1.28 }, blurb: 'آسیب بالا، لگد بیشتر' },
    { id: 'm4a1', name: 'M4A1', source: 'cc0-guns', file: 'third-party/cc0-guns/m4a1.glb', offset: [0, -.03, -.05], muzzle: .55, stats: { damage: .9, fireRate: .82, spread: .78, recoil: .8 }, blurb: 'سریع و دقیق' },
  ],
  pistol: [
    { id: 'deagle', name: 'دیگل D-50', source: 'dustline', stats: {}, blurb: 'ضربهٔ سنگین' },
    { id: 'makarov', name: 'ماکاروف PM', source: 'cc0-guns', file: 'third-party/cc0-guns/makarov.glb', rig: 'pistol', viewOrigin: [.17, -.075, -.49], offset: [0, -.2, .02], gunScale: 1.7, muzzle: .1, stats: { damage: .76, fireRate: .7, spread: .85, mag: 9, reload: .8, recoil: .72 }, blurb: 'شلیک سریع، خشاب‌گذاری سریع' },
  ],
  shotgun: [
    { id: 'pump', name: 'شات‌گان تاکتیکی', source: 'openstrike', stats: {}, blurb: 'پخش زیاد، نزدیک' },
    { id: 'classic', name: 'شات‌گان کلاسیک', source: 'cc0-guns', file: 'third-party/cc0-guns/shotgun.glb', offset: [0, -.03, -.05], muzzle: .68, stats: { damage: 1.15, fireRate: 1.25, spread: .78, mag: 5, recoil: 1.2 }, blurb: 'ساچمهٔ متمرکزتر، کندتر' },
  ],
  sniper: [
    { id: 'r700', name: 'تک‌تیر R-7', source: 'cc0-guns', file: 'third-party/cc0-guns/sniper.glb', offset: [.012, -.045, .03], gunScale: .84, muzzle: .64, stats: {}, blurb: 'یک تیر به سر، یک حذف' },
  ],
};

// Skin ids are original names; patterns are generated in a shader (WeaponSkins.js).
export const WEAPON_SKINS = [
  // common
  { id: 'factory', name: 'کارخانه', rarity: 'common', pattern: 'none' },
  { id: 'dune', name: 'تپهٔ شنی', rarity: 'common', pattern: 'camo', colors: [0xc2a27a, 0x8f7350, 0x5e4a33], strength: .85 },
  { id: 'woodland', name: 'جنگلی', rarity: 'common', pattern: 'camo', colors: [0x5b6b3f, 0x3a4429, 0x22281a], strength: .85 },
  // rare (was uncommon ≤ v1.7)
  { id: 'digital', name: 'دیجیتال شهری', rarity: 'rare', pattern: 'digital', colors: [0x9aa1a8, 0x5d646c, 0x2c3137], strength: .9 },
  { id: 'glacier', name: 'یخچال', rarity: 'rare', pattern: 'camo', colors: [0xe7edf2, 0xa9b8c6, 0x5f7286], strength: .9 },
  // rare
  { id: 'splinter', name: 'ترکش', rarity: 'rare', pattern: 'splinter', colors: [0x2a2f36, 0xe8742a, 0xc9ccd0], strength: .92 },
  { id: 'carbon', name: 'فیبر کربن', rarity: 'rare', pattern: 'carbon', colors: [0x1d2024, 0x0b0c0e, 0x3a4048], strength: .95, roughness: .38, metalness: .15 },
  { id: 'tiger', name: 'ببر نارنجی', rarity: 'rare', pattern: 'stripes', colors: [0xe07a1f, 0x18120c, 0xb35a12], strength: .92 },
  // epic
  { id: 'scales', name: 'فلس اژدها', rarity: 'epic', pattern: 'scales', colors: [0x2fa07a, 0x0d2a22, 0xb8ffd8], strength: .95, metalness: .5, roughness: .3 },
  { id: 'bloodline', name: 'خط خون', rarity: 'epic', pattern: 'web', colors: [0x7a0d12, 0x120607, 0xd2262f], strength: .95 },
  { id: 'neon', name: 'شبکهٔ نئون', rarity: 'epic', pattern: 'grid', colors: [0x10141c, 0x1b2230, 0x26e0ff], strength: .95, glow: .9 },
  { id: 'damascus', name: 'فولاد دمشقی', rarity: 'epic', pattern: 'damascus', colors: [0xb4b9be, 0x5d6268, 0xf0f3f5], strength: 1, metalness: .75, roughness: .3 },
  // legendary
  { id: 'temper', name: 'فولاد آبدیده', rarity: 'legendary', pattern: 'temper', colors: [0x2f6fd6, 0xd9a43a, 0x9aa2ad], strength: 1, metalness: .9, roughness: .24 },
  { id: 'flake', name: 'پولک شامپاینی', rarity: 'legendary', pattern: 'flake', colors: [0xd8c08a, 0x8c7448, 0xfff6d8], strength: 1, metalness: .85, roughness: .3 },
  { id: 'royal', name: 'طلای سلطنتی', rarity: 'legendary', pattern: 'metal', colors: [0xe6b84a, 0xb88a2a, 0xfff0b0], strength: 1, metalness: .55, roughness: .32 },
  { id: 'sunset', name: 'غروب کویر', rarity: 'legendary', pattern: 'fade', colors: [0xffb23a, 0xe2366e, 0x5a2bd6], strength: 1, metalness: .6, roughness: .22 },
  // mythic: animated + reactive (glow and pulse grow with the kill streak)
  { id: 'circuit', name: 'مدار سرخ', rarity: 'mythic', pattern: 'circuit', colors: [0x2a2c31, 0x5a0a10, 0xff2a36], strength: 1, glow: 1.1, metalness: .55, roughness: .32, animated: true, reactive: true },
  { id: 'nebula', name: 'سحابی', rarity: 'mythic', pattern: 'nebula', colors: [0x5a1fc8, 0x07021a, 0xff6ae8], strength: 1, glow: 1.3, metalness: .45, roughness: .22, animated: true, reactive: true },
  // v1.2 skins 2.0: signature lines, one weapon model each (SkinFx.js)
  ...SIGNATURE_SKINS,
];

// Wear: how much paint has chipped off convex edges and how much grime sits in
// cavities. The float is the shader's wear amount (WeaponSkins.js).
export const WEAR_LEVELS = [
  { id: 'fn', name: 'نو از کارخانه', value: .02 },
  { id: 'mw', name: 'کمی کارکرده', value: .14 },
  { id: 'ft', name: 'آزموده در میدان', value: .32 },
  { id: 'ww', name: 'فرسوده', value: .5 },
  { id: 'bs', name: 'زخم نبرد', value: .78 },
];
export const DEFAULT_WEAR = 'mw';
export function getWear(id) { return WEAR_LEVELS.find(w => w.id === id) || WEAR_LEVELS.find(w => w.id === DEFAULT_WEAR); }
export function randomSeed(rand = Math.random) { return Math.floor(rand() * 1000); }

// v1.8: five tiers shared with operators (see Rarity.js).
export { RARITY_ORDER, RARITY_LABELS, RARITY_COLORS } from './Rarity.js';

const SLOTS = Object.keys(WEAPON_MODELS);
const skinIds = new Set(WEAPON_SKINS.map(s => s.id));

export function defaultLoadout() {
  const loadout = {};
  for (const slot of SLOTS) loadout[slot] = { model: WEAPON_MODELS[slot][0].id, skin: 'factory', wear: DEFAULT_WEAR, seed: 0 };
  return loadout;
}

export function normalizeLoadout(data = {}) {
  const out = defaultLoadout();
  for (const slot of SLOTS) {
    const entry = data?.[slot];
    if (!entry || typeof entry !== 'object') continue;
    if (WEAPON_MODELS[slot].some(m => m.id === entry.model)) out[slot].model = entry.model;
    if (skinIds.has(entry.skin) && skinAllowed(WEAPON_SKINS.find(s => s.id === entry.skin), out[slot].model)) out[slot].skin = entry.skin;
    if (WEAR_LEVELS.some(w => w.id === entry.wear)) out[slot].wear = entry.wear;
    if (Number.isInteger(entry.seed) && entry.seed >= 0 && entry.seed < 1000) out[slot].seed = entry.seed;
  }
  return out;
}

export function getModelSpec(slot, id) {
  const list = WEAPON_MODELS[slot] || [];
  return list.find(m => m.id === id) || list[0] || null;
}

export function getSkin(id) {
  return WEAPON_SKINS.find(s => s.id === id) || WEAPON_SKINS[0];
}

export function loadLoadout(storage) {
  try { return normalizeLoadout(JSON.parse(storage?.getItem(LOADOUT_KEY) || '{}')); }
  catch { return defaultLoadout(); }
}

export function saveLoadout(storage, data) {
  try { storage?.setItem(LOADOUT_KEY, JSON.stringify(normalizeLoadout(data))); return true; }
  catch { return false; }
}

// Per-model gameplay modifiers (multipliers over the slot's base weapon).
export function applyModelStats(base, spec) {
  const m = spec?.stats || {};
  return {
    damage: Math.max(1, Math.round(base.damage * (m.damage ?? 1))),
    fireRate: base.fireRate * (m.fireRate ?? 1),
    spread: base.spread * (m.spread ?? 1),
    mag: m.mag ?? base.mag,
    reload: base.reload * (m.reload ?? 1),
    recoil: m.recoil ?? 1,
  };
}
