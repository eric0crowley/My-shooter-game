// v1.6 squad: the bot (or LAN) teammates shown beside the operator in the lobby and lined up after a
// team match (CODM-style). Pure data: names, a stable operator skin + level per name, lineup order,
// and the bots' "likes" on the post-match screen. No DOM / three.

import { SND_NAMES } from '../modes/SearchDestroy.js';
import { OPERATOR_SKINS } from '../characters/OperatorSkins.js';
import { hasCatalog, getCatalog, isShowable } from '../characters/CharacterCatalog.js';

const hash = (s) => { let h = 2166136261; for (const ch of String(s)) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };

/** A teammate's operator: stable per name, never mythic (those stay special), never the player's own skin. */
export function mateSkin(name, avoid = null) {
  if (hasCatalog() && getCatalog().testVisualsOnly) {
    const soldier = getCatalog().byId.get('soldier');
    if (soldier?.status === 'ready') return soldier.id;
  }
  // v1.8: catalogue items (placeholders included), never mythic / review items
  const pool = hasCatalog() ? getCatalog().items.filter(s => isShowable(s) && s.status !== 'review' && s.rarity !== 'mythic' && s.id !== avoid)
    : OPERATOR_SKINS.filter(s => s.rarity !== 'mythic' && s.id !== avoid);
  return pool[hash(name) % pool.length].id;
}
/** A teammate's level near the player's (−3 … +4, at least 1, at most 50), stable per name. */
export function mateLevel(name, playerLevel = 1) {
  const d = (hash(name + '#lv') % 8) - 3;
  return Math.max(1, Math.min(50, (playerLevel | 0) + d));
}
/** Lobby squad: `count` teammates (LAN peers first, then bots). */
export function lobbySquad({ count = 2, playerLevel = 1, playerSkin = null, peers = [] } = {}) {
  const names = [...peers.filter(Boolean), ...SND_NAMES.ally].filter((n, i, a) => a.indexOf(n) === i).slice(0, count);
  return names.map((name, i) => ({ name, skin: mateSkin(name, playerSkin), level: mateLevel(name, playerLevel), lan: i < peers.length }));
}

/**
 * Post-match lineup from the ally rows of MatchStats (best first). Returns up to 4 members placed
 * centre-out (the best in the middle), each with x for the 3D stage.
 */
export function lineup(allyRows, { youSkin = null, playerLevel = 1, mvp = null, mvpId = null } = {}) {
  const rows = allyRows.slice(0, 4);
  // centre-out x per squad size (camera looks down −Z, so +x is screen-right — read first in RTL)
  const X = { 1: [0], 2: [.7, -.7], 3: [0, 1.35, -1.35], 4: [.66, -.66, 1.98, -1.98] }[rows.length] || [];
  return rows.map((r, i) => ({
    id: r.id ?? r.name, name: r.name, you: !!r.you, kills: r.kills, deaths: r.deaths, score: r.score, mvp: mvpId != null ? (r.id ?? r.name) === mvpId : r.name === mvp, x: X[i],
    skin: r.you ? youSkin : mateSkin(r.name, youSkin),
    level: r.you ? playerLevel : mateLevel(r.name, playerLevel),
  }));
}

/** Which bots like whom, and when (seconds): each bot likes the MVP (or you) and maybe one more. */
export function botLikes(members, random = Math.random) {
  const out = [];
  const target = members.find(m => m.mvp) || members.find(m => m.you);
  for (const m of members) {
    if (m.you) continue;
    if (target && target !== m) out.push({ from: m.name, to: target.name, fromId: m.id ?? m.name, toId: target.id ?? target.name, at: .8 + random() * 2.2 });
    const others = members.filter(o => o !== m && o !== target);
    if (others.length && random() < .45) {
      const other = others[Math.floor(random() * others.length) % others.length];
      out.push({ from: m.name, to: other.name, fromId: m.id ?? m.name, toId: other.id ?? other.name, at: 2 + random() * 3 });
    }
  }
  return out.sort((a, b) => a.at - b.at);
}
