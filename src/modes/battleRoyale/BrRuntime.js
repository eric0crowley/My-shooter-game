// Battle Royale Core runtime bridge: owns the 3D storm cylinder, ground loot
// pickups, player BR inventory/armor/weapon equipping, storm damage ticks,
// and match termination — keeping src/main.js minimal and under its line cap.
import * as THREE from 'three';
import { StormRing } from './StormRing.js';
import { BR_LOOT_TABLE, absorbBrArmor, applyBrLoot, createBrInventory, planBrLootSpawns } from './BrLoot.js';
import { BR, BrMatchState } from './BrMatch.js';
import { pickFfaSpawn } from '../FreeForAll.js';
import { spawnFloorAt } from '../../core/collision.js';
import { BrTacticalMap } from '../../ui/BrTacticalMap.js';

export class BrRuntime {
  constructor() {
    this.storm = new StormRing();
    this.state = new BrMatchState();
    this.layout = null;
    this.inventory = createBrInventory();
    this.allowedSlots = new Set();
    this.loot = [];
    this.stormMesh = null;
    this.lootGroup = null;
    this.lootClock = 0;
    this.stormBannerAt = -9;
    this.lastDeathByStorm = false;
    this.bigMap = new BrTacticalMap();
  }

  isMapOpen() {
    return !!this.bigMap?.open;
  }

  toggleMap(opts = {}) {
    this.bigMap.toggle({ onClose: opts.requestLock });
  }

  syncNonBr(ctx) {
    this.clear();
    this.bigMap.ensureDom();
    if (ctx?.onMapClose) this.bigMap.onClose = ctx.onMapClose;
    this.bigMap.setContext(ctx);
  }

