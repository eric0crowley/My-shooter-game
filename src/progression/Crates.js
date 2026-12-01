import { WEAPON_SKINS } from './Loadout.js';
import { RARITY_ORDER, RARITY_RANK } from './Rarity.js';
import { OPERATOR_SKINS } from '../characters/OperatorSkins.js';
import { getCatalog, crateItems, freeItems, migrateId, getItem } from '../characters/CharacterCatalog.js';
import { MYTHIC_MAX, MYTHIC_CARD_PRICE } from './SkinFx.js';

// v1.8 crates (design brief §4). Crates are NEVER bought — not with money, not with
// coins: they are earned by playing (public/assets/config/progression.json → "earn").
// Everything that is still undecided (which events give which crate, odds per tier,
// pity, what a duplicate turns into, how locked items unlock) is read from that file.
// The prize is rolled FIRST, then a reel is built that lands on it (CS-style opener);
// odds are always shown in the UI.

export const WALLET_KEY = 'rof-wallet-v1';
export const PROGRESSION_URL = 'assets/config/progression.json';
export const STARTING_COINS = 400;

/** Used only if progression.json cannot be read (keeps the game playable). */
export const FALLBACK_PROGRESSION = {
  crates: [
    { id: 'operator', name_fa: 'صندوق اپراتور', pool: 'operator', color: '#E0263A', blurb_fa: '', weights: { epic: 85, legendary: 15 }, pity: 12 },
    { id: 'field', name_fa: 'صندوق میدان نبرد', pool: 'weapon', color: '#3B82F6', blurb_fa: '', weights: { rare: 62, epic: 28, legendary: 8.5, mythic: 1.5 }, pity: 30 },
  ],
  starting: {}, earn: [], duplicates: { mode: 'coins', coins: {}, mythic_cards: {} }, unlocks: {},
};

let config = normalizeProgression(FALLBACK_PROGRESSION);

function num(v, d = 0) { const n = Number(v); return Number.isFinite(n) ? n : d; }

