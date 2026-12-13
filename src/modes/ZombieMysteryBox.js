// C4-Z / Z1 — Pure Zombie survival economy, Mystery Box, Supply Shop,
// fair kill loot drops (with pity protection & cap), armor absorption,
// and Wave-5 Extraction milestone. Zero Three.js or DOM dependencies.

export const ZOMBIE_TARGET_WAVES = 5;
export const ZOMBIE_MAX_DROPS = 3;
export const ZOMBIE_DROP_LIFETIME = 18;
export const ZOMBIE_DROP_RADIUS = 1.45;
export const ZOMBIE_DOUBLE_DURATION = 15;
export const ZOMBIE_PITY_KILLS = 8;

export const ZOMBIE_COSTS = Object.freeze({
  mysteryBox: 450,
  ammo: 200,
  armor: 250,
  medkit: 220,
  grenade: 180,
});

export const ZOMBIE_MYSTERY_POOL = Object.freeze([
  Object.freeze({ slot: 'shotgun', model: 'pump', name: 'شات‌گان پمپی', tier: 'rare', weight: 20 }),
  Object.freeze({ slot: 'shotgun', model: 'classic', name: 'شات‌گان دو لول', tier: 'epic', weight: 14 }),
  Object.freeze({ slot: 'rifle', model: 'ak47', name: 'کلاشینکف', tier: 'rare', weight: 20 }),
  Object.freeze({ slot: 'rifle', model: 'm4a1', name: 'M4A1', tier: 'rare', weight: 18 }),
  Object.freeze({ slot: 'rifle', model: 'carbine', name: 'کارباین OS-4', tier: 'epic', weight: 14 }),
  Object.freeze({ slot: 'sniper', model: 'r700', name: 'تک‌تیرانداز R700', tier: 'legendary', weight: 8 }),
  Object.freeze({ slot: 'pistol', model: 'deagle', name: 'دیزرت ایگل', tier: 'epic', weight: 12 }),
]);

const ROLE_CREDITS = Object.freeze({
  walker: 50,
  stalker: 65,
  caller: 90,
  screamer: 110,
  spitter: 120,
  breaker: 140,
  mutant: 150,
  tank: 200,
});

const DROP_TABLE = Object.freeze([
  Object.freeze({ type: 'ammo', label: 'خشاب کامل', color: 0xffc85c, weight: 32 }),
  Object.freeze({ type: 'armor', label: 'زره +۳۵', color: 0x5cc4ff, weight: 26 }),
  Object.freeze({ type: 'heal', label: 'کمک‌اولیه +۳۰', color: 0x5ee68a, weight: 24 }),
  Object.freeze({ type: 'double', label: 'امتیاز ۲ برابر', color: 0xc878ff, weight: 18 }),
]);

function pickWeighted(entries, random) {
  let total = 0;
  for (let i = 0; i < entries.length; i++) total += entries[i].weight;
  const u = Math.max(0, Math.min(0.999999, Number(random()) || 0));
  let x = u * (total || 1);
  for (let i = 0; i < entries.length; i++) {
    x -= entries[i].weight;
    if (x <= 0) return entries[i];
  }
  return entries[entries.length - 1];
}

export class ZombieMysteryBoxState {
  constructor() {
    this.reset();
  }

  reset() {
    this.credits = 300;
    this.totalEarned = 300;
    this.totalSpent = 0;
    this.armor = 0;
    this.doublePointsLeft = 0;
    this.killsSinceDrop = 0;
    this.spins = 0;
    this.purchases = 0;
    this.overchargedSlots = new Set();
    this.drops = [];
    this.nextDropId = 1;
    this.victoryReached = false;
  }

  isOvercharged(slot) {
    return this.overchargedSlots.has(slot);
  }

  earnKill({ role = 'walker', headshot = false } = {}) {
    const base = (ROLE_CREDITS[role] ?? ROLE_CREDITS.walker) + (headshot ? 25 : 0);
    const mult = this.doublePointsLeft > 0 ? 2 : 1;
    const gained = base * mult;
    this.credits += gained;
    this.totalEarned += gained;
    return gained;
  }

  earnWaveClear(wave) {
    const level = Math.max(1, Math.floor(Number(wave) || 1));
    const gained = 150 * level;
    this.credits += gained;
    this.totalEarned += gained;
    if (level >= ZOMBIE_TARGET_WAVES) this.victoryReached = true;
    return { gained, victory: level >= ZOMBIE_TARGET_WAVES };
  }

  absorbDamage(amount) {
    if (!(amount > 0) || this.armor <= 0) return amount;
    const absorbed = Math.min(this.armor, amount * 0.55);
    this.armor = Math.max(0, this.armor - absorbed);
    return Math.max(0, amount - absorbed);
  }

  spinMysteryBox(currentLoadout = {}, activeSlot = 'rifle', random = Math.random) {
    const cost = ZOMBIE_COSTS.mysteryBox;
    if (this.credits < cost) return { ok: false, reason: 'funds', needed: cost - this.credits };

    const activeModel = currentLoadout?.[activeSlot]?.model || null;
    const candidates = ZOMBIE_MYSTERY_POOL.filter((entry) => {
      const sameActive = entry.slot === activeSlot && entry.model === activeModel;
      return !sameActive || !this.overchargedSlots.has(entry.slot);
    });
    const pool = candidates.length ? candidates : ZOMBIE_MYSTERY_POOL;
    const picked = pickWeighted(pool, random);

    this.credits -= cost;
    this.totalSpent += cost;
    this.spins++;

    const alreadyModel = currentLoadout?.[picked.slot]?.model === picked.model;
    const rollOvercharge = alreadyModel || (Number(random()) || 0) < 0.22;
    let overchargedNow = false;
    if (rollOvercharge && !this.overchargedSlots.has(picked.slot)) {
      this.overchargedSlots.add(picked.slot);
      overchargedNow = true;
    }

    return {
      ok: true,
      cost,
      slot: picked.slot,
      model: picked.model,
      name: picked.name,
      tier: picked.tier,
      overcharged: this.overchargedSlots.has(picked.slot),
      overchargedNow,
    };
  }

