// Battle Royale Core (1.2): map loot catalogue, inventory upgrades, armor
// mitigation, and spawn planning. Strictly honours LootRules.js so only the
// three validated categories (weapon, ammo, armor) in tiers 1..3 are used.
import { emptyBrInventory, validateBrLoot } from './LootRules.js';

export const BR_LOOT_TABLE = Object.freeze([
  // Weapons (tiers 1..3)
  Object.freeze({ id: 'pistol-makarov', type: 'weapon', tier: 1, quantity: 1, slot: 'pistol', model: 'makarov', name: 'تپانچه ماکاروف', ammoQty: 12, color: 0x6ac4ff }),
  Object.freeze({ id: 'shotgun-pump', type: 'weapon', tier: 1, quantity: 1, slot: 'shotgun', model: 'pump', name: 'شات‌گان پمپی', ammoQty: 6, color: 0x6ac4ff }),
  Object.freeze({ id: 'rifle-ak47', type: 'weapon', tier: 2, quantity: 1, slot: 'rifle', model: 'ak47', name: 'کلاشینکف', ammoQty: 30, color: 0xb982ff }),
  Object.freeze({ id: 'rifle-m4a1', type: 'weapon', tier: 2, quantity: 1, slot: 'rifle', model: 'm4a1', name: 'M4A1', ammoQty: 30, color: 0xb982ff }),
  Object.freeze({ id: 'rifle-carbine', type: 'weapon', tier: 3, quantity: 1, slot: 'rifle', model: 'carbine', name: 'کارباین OS-4', ammoQty: 30, color: 0xffc857 }),
  Object.freeze({ id: 'sniper-r700', type: 'weapon', tier: 3, quantity: 1, slot: 'sniper', model: 'r700', name: 'تک‌تیرانداز R700', ammoQty: 5, color: 0xffc857 }),
  // Ammo packs (tiers 1..3)
  Object.freeze({ id: 'ammo-pistol', type: 'ammo', tier: 1, quantity: 12, slot: 'pistol', name: 'خشاب تپانچه', color: 0x8ef08a }),
  Object.freeze({ id: 'ammo-shotgun', type: 'ammo', tier: 1, quantity: 6, slot: 'shotgun', name: 'فشنگ شات‌گان', color: 0x8ef08a }),
  Object.freeze({ id: 'ammo-rifle', type: 'ammo', tier: 2, quantity: 30, slot: 'rifle', name: 'خشاب تفنگ', color: 0x5ae696 }),
  Object.freeze({ id: 'ammo-sniper', type: 'ammo', tier: 3, quantity: 5, slot: 'sniper', name: 'فشنگ تک‌تیر', color: 0xffdf70 }),
  // Armor vests (tiers 1..3)
  Object.freeze({ id: 'armor-light', type: 'armor', tier: 1, quantity: 50, name: 'جلیقه سبک (+۵۰)', color: 0x5cc9ff }),
  Object.freeze({ id: 'armor-tac', type: 'armor', tier: 2, quantity: 75, name: 'جلیقه تاکتیکی (+۷۵)', color: 0x3b9eff }),
  Object.freeze({ id: 'armor-heavy', type: 'armor', tier: 3, quantity: 100, name: 'زره سنگین (+۱۰۰)', color: 0xffe066 }),
]);

export function brLootById(id) {
  return BR_LOOT_TABLE.find(item => item.id === id) || null;
}

export function createBrInventory() {
  return emptyBrInventory();
}

/**
 * Apply one validated BR loot item to `inv` (from emptyBrInventory()).
 * Returns { applied, equipped, label } — rejects invalid items and avoids
 * downgrading intact higher armor.
 */