/** Validate + normalise progression.json (bad values fall back, never throw). */
export function normalizeProgression(raw) {
  const crates = (Array.isArray(raw?.crates) ? raw.crates : []).filter(c => c && /^[a-z0-9_]{2,30}$/.test(c.id || '')).map(c => ({
    id: c.id, name: String(c.name_fa || c.id), blurb: String(c.blurb_fa || ''), color: /^#[0-9a-f]{6}$/i.test(c.color || '') ? c.color : '#9AA0A6',
    pool: c.pool === 'operator' ? 'operator' : 'weapon',
    weights: Object.fromEntries(RARITY_ORDER.map(r => [r, Math.max(0, num(c.weights?.[r]))])),
    pity: Math.max(0, Math.floor(num(c.pity))),
  }));
  const ids = new Set(crates.map(c => c.id));
  const earn = (Array.isArray(raw?.earn) ? raw.earn : []).filter(e => e && ids.has(e.crate) && typeof e.event === 'string').map(e => ({
    event: e.event, crate: e.crate, count: Math.max(1, Math.floor(num(e.count, 1))), every: Math.max(0, Math.floor(num(e.every))), label: String(e.label_fa || e.event),
  }));
  const starting = Object.fromEntries(Object.entries(raw?.starting || {}).filter(([k]) => ids.has(k)).map(([k, v]) => [k, Math.max(0, Math.floor(num(v)))]));
  const d = raw?.duplicates || {};
  const duplicates = {
    mode: d.mode === 'none' ? 'none' : 'coins',
    coins: Object.fromEntries(RARITY_ORDER.map(r => [r, Math.max(0, Math.floor(num(d.coins?.[r])))])),
    cards: Object.fromEntries(RARITY_ORDER.map(r => [r, Math.max(0, Math.floor(num(d.mythic_cards?.[r])))])),
  };
  const unlocks = {};
  for (const [k, v] of Object.entries(raw?.unlocks || {})) if (!k.startsWith('_') && v && typeof v === 'object' && typeof v.type === 'string') unlocks[k] = { ...v };
  return { crates, earn, starting, duplicates, unlocks };
}
export function setProgression(raw) { config = normalizeProgression(raw); return config; }
export function getProgression() { return config; }
export async function loadProgression(url) {
  try {
    const res = await fetch(url, { cache: 'no-cache' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return setProgression(await res.json());
  } catch (e) { console.warn('progression.json unavailable; built-in crate rules.', e); return setProgression(FALLBACK_PROGRESSION); }
}

export function getCrate(id) { return config.crates.find(c => c.id === id) || null; }
/** Read-only live view (tests and menus iterate it). */
export const CRATES = new Proxy([], { get: (_, k) => { const a = config.crates; const v = a[k]; return typeof v === 'function' ? v.bind(a) : v; }, has: (_, k) => k in config.crates, ownKeys: () => Reflect.ownKeys(config.crates), getOwnPropertyDescriptor: (_, k) => Object.getOwnPropertyDescriptor(config.crates, k) });

/** Every cosmetic id a wallet may hold: weapon skins + catalogue items. */
export function allCosmetics() { return [...WEAPON_SKINS, ...getCatalog().items]; }
export function findCosmetic(id) { return WEAPON_SKINS.find(s => s.id === id) || getItem(id) || null; }

/** Things a crate can drop. Operator crates: catalogue items whose unlock rule is "crate". */
export function poolOf(crate) {
  if (crate?.pool === 'operator') return crateItems(config.unlocks);
  return WEAPON_SKINS;
}

/** Odds in percent per rarity (only rarities with at least one droppable item). */
export function crateOdds(crate, skins = poolOf(crate)) {
  const present = new Set(skins.map(s => s.rarity));
  const entries = RARITY_ORDER.filter(r => present.has(r) && (crate.weights[r] || 0) > 0).map(r => [r, crate.weights[r]]);
  const total = entries.reduce((a, [, w]) => a + w, 0) || 1;
  return Object.fromEntries(entries.map(([r, w]) => [r, w / total * 100]));
}

function pickWeighted(entries, rand) {
  const total = entries.reduce((a, e) => a + e.w, 0);
  let x = rand() * total;
  for (const e of entries) { if ((x -= e.w) <= 0) return e.v; }
  return entries[entries.length - 1].v;
}

/** The two highest tiers present in this crate (pity target). */
function topTiers(odds) { return Object.keys(odds).sort((a, b) => RARITY_RANK[b] - RARITY_RANK[a]).slice(0, Math.max(1, Math.min(2, Object.keys(odds).length - 1))); }

export function rollRarity(crate, rand = Math.random, { forceHigh = false, skins = poolOf(crate) } = {}) {
  const odds = crateOdds(crate, skins);
  let entries = Object.entries(odds).map(([v, w]) => ({ v, w }));
  if (!entries.length) return null;
  if (forceHigh) { const top = topTiers(odds); entries = entries.filter(e => top.includes(e.v)); }
  return pickWeighted(entries, rand);
}

export function rollSkin(crate, rand = Math.random, opts = {}) {
  const skins = opts.skins || poolOf(crate);
  const rarity = rollRarity(crate, rand, { ...opts, skins });
  const pool = skins.filter(s => s.rarity === rarity);
  if (!pool.length) return null;
  return pool[Math.floor(rand() * pool.length) % pool.length];
}

/** Reel of `length` items with the prize at `winIndex` (filler uses the crate's weights). */
export function buildReel(crate, prize, rand = Math.random, length = 56, winIndex = 46) {
  const reel = [];
  for (let i = 0; i < length; i++) reel.push(i === winIndex ? prize : (rollSkin(crate, rand) || prize));
  return { reel, winIndex };
}

const localDay = (t) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

export class Wallet {
  constructor(storage, now = () => Date.now()) {
    this.storage = storage; this.now = now;
    const d = this.read();
    const fresh = !Object.keys(d).length;
    this.coins = Number.isFinite(d.coins) ? Math.max(0, Math.floor(d.coins)) : STARTING_COINS;
    const valid = (id) => !!findCosmetic(id);
    this.owned = new Set();
    for (const raw of Array.isArray(d.owned) ? d.owned : []) {
      // ≤ v1.7 operator skins (op-*) carry over to the catalogue item that replaced them
      const id = valid(raw) ? raw : migrateId(raw);
      if (id && valid(id)) this.owned.add(id);
    }
    for (const s of WEAPON_SKINS) if (s.rarity === 'common') this.owned.add(s.id); // common weapon skins are free
    for (const it of freeItems(config.unlocks)) this.owned.add(it.id);
    this.pity = (d.pity && typeof d.pity === 'object') ? { ...d.pity } : {};
    this.opened = Number.isFinite(d.opened) ? d.opened : 0;
    this.history = Array.isArray(d.history) ? d.history.slice(-20) : [];
    // v1.2 mythic progression: cards + per-skin level (1..8)
    this.cards = Number.isFinite(d.cards) ? Math.max(0, Math.floor(d.cards)) : 0;
    this.levels = {};
    if (d.levels && typeof d.levels === 'object') for (const [id, v] of Object.entries(d.levels)) {
      if (WEAPON_SKINS.some(s => s.id === id && s.rarity === 'mythic') && Number.isInteger(v)) this.levels[id] = Math.max(1, Math.min(MYTHIC_MAX, v));
    }
    // v1.8 crate inventory (earned by playing) + reward counters
    this.crates = {};
    if (d.crates && typeof d.crates === 'object') for (const [k, v] of Object.entries(d.crates)) if (getCrate(k) && Number.isFinite(v)) this.crates[k] = Math.max(0, Math.floor(v));
    const e = d.earn && typeof d.earn === 'object' ? d.earn : {};
    this.earnState = { points: Math.max(0, num(e.points)), lastDay: typeof e.lastDay === 'string' ? e.lastDay : '', level: Math.max(0, Math.floor(num(e.level))) };
    if (!d.crates) for (const [k, v] of Object.entries(config.starting)) this.crates[k] = (this.crates[k] || 0) + v; // welcome gift (new and ≤ v1.7 players)
    if (fresh || !d.crates) this.save();
  }

  mythicLevel(skinId) { return this.levels[skinId] || 1; }
  canUpgrade(skinId) {
    const s = WEAPON_SKINS.find(k => k.id === skinId);
    return !!s && s.rarity === 'mythic' && this.owns(skinId) && this.cards >= 1 && this.mythicLevel(skinId) < MYTHIC_MAX;
  }
  /** Spend one mythic card: level + 1. Returns the new level or 0. */
  upgradeMythic(skinId) {
    if (!this.canUpgrade(skinId)) return 0;
    this.cards--; this.levels[skinId] = this.mythicLevel(skinId) + 1; this.save();
    return this.levels[skinId];
  }
  buyCard() {
    if (this.coins < MYTHIC_CARD_PRICE) return false;
    this.coins -= MYTHIC_CARD_PRICE; this.cards++; this.save(); return true;
  }

  read() {
    try { return JSON.parse(this.storage?.getItem(WALLET_KEY) || '{}') || {}; } catch { return {}; }
  }

  save() {
    try {
      this.storage?.setItem(WALLET_KEY, JSON.stringify({ coins: this.coins, owned: [...this.owned], pity: this.pity,
        opened: this.opened, history: this.history.slice(-20), cards: this.cards, levels: this.levels,
        crates: this.crates, earn: this.earnState }));
      return true;
    } catch { return false; }
  }

  owns(id) { return this.owned.has(id) || this.owned.has(migrateId(id)); }

  earn(amount) {
    const n = Math.max(0, Math.floor(amount || 0));
    this.coins += n; this.save(); return n;
  }

  crateCount(id) { return this.crates[id] || 0; }
  grantCrate(id, count = 1) {
    if (!getCrate(id) || !(count > 0)) return 0;
    this.crates[id] = this.crateCount(id) + Math.floor(count); this.save(); return Math.floor(count);
  }
  canOpen(crate) { return !!crate && this.crateCount(crate.id) > 0 && poolOf(crate).length > 0; }

  /** Consume one crate, roll and grant. Returns { crate, skin, duplicate, refund, pityHit, cards } or null. */
  open(crateId, rand = Math.random) {
    const crate = getCrate(crateId);
    if (!this.canOpen(crate)) return null;
    const count = (this.pity[crate.id] || 0) + 1;
    const pityHit = !!crate.pity && count >= crate.pity;
    const skin = rollSkin(crate, rand, { forceHigh: pityHit });
    if (!skin) return null;
    this.crates[crate.id]--;
    const top = topTiers(crateOdds(crate));
    this.pity[crate.id] = top.includes(skin.rarity) ? 0 : count;
    const duplicate = this.owned.has(skin.id);
    const dup = config.duplicates;
    const refund = duplicate && dup.mode === 'coins' ? dup.coins[skin.rarity] || 0 : 0;
    const cards = duplicate && dup.mode === 'coins' ? dup.cards[skin.rarity] || 0 : 0;
    this.coins += refund; this.cards += cards;
    this.owned.add(skin.id);
    this.opened++;
    this.history.push({ crate: crate.id, skin: skin.id, t: this.now() });
    this.save();
    return { crate, skin, duplicate, refund, pityHit, cards };
  }

  /**
   * Apply progression.json "earn" rules to a finished match.
   * summary: { first, won, points, level }  (level = player level after the match)
   * Returns [{ crate, count, label }] (already added to the inventory).
   */
  rewardMatch(summary = {}) {
    const out = [];
    const st = this.earnState;
    const today = localDay(this.now());
    const firstToday = st.lastDay !== today;
    const prevPoints = st.points, points = Math.max(0, Math.floor(summary.points || 0));
    const prevLevel = st.level || Math.max(1, Math.floor(summary.level || 1));
    const level = Math.max(1, Math.floor(summary.level || 1));
    for (const r of config.earn) {
      let n = 0;
      if (r.event === 'match_first' && summary.first) n = r.count;
      else if (r.event === 'match_win' && summary.won) n = r.count;
      else if (r.event === 'match_played') n = r.count;
      else if (r.event === 'daily_first_match' && firstToday) n = r.count;
      else if (r.event === 'points' && r.every > 0) n = (Math.floor((prevPoints + points) / r.every) - Math.floor(prevPoints / r.every)) * r.count;
      else if (r.event === 'level_up' && r.every > 0) n = (Math.floor(level / r.every) - Math.floor(prevLevel / r.every)) * r.count;
      if (n > 0) { this.crates[r.crate] = this.crateCount(r.crate) + n; out.push({ crate: getCrate(r.crate), count: n, label: r.label }); }
    }
    st.points = prevPoints + points; st.lastDay = today; st.level = Math.max(prevLevel, level);
    this.save();
    return out;
  }
}

/** Coins for a finished match (training or zombie). */
export function matchReward({ kills = 0, points = 0, wave = 0, bestStreak = 0, headshots = 0 } = {}) {
  const raw = 25 + kills * 6 + headshots * 3 + Math.floor(points / 60) + Math.max(0, wave - 1) * 25 + Math.min(10, bestStreak) * 4;
  return Math.min(600, Math.max(0, Math.round(raw)));
}

// legacy export kept for older imports (procedural looks behind the catalogue)
export { OPERATOR_SKINS };