  buyShopItem(itemId, state = {}) {
    const cost = ZOMBIE_COSTS[itemId];
    if (!cost || itemId === 'mysteryBox') return { ok: false, reason: 'unknown' };
    if (this.credits < cost) return { ok: false, reason: 'funds', needed: cost - this.credits };

    if (itemId === 'ammo') {
      if (!state.needsAmmo && (state.grenadeCount >= (state.grenadeMax || 0))) {
        return { ok: false, reason: 'full' };
      }
      this.credits -= cost; this.totalSpent += cost; this.purchases++;
      return { ok: true, itemId, cost, label: 'خشاب و مهمات کامل شد' };
    }

    if (itemId === 'armor') {
      if (this.armor >= 100) return { ok: false, reason: 'full' };
      this.credits -= cost; this.totalSpent += cost; this.purchases++;
      this.armor = Math.min(100, this.armor + 50);
      return { ok: true, itemId, cost, armor: this.armor, label: `زره +۵۰ (${Math.round(this.armor)}/۱۰۰)` };
    }

    if (itemId === 'medkit') {
      const hp = Number(state.health) || 0;
      const maxHp = Number(state.maxHealth) || 100;
      if (hp >= maxHp) return { ok: false, reason: 'full' };
      this.credits -= cost; this.totalSpent += cost; this.purchases++;
      const heal = Math.min(45, maxHp - hp);
      return { ok: true, itemId, cost, heal, label: `کمک‌اولیه (+${Math.round(heal)} سلامتی)` };
    }

    if (itemId === 'grenade') {
      const count = Number(state.grenadeCount) || 0;
      const max = Number(state.grenadeMax) || 0;
      if (count >= max) return { ok: false, reason: 'full' };
      this.credits -= cost; this.totalSpent += cost; this.purchases++;
      return { ok: true, itemId, cost, count: Math.min(2, max - count), label: 'بسته نارنجک (+۲)' };
    }

    return { ok: false, reason: 'unknown' };
  }

  maybeSpawnDrop({ role = 'walker', x = 0, y = 0, z = 0, random = Math.random } = {}) {
    this.killsSinceDrop++;
    const guaranteed = role === 'breaker' || role === 'tank' || this.killsSinceDrop >= ZOMBIE_PITY_KILLS;
    if (!guaranteed && (Number(random()) || 0) >= 0.18) return null;
    if (this.drops.length >= ZOMBIE_MAX_DROPS) {
      if (!guaranteed) return null;
      this.drops.shift();
    }
    this.killsSinceDrop = 0;
    const picked = pickWeighted(DROP_TABLE, random);
    const drop = {
      id: this.nextDropId++,
      type: picked.type,
      label: picked.label,
      color: picked.color,
      x,
      y,
      z,
      life: ZOMBIE_DROP_LIFETIME,
    };
    this.drops.push(drop);
    return drop;
  }

  collectDrop(drop, state = {}) {
    if (!drop) return { applied: false };
    if (drop.type === 'ammo') {
      return { applied: true, type: 'ammo', refillAmmo: true, addGrenades: 1, label: 'ماکس مهمات!' };
    }
    if (drop.type === 'armor') {
      if (this.armor >= 100) return { applied: false };
      this.armor = Math.min(100, this.armor + 35);
      return { applied: true, type: 'armor', armor: this.armor, label: 'زره +۳۵' };
    }
    if (drop.type === 'heal') {
      const hp = Number(state.health) || 0;
      const maxHp = Number(state.maxHealth) || 100;
      if (hp >= maxHp) return { applied: false };
      const heal = Math.min(30, maxHp - hp);
      return { applied: true, type: 'heal', heal, label: `سلامتی +${Math.round(heal)}` };
    }
    if (itemIsDouble(drop.type)) {
      this.doublePointsLeft = ZOMBIE_DOUBLE_DURATION;
      return { applied: true, type: 'double', duration: ZOMBIE_DOUBLE_DURATION, label: 'امتیاز ۲ برابر (۱۵ ثانیه)' };
    }
    return { applied: false };
  }

  step(dt, playerPos = null, playerState = {}, onCollect = null) {
    if (dt > 0 && this.doublePointsLeft > 0) {
      this.doublePointsLeft = Math.max(0, this.doublePointsLeft - dt);
    }
    for (let i = this.drops.length - 1; i >= 0; i--) {
      const drop = this.drops[i];
      drop.life -= dt;
      if (drop.life <= 0) {
        this.drops.splice(i, 1);
        continue;
      }
      if (!playerPos || playerState.alive === false) continue;
      if (Math.hypot(playerPos.x - drop.x, playerPos.z - drop.z) > ZOMBIE_DROP_RADIUS) continue;
      if (Math.abs((playerPos.y || 0) - (drop.y + 0.8)) > 2.3) continue;
      const res = this.collectDrop(drop, playerState);
      if (res.applied) {
        this.drops.splice(i, 1);
        onCollect?.(res, drop);
      }
    }
  }
}

function itemIsDouble(type) {
  return type === 'double';
}