export function applyBrLoot(inv, item) {
  if (!inv || !validateBrLoot(item)) return { applied: false, equipped: false };
  if (item.type === 'weapon') {
    const ammoAdd = Math.max(1, item.ammoQty || item.quantity || 1);
    inv.ammo[item.slot] = (inv.ammo[item.slot] || 0) + ammoAdd;
    // The last auto-equipped slot isn't the whole backpack. Remember each
    // family independently, including when another weapon is in hand.
    const slots = inv.weaponsBySlot ??= Object.create(null);
    const owned = slots[item.slot] ?? (inv.weapon?.slot === item.slot ? inv.weapon : null);
    const upgrade = !owned || item.tier > owned.tier;
    if (upgrade) {
      slots[item.slot] = inv.weapon = { id: item.id, slot: item.slot, model: item.model, tier: item.tier, name: item.name };
    }
    return { applied: true, equipped: upgrade, slot: item.slot, model: item.model, ammoAdded: ammoAdd, label: upgrade ? item.name : `مهمات ${item.name} (+${ammoAdd})` };
  }
  if (item.type === 'ammo') {
    inv.ammo[item.slot] = (inv.ammo[item.slot] || 0) + item.quantity;
    return { applied: true, equipped: false, slot: item.slot, ammoAdded: item.quantity, label: `${item.name} (+${item.quantity})` };
  }
  if (item.type === 'armor') {
    const cur = inv.armor?.value || 0;
    if (cur >= item.quantity) return { applied: false, equipped: false };
    inv.armor = { id: item.id, tier: item.tier, value: item.quantity, max: item.quantity };
    return { applied: true, equipped: false, armor: inv.armor.value, label: item.name };
  }
  return { applied: false, equipped: false };
}

/**
 * Armor absorbs 60% of gunfire damage until depleted; storm damage bypasses
 * armor at the caller. Returns { hpDamage, absorbed, remaining }.
 */
export function absorbBrArmor(inv, amount) {
  const dmg = Number(amount) || 0;
  if (dmg <= 0 || !inv?.armor || inv.armor.value <= 0) {
    return { hpDamage: Math.max(0, dmg), absorbed: 0, remaining: inv?.armor?.value || 0 };
  }
  const absorbed = Math.min(inv.armor.value, dmg * 0.6);
  inv.armor.value = Math.max(0, inv.armor.value - absorbed);
  if (inv.armor.value <= 0.001) inv.armor = null;
  return {
    hpDamage: Math.max(0, dmg - absorbed),
    absorbed,
    remaining: inv.armor ? inv.armor.value : 0,
  };
}

/**
 * Plan BR map loot placements without touching arena ammo/health crates.
 * - Guarantees a Tier-1 weapon within ~4-5 m of each spawn point.
 * - Scatters additional weapons, ammo packs, and armor across open map spots,
 *   biasing Tier 2-3 gear closer to central / flag coordinates.
 */
