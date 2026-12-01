// v1.2 Weapon skins 2.0 (roadmap §7). Pure data + rules (unit-tested):
//  • signature lines: skins made for ONE weapon model (`weapon` field);
//  • legendary/mythic effects: coloured tracer, coloured muzzle flash and a
//    kill effect (gold / ice / burn / dissolve) — cosmetic only, never stats;
//  • reactive camo in 3 stages driven by the kill streak;
//  • mythic levels 1–8, unlocked with «کارت اسطوره‌ای» (mythic cards).

/** Signature skins (appended to WEAPON_SKINS in Loadout.js). Two per weapon model. */
export const SIGNATURE_SKINS = [
  // AK-47
  { id: 'ak-persepolis', name: 'تخت جمشید', rarity: 'legendary', weapon: 'ak47', pattern: 'metal', colors: [0xd8a842, 0x1d3f8c, 0xfff0b8], strength: 1, metalness: .7, roughness: .28, fx: { tracer: 0xffc24a, flash: 0xffb43a, kill: 'gold' } },
  { id: 'ak-ember', name: 'اخگر', rarity: 'epic', weapon: 'ak47', pattern: 'web', colors: [0x2a0d06, 0x0c0503, 0xff6a1a], strength: .95, glow: .8 },
  // M4A1
  { id: 'm4-frost', name: 'یخبندان', rarity: 'legendary', weapon: 'm4a1', pattern: 'temper', colors: [0x8fd8ff, 0x2a6fb8, 0xe8f6ff], strength: 1, metalness: .8, roughness: .22, fx: { tracer: 0x9fe6ff, flash: 0x9fe6ff, kill: 'ice' } },
  { id: 'm4-hex', name: 'کندو', rarity: 'epic', weapon: 'm4a1', pattern: 'scales', colors: [0x2e3238, 0x15171a, 0xf2c21b], strength: .95, metalness: .45, roughness: .35 },
  // OS-4 carbine
  { id: 'os4-specter', name: 'شبح', rarity: 'mythic', weapon: 'carbine', pattern: 'nebula', colors: [0x1fc8b0, 0x021a17, 0x9affef], strength: 1, glow: 1.2, metalness: .45, roughness: .24, animated: true, reactive: true, fx: { tracer: 0x5affe0, flash: 0x5affe0, kill: 'dissolve' } },
  { id: 'os4-dust', name: 'طوفان شن', rarity: 'rare', weapon: 'carbine', pattern: 'splinter', colors: [0xc8a26a, 0x6e5532, 0xeedbb4], strength: .92 },
  // Desert Eagle
  { id: 'de-lion', name: 'شیر طلایی', rarity: 'legendary', weapon: 'deagle', pattern: 'flake', colors: [0xe8b84a, 0x6a4512, 0xfff3c8], strength: 1, metalness: .85, roughness: .28, fx: { tracer: 0xffd56a, flash: 0xffc04a, kill: 'gold' } },
  { id: 'de-viper', name: 'افعی', rarity: 'epic', weapon: 'deagle', pattern: 'stripes', colors: [0x3b8a2a, 0x0e1a0a, 0xb8e04a], strength: .95 },
  // Makarov
  { id: 'pm-cosmos', name: 'کیهان', rarity: 'legendary', weapon: 'makarov', pattern: 'nebula', colors: [0x2b3fd6, 0x05061a, 0x8fb0ff], strength: 1, glow: .9, metalness: .4, roughness: .25, fx: { tracer: 0x8fb0ff, flash: 0x8fb0ff, kill: 'dissolve' } },
  { id: 'pm-rust', name: 'زنگار', rarity: 'rare', weapon: 'makarov', pattern: 'camo', colors: [0x8a4a22, 0x4a2a14, 0xc07a3a], strength: .9 },
  // Tactical pump
  { id: 'pump-inferno', name: 'دوزخ', rarity: 'mythic', weapon: 'pump', pattern: 'circuit', colors: [0x2a1206, 0x6a1a06, 0xff7a1a], strength: 1, glow: 1.2, metalness: .5, roughness: .3, animated: true, reactive: true, fx: { tracer: 0xff8a2a, flash: 0xff6a1a, kill: 'burn' } },
  { id: 'pump-bone', name: 'استخوان', rarity: 'epic', weapon: 'pump', pattern: 'damascus', colors: [0xe8e0cc, 0x8c8270, 0xfffaf0], strength: 1, metalness: .3, roughness: .45 },
  // Classic shotgun
  { id: 'cl-jade', name: 'یشم', rarity: 'legendary', weapon: 'classic', pattern: 'temper', colors: [0x2fa07a, 0x0d4a3a, 0xd8ffe8], strength: 1, metalness: .75, roughness: .25, fx: { tracer: 0x7affc0, flash: 0x7affc0, kill: 'ice' } },
  { id: 'cl-walnut', name: 'گردوی کهنه', rarity: 'rare', weapon: 'classic', pattern: 'damascus', colors: [0x7a5232, 0x3a2414, 0xb88a5a], strength: .95, metalness: .1, roughness: .55 },
  // R-7 sniper
  { id: 'r7-dragon', name: 'اژدهای سرخ', rarity: 'mythic', weapon: 'r700', pattern: 'scales', colors: [0x8a0d12, 0x1a0204, 0xff4a2a], strength: 1, glow: 1.1, metalness: .55, roughness: .28, animated: true, reactive: true, fx: { tracer: 0xff3a2a, flash: 0xff5a3a, kill: 'burn' } },
  { id: 'r7-ghillie', name: 'پوشش گیلی', rarity: 'rare', weapon: 'r700', pattern: 'camo', colors: [0x5a6a3a, 0x34401f, 0x8a9a5a], strength: .88 },
];

