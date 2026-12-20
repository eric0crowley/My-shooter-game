export const DEFAULT_MMR = 1200;
/** Practice modes: coins and career XP still settle, competitive MMR must not. */
export const PRACTICE_MODES = Object.freeze(['training', 'zombie']);
/** Ranked means "another player can take the loss"; practice cannot. */
export const isRankedMode = (mode) => !PRACTICE_MODES.includes(mode);
export const MIN_MMR = 800;

export const RANK_TIERS = Object.freeze([
  { id: 'bronze', min: 0, en: 'Bronze', fa: 'برنز', glyph: '🥉', color: '#c98a4b' },
  { id: 'silver', min: 1200, en: 'Silver', fa: 'نقره‌ای', glyph: '🥈', color: '#cfd8e3' },
  { id: 'gold', min: 1500, en: 'Gold', fa: 'طلایی', glyph: '🥇', color: '#ffd257' },
  { id: 'platinum', min: 1800, en: 'Platinum', fa: 'پلاتینیوم', glyph: '◈', color: '#6be5ff' },
  { id: 'diamond', min: 2100, en: 'Diamond', fa: 'الماس', glyph: '❖', color: '#8ab4ff' },
  { id: 'master', min: 2400, en: 'Master', fa: 'استاد', glyph: '♛', color: '#e47eff' },
  { id: 'legend', min: 2700, en: 'Legend', fa: 'افسانه‌ای', glyph: '✦', color: '#ff5252' },
]);

export function normalizeMmr(raw) {
  const n = Math.round(Number(raw));
  return Number.isFinite(n) && n >= MIN_MMR ? n : DEFAULT_MMR;
}

export function rankTierForMmr(mmr) {
  const val = normalizeMmr(mmr);
  let tier = RANK_TIERS[0];
  for (const t of RANK_TIERS) {
    if (val >= t.min) tier = t;
  }
  return tier;
}

export function computeMmrUpdate(currentMmr, {
  won = false,
  draw = false,
  kills = 0,
  deaths = 0,
  headshots = 0,
  score = 0,
} = {}) {
  const prevMmr = normalizeMmr(currentMmr);
  const prevTier = rankTierForMmr(prevMmr);

  const kd = (Math.max(0, kills) + 1) / (Math.max(0, deaths) + 1);
  const perfBonus = Math.min(18, Math.round(Math.max(0, kd - 0.8) * 9 + Math.min(6, headshots) * 1.2 + Math.min(8, score / 450)));
  let rawDelta = draw ? Math.max(-4, perfBonus - 4) : won ? 20 + perfBonus : -Math.max(6, 20 - Math.floor(perfBonus * 0.6));
  rawDelta = Math.max(-28, Math.min(42, rawDelta));

  const newMmr = Math.max(MIN_MMR, prevMmr + rawDelta);
  const delta = newMmr - prevMmr;
  const tier = rankTierForMmr(newMmr);
  const prevIdx = RANK_TIERS.indexOf(prevTier);
  const nextIdx = RANK_TIERS.indexOf(tier);
  return {
    prevMmr,
    newMmr,
    delta,
    tier,
    prevTier,
    promoted: nextIdx > prevIdx,
    demoted: nextIdx < prevIdx,
  };
}