export function planBrLootSpawns({ spawns = [], flags = [], pois = [], nav = null, bounds = 48, random = Math.random } = {}) {
  const rng = typeof random === 'function' ? random : Math.random;
  const pick = (arr) => arr[Math.floor(rng() * arr.length) % arr.length];
  const tier1Weapons = BR_LOOT_TABLE.filter(i => i.type === 'weapon' && i.tier === 1);
  const tier2Weapons = BR_LOOT_TABLE.filter(i => i.type === 'weapon' && i.tier === 2);
  const tier3Weapons = BR_LOOT_TABLE.filter(i => i.type === 'weapon' && i.tier === 3);
  const midWeapons = BR_LOOT_TABLE.filter(i => i.type === 'weapon' && i.tier >= 2);
  const ammoItems = BR_LOOT_TABLE.filter(i => i.type === 'ammo');
  const armorT1 = BR_LOOT_TABLE.filter(i => i.type === 'armor' && i.tier === 1);
  const armorHigh = BR_LOOT_TABLE.filter(i => i.type === 'armor' && i.tier >= 2);

  const placed = [];
  const farEnough = (x, z, minD = 3.5) => placed.every(p => Math.hypot(p.x - x, p.z - z) >= minD);
  const openPos = (x, z) => {
    if (!nav || typeof nav.nearestOpen !== 'function') return { x, z, y: 0 };
    if (typeof nav.cell === 'function' && typeof nav.position === 'function') {
      const pt = nav.nearestOpen(nav.cell({ x, z }), 0);
      if (!pt) return null;
      const w = nav.position(pt.x, pt.z);
      const y = typeof nav.heightAt === 'function' ? nav.heightAt(pt.x, pt.z) : 0;
      return { x: w.x, z: w.z, y };
    }
    const pt = nav.nearestOpen(x, z, 6, 0);
    return pt ? { x: pt.x, z: pt.z, y: pt.y || 0 } : null;
  };

  // 1. Starter weapon near every spawn so players/bots can arm right away.
  for (let i = 0; i < spawns.length; i++) {
    const s = spawns[i];
    const ang = (i * 2.1 + rng() * 0.8);
    const cand = openPos(s.x + Math.cos(ang) * 4.2, s.z + Math.sin(ang) * 4.2);
    if (!cand || !farEnough(cand.x, cand.z, 2.5)) continue;
    placed.push({ ...cand, item: tier1Weapons[i % tier1Weapons.length], poiTier: 'B' });
  }

  // 2. 3-tier POI loot clustering (S: high-tier, A: mid-tier, B: starter/ammo).
  for (let i = 0; i < pois.length; i++) {
    const poi = pois[i];
    const tier = poi.tier === 'S' || poi.tier === 'A' ? poi.tier : 'B';
    const count = tier === 'S' ? 3 : tier === 'A' ? 2 : 1;
    const rad = Math.max(4, (poi.radius || 14) * 0.6);
    for (let k = 0; k < count; k++) {
      const ang = (k / count) * Math.PI * 2 + rng() * 1.4;
      const dist = (0.25 + rng() * 0.7) * rad;
      const cand = openPos(poi.x + Math.cos(ang) * dist, poi.z + Math.sin(ang) * dist);
      if (!cand || !farEnough(cand.x, cand.z, 3)) continue;
      let item;
      if (tier === 'S') {
        item = k === 0 ? pick(tier3Weapons) : k === 1 ? pick(armorHigh) : pick(tier2Weapons);
      } else if (tier === 'A') {
        item = k === 0 ? pick(midWeapons) : pick([...ammoItems, ...armorT1]);
      } else {
        item = pick([...tier1Weapons, ...ammoItems, ...armorT1]);
      }
      placed.push({ ...cand, item, poiTier: tier, poiId: poi.id || poi.name });
    }
  }

  // 3. High-value loot near central/landmark flag spots.
  for (let i = 0; i < flags.length; i++) {
    const f = flags[i];
    const cand = openPos(f.x + (rng() - 0.5) * 3, f.z + (rng() - 0.5) * 3);
    if (!cand || !farEnough(cand.x, cand.z, 3)) continue;
    const item = i % 2 === 0 ? pick(midWeapons) : pick(armorHigh);
    placed.push({ ...cand, item });
  }

  // 4. Roaming field loot across open ground with a guaranteed minimum weapon ratio
  // so landing squads/solos are never stranded without firearms.
  const targetTotal = pois.length
    ? Math.max(28, Math.min(48, spawns.length * 2 + pois.length * 2))
    : Math.max(18, Math.min(28, spawns.length * 2 + 12));
  const half = Math.max(12, bounds - 4);
  for (let tries = 0; tries < 160 && placed.length < targetTotal; tries++) {
    const rx = (rng() * 2 - 1) * half;
    const rz = (rng() * 2 - 1) * half;
    const cand = openPos(rx, rz);
    if (!cand || !farEnough(cand.x, cand.z, 4.5)) continue;
    const weaponRatio = placed.length ? placed.filter(p => p.item.type === 'weapon').length / placed.length : 0;
    const roll = rng();
    const central = Math.hypot(cand.x, cand.z) < bounds * 0.45;
    let item;
    if (weaponRatio < 0.35 || roll < 0.4) item = pick(central ? midWeapons : tier1Weapons);
    else if (roll < 0.72) item = pick(ammoItems);
    else item = pick(central ? armorHigh : armorT1);
    placed.push({ ...cand, item });
  }

  return placed.filter(p => validateBrLoot(p.item));
}