  ensureVisuals(scene) {
    this.bigMap.ensureDom();
    if (!scene) return;
    if (!this.stormMesh) {
      const geo = new THREE.CylinderGeometry(1, 1, 56, 48, 1, true);
      const mat = new THREE.MeshBasicMaterial({
        color: 0x38d8ff,
        transparent: true,
        opacity: 0.24,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      this.stormMesh = new THREE.Mesh(geo, mat);
      this.stormMesh.visible = false;
      this.stormMesh.frustumCulled = false;
      scene.add(this.stormMesh);
    }
    if (!this.lootGroup) {
      this.lootGroup = new THREE.Group();
      scene.add(this.lootGroup);
    }
  }

  clear() {
    this.lastDeathByStorm = false;
    if (this.stormMesh) this.stormMesh.visible = false;
    if (this.lootGroup) {
      while (this.lootGroup.children.length) {
        const child = this.lootGroup.children.pop();
        child.traverse?.((o) => { o.geometry?.dispose?.(); o.material?.dispose?.(); });
      }
    }
    this.loot = [];
    this.bigMap?.clear();
    if (typeof document !== 'undefined') document.body.classList.remove('br-in-storm');
  }

  buildLayout(world, enemyMgr, teamSpawns, pickFlagSpots) {
    const nav = enemyMgr.navigation;
    const spawns = teamSpawns(world, nav);
    const all = [];
    for (const p of [...spawns.ally, ...spawns.enemy]) {
      if (all.every(a => Math.hypot(a.x - p.x, a.z - p.z) > 4)) all.push({ x: p.x, z: p.z });
    }
    const flags = pickFlagSpots(nav, world.bounds, world.flagSpots);
    this.layout = { spawns: all, flags, centre: { x: 0, z: 0 } };
    return this.layout;
  }

  spawnLootEntry(spot, colliders) {
    const floorY = spawnFloorAt(spot.x, spot.z, colliders);
    const entry = { x: spot.x, y: floorY, z: spot.z, item: spot.item, active: true, mesh: null };
    if (this.lootGroup) {
      const root = new THREE.Group();
      root.position.set(spot.x, floorY + 0.04, spot.z);
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(0.42, 0.56, 20),
        new THREE.MeshBasicMaterial({ color: spot.item.color || 0x5cc9ff, side: THREE.DoubleSide, transparent: true, opacity: 0.85, depthWrite: false }),
      );
      ring.rotation.x = -Math.PI / 2;
      root.add(ring);

      const boxGeo = spot.item.type === 'weapon'
        ? new THREE.BoxGeometry(0.58, 0.2, 0.22)
        : spot.item.type === 'armor'
          ? new THREE.BoxGeometry(0.42, 0.42, 0.22)
          : new THREE.BoxGeometry(0.32, 0.24, 0.32);
      const box = new THREE.Mesh(
        boxGeo,
        new THREE.MeshStandardMaterial({
          color: spot.item.color || 0x5cc9ff,
          emissive: spot.item.color || 0x5cc9ff,
          emissiveIntensity: 0.45,
          roughness: 0.35,
          metalness: 0.25,
        }),
      );
      box.position.y = 0.42;
      root.add(box);
      entry.mesh = root;
      entry.box = box;
      this.lootGroup.add(root);
    }
    this.loot.push(entry);
    return entry;
  }

  start(opts) {
    const { world, scene, enemyMgr, player, weapon, grenades, combatFeed, soundEffects, teamSpawns, pickFlagSpots, armPlayerShield, scheduleMatchEffect } = opts;
    this.clear();
    this.ensureVisuals(scene);
    // BR never uses arena health/ammo/grenade crates (LootRules.js).
    for (const p of world.pickups || []) {
      p.active = false;
      if (p.mesh) p.mesh.visible = false;
    }

    const layout = this.buildLayout(world, enemyMgr, teamSpawns, pickFlagSpots);
    this.storm.reset(world.bounds);
    const planned = planBrLootSpawns({
      spawns: layout.spawns,
      flags: layout.flags,
      pois: world.brPois || [],
      nav: enemyMgr.navigation,
      bounds: world.bounds,
    });
    for (const spot of planned) this.spawnLootEntry(spot, world.colliders);

    this.inventory = createBrInventory();
    this.allowedSlots.clear();
    this.lootClock = 0;
    this.stormBannerAt = -9;
    this.lastDeathByStorm = false;

    enemyMgr.start('br', {
      state: this.state,
      layout: {
        ...layout,
        storm: this.storm,
        loot: this.loot,
        onLootPicked: (entry) => this.consumeLoot(entry),
        onBotEliminated: (bot, killerId, ev) => this.handleBotEliminated(bot, killerId, ev, world.colliders, combatFeed),
      },
    });
    this.state.reset([
      { id: 'player', name: 'تو' },
      ...enemyMgr.enemies.filter(e => e.brId).map(e => ({ id: e.brId, name: e.sndName })),
    ]);

    const threats = enemyMgr.enemies.filter(e => e.alive).map(e => e.group.position);
    const pSpot = pickFfaSpawn(layout.spawns, threats, { fallback: { x: 0, z: 0 } });
    player.reset(new THREE.Vector3(pSpot.x, world.playerSpawn.y, pSpot.z), 0);
    player.health = player.maxHealth;
    player.armorFilter = (amount) => absorbBrArmor(this.inventory, amount).hpDamage;
    armPlayerShield();

    weapon.allowedSlots = this.allowedSlots;
    weapon.ammoSupply = this.inventory.ammo;
    for (const w of weapon.weapons) w.ammo = 0;
    weapon.setUnarmed(true);
    grenades.count = 0;
    this.syncStormMesh();

    scheduleMatchEffect(() => {
      combatFeed.showBanner('بتل رویال · ۸ نفر', 'سلاح و زره بردار و در دایره بمان', 'wave');
    }, 400);
    this.bigMap.onClose = opts?.onMapClose || this.bigMap.onClose;
    this.bigMap.setContext({
      world,
      camera: player.camera,
      storm: this.storm,
      loot: this.loot,
      inventory: this.inventory,
      weapon,
      aliveCount: this.state.aliveCount,
      totalCount: this.state.totalCount,
      mode: 'br',
    });
    void soundEffects;
  }

  consumeLoot(entry) {
    entry.active = false;
    if (entry.mesh) entry.mesh.visible = false;
  }

  handleBotEliminated(bot, killerId, ev, colliders, combatFeed) {
    if (!ev) return;
    // Drop a useful piece of gear where the bot fell.
    const dropPool = BR_LOOT_TABLE.filter(i => i.tier >= 2 || i.type === 'armor');
    const item = dropPool[bot.slot % dropPool.length];
    if (item) this.spawnLootEntry({ x: bot.group.position.x, z: bot.group.position.z, item }, colliders);
    if (ev.killer?.id === 'player') {
      combatFeed.showBanner(`حذف ${bot.sndName}`, `${ev.aliveCount} بازمانده`, 'clear');
    }
  }

  equipPickedWeapon(weapon, item) {
    const savedAmmo = weapon.weapons.map(w => w.ammo);
    const prevIdx = weapon.weapons.findIndex(w => w.id === item.slot);
    const prevMag = prevIdx >= 0 ? savedAmmo[prevIdx] : 0;
    const loadout = JSON.parse(JSON.stringify(weapon.loadout || {}));
    loadout[item.slot] = { ...(loadout[item.slot] || {}), model: item.model };
    weapon.setLoadout(loadout, { deferViewBuild: true });
    weapon.weapons.forEach((w, i) => {
      if (w.id !== item.slot) w.ammo = savedAmmo[i];
    });
    const idx = weapon.weapons.findIndex(w => w.id === item.slot);
    if (idx < 0) return;
    const target = weapon.weapons[idx];
    const overflow = Math.max(0, prevMag - target.mag);
    if (overflow > 0) this.inventory.ammo[item.slot] = (this.inventory.ammo[item.slot] || 0) + overflow;
    target.ammo = Math.min(prevMag, target.mag);
    const need = Math.max(0, target.mag - target.ammo);
    const take = Math.min(need, this.inventory.ammo[item.slot] || 0);
    target.ammo += take;
    this.inventory.ammo[item.slot] = Math.max(0, (this.inventory.ammo[item.slot] || 0) - take);
    weapon.setUnarmed(false);
    if (weapon.index !== idx) weapon.switchTo(idx);
    else weapon.buildViewModel();
  }

  syncStormMesh() {
    if (!this.stormMesh) return;
    const snap = this.storm.snapshot();
    const visible = snap.radius > 0.25;
    this.stormMesh.visible = visible;
    if (!visible) return;
    this.stormMesh.position.set(snap.center.x, 22, snap.center.z);
    this.stormMesh.scale.set(snap.radius, 1, snap.radius);
  }

  update(dt, { camera, player, weapon, enemyMgr, combatFeed, soundEffects, endGame, updateHud }) {
    this.lootClock += dt;
    for (const entry of this.loot) {
      if (!entry.active || !entry.box) continue;
      entry.box.rotation.y += dt * 1.9;
      entry.box.position.y = 0.42 + Math.sin(this.lootClock * 3 + entry.x) * 0.08;
    }

    if (player.alive !== false) {
      const px = camera.position.x, pz = camera.position.z;
      const eye = typeof player.eyeNow === 'function' ? player.eyeNow() : (player.eyeHeight || 1.7);
      const py = Number.isFinite(player.feetY) ? player.feetY : (camera.position.y - eye);
      for (const entry of this.loot) {
        if (!entry.active) continue;
        if (Math.hypot(entry.x - px, entry.z - pz) > 1.85 || Math.abs((entry.y || 0) - py) > 1.8) continue;
        const wasUnarmed = !!weapon.unarmed;
        const res = applyBrLoot(this.inventory, entry.item);
        if (!res.applied) continue;
        this.consumeLoot(entry);
        soundEffects.pickup();
        if (entry.item.type === 'weapon') {
          this.allowedSlots.add(entry.item.slot);
          if (wasUnarmed || res.equipped) this.equipPickedWeapon(weapon, entry.item);
        }
        combatFeed.showBanner('غارت شد', res.label, 'streak');
        updateHud();
        break;
      }
    }

    const stormEv = this.storm.update(dt);
    this.syncStormMesh();
    if (stormEv.phaseChanged) {
      if (stormEv.shrinking) {
        combatFeed.showBanner('حلقه کوچک می‌شود!', 'به سمت منطقهٔ امن حرکت کن', 'wave');
        soundEffects.tone(540, .2, 'sawtooth', .04, 380);
      } else if (stormEv.state === 'wait') {
        combatFeed.showBanner(`حلقه ${this.storm.phase + 1}`, 'منطقهٔ امن جدید روی رادار مشخص شد', 'clear');
      }
    }

    for (const ev of this.state.update(dt)) {
      if (ev.type === 'live') {
        combatFeed.showBanner('برو!', 'بتل رویال شروع شد', 'clear');
        soundEffects.matchStart();
      } else if (ev.type === 'over') {
        const won = ev.winner === 'player';
        endGame({ br: { place: won ? 1 : this.state.stats('player').place, total: BR.size, won, kills: enemyMgr.kills } });
        return;
      }
    }

    if (this.state.phase === 'live' && player.alive !== false) {
      const px = camera.position.x, pz = camera.position.z;
      const inStorm = !this.storm.contains(px, pz);
      if (typeof document !== 'undefined') document.body.classList.toggle('br-in-storm', inStorm);
      const dmg = this.storm.damageAt(px, pz, dt);
      if (dmg > 0) {
        const wasAlive = player.alive !== false && player.health > 0;
        if (wasAlive) this.lastDeathByStorm = true;
        player.damage(dmg, null, { bypassArmor: true, bypassShield: true });
        if (player.alive !== false && player.health > 0) this.lastDeathByStorm = false;
        if (this.state.elapsed - this.stormBannerAt > 4.5 && player.alive) {
          this.stormBannerAt = this.state.elapsed;
          combatFeed.showBanner('درون طوفان!', 'به داخل حلقهٔ آبی بدو', 'wave');
        }
      }
    } else if (typeof document !== 'undefined') {
      document.body.classList.remove('br-in-storm');
    }

    if (this.state.over) {
      const won = this.state.winner === 'player';
      endGame({ br: { place: won ? 1 : this.state.stats('player').place, total: BR.size, won, kills: enemyMgr.kills } });
      return;
    }
    if (this.state.phase === 'live') updateHud();
    this.bigMap.setContext({
      world: this.bigMap.context?.world,
      camera,
      storm: this.storm,
      loot: this.loot,
      inventory: this.inventory,
      weapon,
      aliveCount: this.state.aliveCount,
      totalCount: this.state.totalCount,
      mode: 'br',
    });
    this.bigMap.update(dt);
  }

  onPlayerDeath({ soundEffects, scoreKeeper, clearInput, weapon, enemyMgr, matchStats, statsActor, combatFeed, endGame }) {
    soundEffects.death();
    scoreKeeper.died();
    clearInput();
    weapon.setTrigger(false);
    const stormDeath = this.lastDeathByStorm;
    this.lastDeathByStorm = false;
    const by = stormDeath ? null : enemyMgr.lastAttacker;
    matchStats.playerDied(statsActor(by));
    const killerId = by?.brId || null;
    if (by?.sndName) combatFeed.botKill(by.sndName, 'تو', { killerAlly: false });
    else if (stormDeath) combatFeed.showBanner('طوفان!', 'در طوفان حذف شدی', 'wave');
    const ev = this.state.eliminate('player', killerId);
    endGame({ br: { place: ev?.place || this.state.aliveCount + 1, total: BR.size, won: false, kills: enemyMgr.kills } });
  }

  hudStats() {
    return this.state.stats('player', this.storm.snapshot(), this.inventory.armor?.value || 0);
  }

  radarExtra() {
    return {
      storm: this.storm.snapshot(),
      waypoint: this.bigMap?.waypoint || null,
      lootPickups: this.loot.filter(p => p.active).map(p => ({
        position: { x: p.x, z: p.z },
        color: `#${(p.item.color || 0x5cc9ff).toString(16).padStart(6, '0')}`,
      })),
    };
  }
}
