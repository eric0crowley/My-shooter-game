// Five cosmetic tiers shared by operators, operator skins and weapon skins.
// Rarity is visual only: it never changes damage, health or speed.
// Defaults follow the design brief; the character catalogue (operators.json → rarities)
// may override names/colours at boot via setRarities().

export const RARITY_ORDER = ['common', 'rare', 'epic', 'legendary', 'mythic'];
export const RARITY_LABELS = { common: 'معمولی', rare: 'ممتاز', epic: 'حماسی', legendary: 'افسانه‌ای', mythic: 'اسطوره‌ای' };
export const RARITY_COLORS = { common: '#9AA0A6', rare: '#3B82F6', epic: '#9B5DE5', legendary: '#E8B54A', mythic: '#E0263A' };
export const RARITY_RANK = Object.fromEntries(RARITY_ORDER.map((r, i) => [r, i]));

/** Old six-tier ids (≤ v1.7) → the five tiers. */
export const LEGACY_RARITY = { uncommon: 'rare' };
export function normalizeRarity(r) {
  const v = LEGACY_RARITY[r] || r;
  return RARITY_ORDER.includes(v) ? v : 'common';
}

/** Apply catalogue overrides (names/colours only; the five ids are fixed). */
export function setRarities(list) {
  if (!Array.isArray(list)) return;
  for (const r of list) {
    if (!r || !RARITY_ORDER.includes(r.id)) continue;
    if (typeof r.name_fa === 'string' && r.name_fa) RARITY_LABELS[r.id] = r.name_fa;
    if (/^#[0-9a-f]{6}$/i.test(r.color || '')) RARITY_COLORS[r.id] = r.color;
  }
}

/** Highest tier first (menu default order); stable for equal tiers. */
export function byRarityDesc(a, b) { return (RARITY_RANK[b.rarity] ?? 0) - (RARITY_RANK[a.rarity] ?? 0); }
