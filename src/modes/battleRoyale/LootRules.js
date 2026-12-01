// BR policy primitives only: not connected to a live game or network.
// A concrete catalogue, item effects and server-authoritative pickup validation
// are still required before exposing BR. Never reuse arena ammo/grenade crates.
const CATEGORIES = new Set(['weapon', 'ammo', 'armor']);

/** A new instance per spawn/match: no weapon, ammunition or protection. */
export function emptyBrInventory() {
  return { weapon: null, ammo: {}, armor: null };
}

/** Validate the basic data contract; this is not a catalogue/security check. */
export function validateBrLoot(item) {
  return !!item && typeof item === 'object' && !Array.isArray(item)
    && CATEGORIES.has(item.type)
    && Number.isInteger(item.tier) && item.tier >= 1 && item.tier <= 3
    && typeof item.id === 'string' && item.id.trim().length > 0
    && Number.isSafeInteger(item.quantity) && item.quantity > 0;
}
