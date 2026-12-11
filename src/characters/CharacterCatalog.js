import { RARITY_ORDER, normalizeRarity, setRarities, byRarityDesc } from '../progression/Rarity.js';

// Data-driven operators and operator skins (design brief: docs/CHARACTERS-FA.md).
//
// public/assets/characters/operators.json is the single source of truth. Adding an
// operator or a skin = one JSON entry + its files under assets/characters/<operator_id>/;
// no code changes. Every operator and every skin becomes one "item" (the unit that is
// owned, unlocked, dropped from a crate and equipped).
//
// Look resolution (what the 3D actor wears):
//   * ready item with a model  → the team's GLB (already bound to the game skeleton by
//     tools/character-import.mjs), optional basecolor override for texture skins;
//   * pending item (files not delivered yet) → its `placeholder` (procedural look and/or
//     an existing body) so the game stays playable until the real art arrives;
//   * review item (delivered, waiting for the owner's approval) → hidden unless ?review.

export const CATALOG_URL = 'assets/characters/operators.json';
export const STATUS = { ready: 'ready', pending: 'pending', review: 'review' };

let catalog = { operators: [], items: [], byId: new Map(), legacy: new Map(), review: false };

const str = (v, d = '') => (typeof v === 'string' && v.trim() ? v.trim() : d);
const idOk = (v) => typeof v === 'string' && /^[a-z0-9_]{2,40}$/.test(v);
/** Resolve a path relative to the operator folder; absolute "assets/…" / "third-party/…" paths stay. */
export function resolvePath(opId, p) {
  const s = str(p);
  if (!s) return null;
  if (/^(assets|third-party|openstrike|licensed|menu)\//.test(s) || s.startsWith('/')) return s.replace(/^\//, '');
  return `assets/characters/${opId}/${s.replace(/^\.\//, '')}`;
}

function normPlaceholder(opId, p) {
  if (!p || typeof p !== 'object') return null;
  const look = str(p.look) || null, body = p.body ? resolvePath(opId, p.body) : null;
  return look || body ? { look, body } : null;
}

/**
 * Validate + normalise raw JSON. Bad entries are skipped (with a reason) instead of
 * breaking the menu. Returns { operators, items, byId, legacy, errors }.
 */
export function normalizeCatalog(raw) {
  const errors = [];
  const operators = [], items = [], byId = new Map(), legacy = new Map();
  const add = (item) => {
    if (byId.has(item.id)) { errors.push(`duplicate id ${item.id}`); return false; }
    byId.set(item.id, item); items.push(item);
    for (const old of item.legacy) if (!legacy.has(old)) legacy.set(old, item.id);
    return true;
  };
  for (const op of Array.isArray(raw?.operators) ? raw.operators : []) {
    if (!idOk(op?.id)) { errors.push(`bad operator id ${op?.id}`); continue; }
    const status = STATUS[op.status] || STATUS.ready;
    const base = {
      id: op.id, kind: 'operator', operatorId: op.id, name: str(op.name_fa, op.id), nameEn: str(op.name_en), testOnly: op.test_only === true,
      rarity: normalizeRarity(op.rarity), unlock: str(op.unlock, 'tbd'), status,
      model: resolvePath(op.id, op.model), rig: str(op.rig, 'ual'), type: 'model',
      textures: null, placeholder: normPlaceholder(op.id, op.placeholder),
      icon: resolvePath(op.id, op.icon || null), lore: str(op.lore_fa),
      legacy: Array.isArray(op.legacy) ? op.legacy.filter(x => typeof x === 'string') : [],
      shading: str(op.shading, 'standard'),
      // v1.8 own-skeleton operators (rig "own"): lobby model, clip packs, state→clip map, clip root speeds, emotes
      modelHi: op.model_hi ? resolvePath(op.id, op.model_hi) : null,
      clips: op.clips && typeof op.clips === 'object' ? Object.fromEntries(Object.entries(op.clips).filter(([, v]) => str(v)).map(([k, v]) => [k, resolvePath(op.id, v)])) : null,
      bodyClips: op.body_clips && typeof op.body_clips === 'object' ? { ...op.body_clips } : null,
      clipSpeeds: op.clip_speeds && typeof op.clip_speeds === 'object' ? { ...op.clip_speeds } : null,
      lobbyIdles: Array.isArray(op.lobby_idles) ? op.lobby_idles.filter(x => typeof x === 'string') : [],
      emotes: Array.isArray(op.emotes) ? op.emotes.filter(e => (idOk(e?.id) && str(e.clip)) || (errors.push(`bad emote ${e?.id} in ${op.id}`), false)).map(e => ({ id: e.id, name: str(e.name_fa, e.id), clip: e.clip, pack: str(e.pack, 'lobby'), loop: !!e.loop, kind: e.kind === 'dance' ? 'dance' : 'emote' })) : [],
    };
    if (base.rig === 'own' && !base.clips?.core) { errors.push(`operator ${op.id}: rig "own" needs clips.core`); base.rig = 'ual'; }
    if (!add(base)) continue;
    const skins = [];
    for (const s of Array.isArray(op.skins) ? op.skins : []) {
      if (!idOk(s?.id)) { errors.push(`bad skin id ${s?.id} in ${op.id}`); continue; }
      const type = s.type === 'texture' ? 'texture' : 'model';
      const textures = type === 'texture' && s.textures && typeof s.textures === 'object'
        ? Object.fromEntries(Object.entries(s.textures).filter(([k, v]) => /^(map|normalMap|roughnessMap|emissiveMap)$/.test(k) && str(v)).map(([k, v]) => [k, resolvePath(op.id, v)]))
        : null;
      const item = {
        id: s.id, kind: 'skin', operatorId: op.id, name: str(s.name_fa, s.id), nameEn: str(s.name_en), testOnly: s.test_only === true,
        rarity: normalizeRarity(s.rarity), unlock: str(s.unlock, 'tbd'), status: STATUS[s.status] || STATUS.ready,
        type, model: type === 'model' ? resolvePath(op.id, s.model) : (base.rig === 'own' ? base.model : null), rig: str(s.rig, base.rig), textures,
        placeholder: normPlaceholder(op.id, s.placeholder), icon: s.icon ? resolvePath(op.id, s.icon) : null,
        lore: str(s.lore_fa), legacy: Array.isArray(s.legacy) ? s.legacy.filter(x => typeof x === 'string') : [],
        shading: str(s.shading, base.shading),
        modelHi: s.model_hi ? resolvePath(op.id, s.model_hi) : (s.type === 'texture' ? base.modelHi : null),
        clips: base.clips, bodyClips: base.bodyClips, clipSpeeds: base.clipSpeeds, emotes: base.emotes, lobbyIdles: base.lobbyIdles,
      };
      if (type === 'model' && !item.model) { errors.push(`skin ${s.id} has no model`); continue; }
      if (add(item)) skins.push(item);
    }
    operators.push({ ...base, skins });
  }
  return { operators, items, byId, legacy, errors, testVisualsOnly: raw?.test_visuals_only === true };
}

/** Install a catalogue (browser: after fetch; tests: from the file). */
export function setCatalog(raw, { review = false } = {}) {
  const c = normalizeCatalog(raw);
  setRarities(raw?.rarities);
  catalog = { ...c, review };
  if (c.errors.length) console.warn('operators.json:', c.errors.join(' · '));
  return catalog;
}
export function getCatalog() { return catalog; }
export function hasCatalog() { return catalog.items.length > 0; }

/** Fetch operators.json (falls back to an empty catalogue = legacy procedural skins). */
export async function loadCatalog(url, opts = {}) {
  try {
    const res = await fetch(url, { cache: 'no-cache' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return setCatalog(await res.json(), opts);
  } catch (e) { console.warn('Character catalogue unavailable; using built-in looks.', e); return setCatalog({}, opts); }
}

export function getItem(id) { return catalog.byId.get(id) || null; }
export function getOperator(id) { return catalog.operators.find(o => o.id === id) || null; }
/** Old v1.x operator skin id (op-*) → catalogue item id. */
export function migrateId(id) { return catalog.byId.has(id) ? id : (catalog.legacy.get(id) || null); }

/** Visible in menus and pools? Review items only with ?review (owner preview). */
export function isVisible(item) { return !!item && (item.status !== STATUS.review || catalog.review); }
/** Does the item have something to show right now (real files or a placeholder)? */
export function isShowable(item) {
  if (!isVisible(item)) return false;
  return item.status === STATUS.pending ? !!item.placeholder : true;
}
export function usesPlaceholder(item) { return !!item && item.status === STATUS.pending; }

/** Operators (and each operator's skins) sorted highest tier first. */
export function sortedOperators() {
  return catalog.operators.filter(o => isVisible(o) || o.skins.some(isVisible))
    .map((o, i) => ({ o, i })).sort((a, b) => byRarityDesc(a.o, b.o) || a.i - b.i).map(x => x.o);
}
export function sortedSkins(opId) {
  const op = getOperator(opId);
  return op ? op.skins.filter(isVisible).map((s, i) => ({ s, i })).sort((a, b) => byRarityDesc(a.s, b.s) || a.i - b.i).map(x => x.s) : [];
}

/**
 * What the actor wears for an item: { look, body, map, shading, real }.
 *   look = procedural soldier skin id (OperatorSkins) used under/without a body,
 *   body = GLB path bound to the game skeleton, map = basecolor override (texture skins).
 */
export function lookOf(id) {
  const item = getItem(id);
  if (!item) return null;
  const op = getItem(item.operatorId) || item;
  const ph = item.placeholder || (item.kind === 'skin' ? op.placeholder : null);
  if (item.status === STATUS.pending || (item.status === STATUS.review && !catalog.review)) {
    if (!ph) return null;
    return { look: ph.look || 'op-ranger', body: ph.body || null, map: null, shading: 'standard', real: false };
  }
  if (item.kind === 'skin' && item.type === 'texture') {
    // texture skin = the operator's own mesh with new maps (never a second GLB)
    if (op.status !== STATUS.ready && !(op.status === STATUS.review && catalog.review)) {
      return ph ? { look: ph.look || 'op-ranger', body: ph.body || null, map: null, shading: 'standard', real: false } : null;
    }
    return { look: 'op-ranger', body: op.model, map: item.textures?.map || null, textures: item.textures, shading: op.shading, real: true };
  }
  return { look: 'op-ranger', body: item.model, map: null, shading: item.shading, real: true };
}

/** Unlock rule for an item: an id rule beats its tag; unknown tags are locked. */
export function unlockRule(item, rules = {}) {
  if (!item) return { type: 'locked' };
  const r = rules[item.id] || rules[item.unlock];
  if (r && typeof r === 'object' && r.type) return r;
  if (item.unlock === 'default') return { type: 'owned' };
  if (item.unlock === 'crate') return { type: 'crate' };
  return { type: 'locked' };
}

/** ctx: { owned: Set|fn, level, rules }. Owned items always stay unlocked. */
export function isUnlocked(item, ctx = {}) {
  if (!item || !isVisible(item) || (catalog.testVisualsOnly && item.status === STATUS.pending)) return false;
  const owns = typeof ctx.owned === 'function' ? ctx.owned : (id) => !!ctx.owned?.has?.(id);
  if (owns(item.id)) return true;
  if (catalog.testVisualsOnly && item.testOnly) return true;
  const r = unlockRule(item, ctx.rules);
  if (r.type === 'owned') return true;
  if (r.type === 'level') return (ctx.level || 1) >= (r.level || 1);
  return false; // crate (until dropped) or locked
}

/** Persian "how to get it" line for the menu. */
export function unlockHint(item, rules = {}, fa = (n) => String(n)) {
  const r = unlockRule(item, rules);
  if (r.hint_fa) return r.hint_fa;
  if (r.type === 'owned') return 'از اول بازی';
  if (r.type === 'crate') return 'شانسی از «صندوق اپراتور»';
  if (r.type === 'level') return `با رسیدن به سطح ${fa(r.level || 1)}`;
  return 'به‌زودی';
}

/** Items a crate with pool "operator" can drop (crate rule, visible, something to show). */
export function crateItems(rules = {}) {
  return catalog.items.filter(it => isShowable(it) && (!catalog.testVisualsOnly || it.status === STATUS.ready) && unlockRule(it, rules).type === 'crate');
}

/** Items free from the start (unlock rule "owned"). */
export function freeItems(rules = {}) {
  return catalog.items.filter(it => unlockRule(it, rules).type === 'owned');
}

export { RARITY_ORDER };
