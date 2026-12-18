// Roadmap 2.2 — Secondary fire modes without touching protected Weapon.js:
// - rifle:   auto <-> 3-round burst (0.065s intra-burst, tighter spread)
// - shotgun: buckshot <-> slug (single high-accuracy round for 20-40m)
// - pistol:  semi <-> rapid double-tap (0.085s intra-burst, 2 rounds)
// - sniper:  single bolt-action mode

export const SECONDARY_MODES = Object.freeze({
  rifle: Object.freeze({
    primary: Object.freeze({ id: 'auto', labelFa: 'خودکار', labelEn: 'AUTO' }),
    secondary: Object.freeze({
      id: 'burst3',
      labelFa: '۳ تیره',
      labelEn: 'BURST×3',
      burstCount: 3,
      burstGap: 0.065,
      burstCooldown: 0.24,
      spreadScale: 0.72,
      damageScale: 1,
    }),
  }),
  shotgun: Object.freeze({
    primary: Object.freeze({ id: 'buckshot', labelFa: 'ساچمه', labelEn: 'BUCK' }),
    secondary: Object.freeze({
      id: 'slug',
      labelFa: 'اسلاگ',
      labelEn: 'SLUG',
      pellets: 1,
      damageScale: 6.24, // 12.5 * 6.24 = 78 base damage (112.5 -> 78 single accurate slug)
      spreadAbs: 0.008,
      range: 72,
      falloff: Object.freeze([16, 48, 0.55]),
      fireRateScale: 1.1,
    }),
  }),
  pistol: Object.freeze({
    primary: Object.freeze({ id: 'semi', labelFa: 'تک‌تیر', labelEn: 'SEMI' }),
    secondary: Object.freeze({
      id: 'double',
      labelFa: 'دوتیر',
      labelEn: '×2 TAP',
      burstCount: 2,
      burstGap: 0.085,
      burstCooldown: 0.28,
      spreadScale: 1.15,
      damageScale: 0.85,
    }),
  }),
  sniper: Object.freeze({
    primary: Object.freeze({ id: 'bolt', labelFa: 'تک‌تیر', labelEn: 'BOLT' }),
    secondary: null,
  }),
});

export class SecondaryFireController {
  constructor(weapon) {
    this.weapon = weapon;
    this.activeBySlot = new Map(); // slotId -> boolean (true = secondary active)
    this.baseSnapshots = new WeakMap(); // weapon profile object -> original stats
    this.burstWeapon = null;
    this.pendingShots = 0;
    this.burstTimer = 0;
    this.suppressBurstTrigger = false;
  }

  captureBase(w) {
    if (!w) return null;
    let snap = this.baseSnapshots.get(w);
    if (!snap || snap.revision !== w.profileRevision) {
      snap = {
        revision: w.profileRevision,
        auto: !!w.auto,
        damage: w.damage,
        pellets: w.pellets || 1,
        spread: w.spread,
        range: w.range,
        falloff: Array.isArray(w.falloff) ? [...w.falloff] : null,
        fireRate: w.fireRate,
      };
      this.baseSnapshots.set(w, snap);
    }
    return snap;
  }

  /** Refresh snapshots and re-apply selected modes after Weapon.setLoadout() / Weapon.reset(). */
  syncAll() {
    this.cancelBurst();
    for (const w of this.weapon?.weapons || []) {
      if (!w) continue;
      this.captureBase(w);
      this.applyToWeapon(w);
    }
  }

  hasSecondary(slotId = this.weapon?.current?.id) {
    return !!SECONDARY_MODES[slotId]?.secondary;
  }

  isSecondary(slotId = this.weapon?.current?.id) {
    return !!this.activeBySlot.get(slotId) && this.hasSecondary(slotId);
  }

  modeInfo(slotId = this.weapon?.current?.id, lang = 'fa') {
    const spec = SECONDARY_MODES[slotId] || SECONDARY_MODES.rifle;
    const sec = this.isSecondary(slotId);
    const entry = sec && spec.secondary ? spec.secondary : spec.primary;
    return {
      slotId,
      hasSecondary: !!spec.secondary,
      secondaryActive: sec,
      modeId: entry.id,
      label: lang === 'en' ? entry.labelEn : entry.labelFa,
    };
  }