/** Effects for the universal legendary / mythic skins (by id). */
export const UNIVERSAL_FX = {
  temper: { tracer: 0x6fa8ff, flash: 0x8fb8ff },
  flake: { tracer: 0xffe6a0, flash: 0xffe0a0 },
  royal: { tracer: 0xffd56a, flash: 0xffc84a, kill: 'gold' },
  sunset: { tracer: 0xff6ab0, flash: 0xff8a6a, kill: 'burn' },
  circuit: { tracer: 0xff2a36, flash: 0xff3a46, kill: 'dissolve' },
  nebula: { tracer: 0xd87aff, flash: 0xff6ae8, kill: 'dissolve' },
};

export const KILL_FX = {
  gold: { name: 'طلا', color: 0xffc94a },
  ice: { name: 'یخ', color: 0xaee8ff },
  burn: { name: 'سوختن', color: 0xff6a1a },
  dissolve: { name: 'حل شدن', color: 0x9affef },
};

export const MYTHIC_MAX = 8;
export const MYTHIC_CARD_PRICE = 500;
/** What each mythic level adds (level 1 = the skin itself). */
export const MYTHIC_LEVELS = [
  'اسکین متحرک',
  'ردّ گلولهٔ رنگی',
  'فلش دهانهٔ رنگی',
  'افکت حذف',
  'کموی واکنشی — مرحلهٔ ۲',
  'کموی واکنشی — مرحلهٔ ۳',
  'افکت حذف قوی',
  'هالهٔ اسطوره‌ای (درخشش دائمی)',
];
/** Kill streak needed for reactive stages 2 and 3. */
export const STAGE_STREAK = [0, 3, 6];
const STAGE_REACT = [0, .55, 1];

export const skinAllowed = (skin, modelId) => !skin?.weapon || skin.weapon === modelId;

/**
 * Effects a skin shows at a mythic level. Returns
 * { tracer, flash, kill, killPower, stages, baseReact } (null = default look).
 */
export function skinFx(skin, level = 1) {
  const none = { tracer: null, flash: null, kill: null, killPower: 1, stages: 1, baseReact: 0 };
  if (!skin) return none;
  const fx = skin.fx || UNIVERSAL_FX[skin.id] || null;
  if (skin.rarity === 'legendary') return { ...none, tracer: fx?.tracer ?? null, flash: fx?.flash ?? null, kill: fx?.kill ?? null };
  if (skin.rarity !== 'mythic') return none;
  const L = Math.max(1, Math.min(MYTHIC_MAX, Math.floor(level) || 1));
  return {
    tracer: L >= 2 ? fx?.tracer ?? null : null,
    flash: L >= 3 ? fx?.flash ?? null : null,
    kill: L >= 4 ? fx?.kill ?? null : null,
    killPower: L >= 7 ? 1.7 : 1,
    stages: L >= 6 ? 3 : L >= 5 ? 2 : 1,
    baseReact: L >= 8 ? .3 : 0,
  };
}

/** Reactive camo stage (1..maxStages) for a kill streak. */
export function reactiveStage(streak, maxStages = 1) {
  let s = 1;
  for (let i = 1; i < Math.min(3, maxStages); i++) if (streak >= STAGE_STREAK[i]) s = i + 1;
  return s;
}
/** Shader react value (0..1) for a stage. */
export function stageReact(stage, base = 0) { return Math.max(base, STAGE_REACT[Math.max(1, Math.min(3, stage)) - 1]); }