  applyToWeapon(w) {
    if (!w) return;
    const snap = this.captureBase(w);
    const spec = SECONDARY_MODES[w.id];
    const secActive = this.isSecondary(w.id);

    // Restore base stats first
    w.auto = snap.auto;
    w.damage = snap.damage;
    w.pellets = snap.pellets;
    w.spread = snap.spread;
    w.range = snap.range;
    w.falloff = snap.falloff ? [...snap.falloff] : w.falloff;
    w.fireRate = snap.fireRate;
    w.altMode = spec?.primary?.id || 'primary';

    if (!secActive || !spec?.secondary) return;
    const m = spec.secondary;
    w.altMode = m.id;
    if (m.burstCount) {
      w.auto = false;
      if (m.spreadScale) w.spread = Number((snap.spread * m.spreadScale).toFixed(5));
      if (m.damageScale && m.damageScale !== 1) w.damage = Number((snap.damage * m.damageScale).toFixed(4));
      return;
    }
    if (m.id === 'slug') {
      w.pellets = m.pellets;
      w.damage = Number((snap.damage * m.damageScale).toFixed(4));
      w.spread = m.spreadAbs;
      w.range = Math.max(snap.range || 40, m.range);
      w.falloff = [...m.falloff];
      w.fireRate = Number((snap.fireRate * m.fireRateScale).toFixed(4));
    }
  }

  toggle(slotId = this.weapon?.current?.id) {
    if (!slotId || !this.hasSecondary(slotId)) {
      return { changed: false, ...this.modeInfo(slotId) };
    }
    this.cancelBurst();
    const next = !this.isSecondary(slotId);
    this.activeBySlot.set(slotId, next);
    const w = this.weapon?.weapons?.find(item => item.id === slotId);
    if (w) this.applyToWeapon(w);
    return { changed: true, ...this.modeInfo(slotId) };
  }

  resetModes() {
    this.cancelBurst();
    this.activeBySlot.clear();
    for (const w of this.weapon?.weapons || []) this.applyToWeapon(w);
  }

  cancelBurst() {
    this.burstWeapon = null;
    this.pendingShots = 0;
    this.burstTimer = 0;
  }

  /** Called from Weapon.onShot when a shot fires. Schedules follow-up burst shots when active. */
  onShot(slotId) {
    if (this.suppressBurstTrigger) return;
    const w = this.weapon?.current;
    if (!w || w.id !== slotId || !this.isSecondary(slotId)) return;
    const m = SECONDARY_MODES[slotId]?.secondary;
    if (!m?.burstCount || m.burstCount <= 1) return;
    if (w.ammo <= 0 || w.reloading) {
      this.cancelBurst();
      return;
    }
    this.burstWeapon = w;
    this.pendingShots = Math.min(m.burstCount - 1, w.ammo);
    this.burstTimer = m.burstGap;
    // If no follow-up rounds remain in magazine, still enforce burst cadence cooldown.
    if (this.pendingShots === 0) {
      w.cooldown = Math.max(w.cooldown || 0, m.burstCooldown);
    }
  }

  /** Advance active burst sequence inside the simulation step. */
  update(dt) {
    if (!Number.isFinite(dt) || dt <= 0) return;
    const w = this.burstWeapon;
    if (!w || this.pendingShots <= 0) return;
    if (!this.weapon || this.weapon.current !== w || w.reloading || w.ammo <= 0 || this.weapon.unarmed || this.weapon.busy || (this.weapon.canFire && !this.weapon.canFire())) {
      this.cancelBurst();
      return;
    }
    const m = SECONDARY_MODES[w.id]?.secondary;
    if (!m?.burstCount) {
      this.cancelBurst();
      return;
    }
    this.burstTimer -= dt;
    while (this.pendingShots > 0 && this.burstTimer <= 0) {
      if (this.weapon.current !== w || w.reloading || w.ammo <= 0 || this.weapon.unarmed || this.weapon.busy || (this.weapon.canFire && !this.weapon.canFire())) {
        this.cancelBurst();
        return;
      }
      w.cooldown = 0;
      this.suppressBurstTrigger = true;
      try {
        this.weapon.fire();
      } finally {
        this.suppressBurstTrigger = false;
      }
      // A synchronous kill can replace the tier and cancel this burst in fire().
      if (this.burstWeapon !== w || this.pendingShots <= 0) return;
      this.pendingShots--;
      if (this.pendingShots > 0 && w.ammo > 0) {
        this.burstTimer += m.burstGap;
      } else {
        w.cooldown = Math.max(w.cooldown || 0, m.burstCooldown);
        this.cancelBurst();
        return;
      }
    }
  }
}
