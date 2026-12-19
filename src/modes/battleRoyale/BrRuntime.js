import { inputHint } from '../../ui/InputHint.js';
// Battle Royale Core runtime bridge: owns the 3D storm cylinder, ground loot
// pickups, player BR inventory/armor/weapon equipping, 4-player squad
// downed/revive flow, storm damage ticks, and match termination.
import * as THREE from 'three';
import { StormRing } from './StormRing.js';
import { BR_LOOT_TABLE, absorbBrArmor, applyBrLoot, createBrInventory, planBrLootSpawns } from './BrLoot.js';
import { BR, BR_SQUAD, BrMatchState, canReviveLineOfSight } from './BrMatch.js';
import { BrDrop } from './BrDrop.js';
import { pickFfaSpawn } from '../FreeForAll.js';
import { spawnFloorAt } from '../../core/collision.js';
import { BrTacticalMap } from '../../ui/BrTacticalMap.js';

function clusterSpawns(anchor, offsets, nav, bounds = 48) {
  const lim = Math.max(8, bounds - 3);
  return offsets.map((off) => {
    const rx = Math.max(-lim, Math.min(lim, anchor.x + off.x));
    const rz = Math.max(-lim, Math.min(lim, anchor.z + off.z));
    if (nav && typeof nav.nearestOpen === 'function' && typeof nav.cell === 'function' && typeof nav.position === 'function') {
      const pt = nav.nearestOpen(nav.cell({ x: rx, z: rz }), 0);
      if (pt) return nav.position(pt.x, pt.z);
    }
    return { x: rx, z: rz };
  });
}

export class BrRuntime {
  constructor() {
    this.storm = new StormRing();
    this.state = new BrMatchState();
    this.layout = null;
    this.squad = true;
    this.playerDowned = false;
    this.inventory = createBrInventory();
    this.allowedSlots = new Set();
    this.loot = [];
    this.stormMesh = null;
    this.lootGroup = null;
    this.lootClock = 0;
    this.stormBannerAt = -9;
    this.lastDeathByStorm = false;
    this.bigMap = new BrTacticalMap();
    this.drop = new BrDrop();
    this.world = null;
    this.boundPlayer = null;
    this._armPlayerShield = null;
    this._playerAirStepped = false;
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
      const geo = new THREE.CylinderGeometry(1, 1, 56, 48, 8, true);
      const pos = geo.getAttribute('position');
      const colors = new Float32Array(pos.count * 4);
      for (let i = 0; i < pos.count; i++) {
        colors.set([1, 1, 1, 1 - THREE.MathUtils.smoothstep(pos.getY(i), -14, 28)], i * 4);
      }
      geo.setAttribute('color', new THREE.BufferAttribute(colors, 4));
      const mat = new THREE.MeshBasicMaterial({
        color: 0x38d8ff, vertexColors: true,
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
    this.pendingElimination = null;
    this.lastDeathByStorm = false;
    this.playerDowned = false;
    this._playerAirStepped = false;
    if (this.boundPlayer) this.boundPlayer.airborneUpdate = null;
    this.drop?.clear();
    if (this.stormMesh) this.stormMesh.visible = false;
    if (this.lootGroup) {
      while (this.lootGroup.children.length) {
        const child = this.lootGroup.children.pop();
        child.traverse?.((o) => { o.geometry?.dispose?.(); o.material?.dispose?.(); });
      }
    }
    this.loot = [];
    this.bigMap?.clear();
    if (typeof document !== 'undefined') {
      document.body.classList.remove('br-in-storm');
      const act = document.getElementById('snd-action');
      if (act && document.body.classList.contains('br-mode')) {
        act.classList.remove('on', 'defuse');
        act.style.setProperty('--p', '0');
      }
    }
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

  spawnLootEntry(spot, colliders, nav = null) {
    let lx = spot.x, lz = spot.z;
    let floorY = spawnFloorAt(lx, lz, colliders);
    const isBlocked = (x, y, z) => (colliders || []).some(b => !b.floor && !b.barrel && (b.minY || 0) <= y + 0.9 && (b.maxY ?? Infinity) > y + 0.3 && x >= b.minX - 0.35 && x <= b.maxX + 0.35 && z >= b.minZ - 0.35 && z <= b.maxZ + 0.35);
    if ((floorY > 3.1 || isBlocked(lx, floorY, lz)) && nav && typeof nav.nearestOpen === 'function' && typeof nav.cell === 'function' && typeof nav.position === 'function') {
      const pt = nav.nearestOpen(nav.cell({ x: lx, z: lz }), 0);
      if (pt) {
        const w = nav.position(pt.x, pt.z);
        const ny = spawnFloorAt(w.x, w.z, colliders);
        if (ny <= 3.1 && !isBlocked(w.x, ny, w.z)) { lx = w.x; lz = w.z; floorY = ny; }
      }
    }
    const entry = { x: lx, y: floorY, z: lz, item: spot.item, active: true, mesh: null };
    if (this.lootGroup) {
      const root = new THREE.Group();
      root.position.set(lx, floorY + 0.04, lz);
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
    this.squad = opts.squad !== false;
    this.playerDowned = false;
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
    for (const spot of planned) this.spawnLootEntry(spot, world.colliders, enemyMgr.navigation);

    this.inventory = createBrInventory();
    this.allowedSlots.clear();
    this.lootClock = 0;
    this.stormBannerAt = -9;
    this.lastDeathByStorm = false;

    const allyAnchor = layout.spawns[0] || { x: -16, z: -16 };
    let enemyAnchor = layout.spawns[1] || { x: -allyAnchor.x, z: -allyAnchor.z };
    let maxD = -1;
    for (const s of layout.spawns) {
      const d = Math.hypot(s.x - allyAnchor.x, s.z - allyAnchor.z);
      if (d > maxD) { maxD = d; enemyAnchor = s; }
    }
    const nav = enemyMgr.navigation;
    const allySpawns = clusterSpawns(allyAnchor, [{ x: -3.5, z: 3.5 }, { x: 3.5, z: 3.5 }, { x: 0, z: -4 }], nav, world.bounds);
    const enemySpawns = clusterSpawns(enemyAnchor, [{ x: -3.5, z: 3.5 }, { x: 3.5, z: 3.5 }, { x: -3.5, z: -3.5 }, { x: 3.5, z: -3.5 }], nav, world.bounds);

    enemyMgr.start('br', {
      state: this.state,
      layout: {
        ...layout,
        squad: this.squad,
        allySpawns,
        enemySpawns,
        storm: this.storm,
        loot: this.loot,
        onLootPicked: (entry) => this.consumeLoot(entry),
        onBotEliminated: (bot, killerId, ev) => this.handleBotEliminated(bot, killerId, ev, world.colliders, combatFeed),
        onPlayerRevived: (byBot) => this.handlePlayerRevived(player, weapon, combatFeed, soundEffects, byBot),
      },
    });
    this.state.reset([
      { id: 'player', name: 'تو', team: 'alpha' },
      ...enemyMgr.enemies.filter(e => e.brId).map(e => ({
        id: e.brId,
        name: e.sndName,
        team: e.team === 'ally' ? 'alpha' : 'bravo',
      })),
    ], { squad: this.squad });

    const threats = enemyMgr.enemies.filter(e => e.alive && e.team !== 'ally').map(e => e.group.position);
    const pSpot = this.squad
      ? allyAnchor
      : pickFfaSpawn(layout.spawns, threats, { fallback: { x: 0, z: 0 } });
    player.reset(new THREE.Vector3(pSpot.x, world.playerSpawn.y, pSpot.z), world.playerSpawnYaw || 0);
    player.health = player.maxHealth;
    player.downed = false;
    player.armorFilter = (amount) => absorbBrArmor(this.inventory, amount).hpDamage;
    this.world = world;
    this.boundPlayer = player;
    this._armPlayerShield = armPlayerShield;

    weapon.allowedSlots = this.allowedSlots;
    weapon.ammoSupply = this.inventory.ammo;
    for (const w of weapon.weapons) w.ammo = 0;
    weapon.setUnarmed(true);
    grenades.count = 0;
    this.syncStormMesh();

    const useAirDrop = opts.airDrop !== false;
    if (useAirDrop) {
      this.drop.ensureVisuals(scene);
      this.drop.start({
        bounds: world.bounds,
        pois: world.brPois || [],
        spawns: layout.spawns,
        squad: this.squad,
        bots: enemyMgr.enemies,
        player,
        random: opts.random,
      });
      // A fixed transport allowance cannot be extended by staying airborne.
      const flightSeconds = Math.ceil(this.drop.path.length / this.drop.path.speed);
      this.storm.timeLeft += flightSeconds;
      this.storm.phaseDur += flightSeconds;
      player.airborneUpdate = (dt, input, bounds) => {
        this._playerAirStepped = true;
        this.drop.stepPlayer(dt, input, {
          camera: player.camera,
          player,
          colliders: world.colliders,
          bounds,
          waypoint: this.bigMap?.waypoint,
          soundEffects,
          combatFeed,
          onLanded: () => this.handlePlayerLanded(combatFeed, soundEffects),
        });
      };
      this.state.phase = 'live';
      this.state.timer = 0;
      scheduleMatchEffect(() => {
        combatFeed.showBanner(
          this.squad ? 'هواپیمای جوخه ۴ نفره' : 'پرش از هواپیما',
          inputHint('M انتخاب نقطهٔ فرود · Space یا E برای پرش', 'نقشه را لمس کن و محل فرود را مشخص کن'),
          'wave',
        );
      }, 400);
    } else {
      armPlayerShield();
      scheduleMatchEffect(() => {
        combatFeed.showBanner(
          this.squad ? 'بتل رویال · جوخه ۴ نفره' : 'بتل رویال · ۸ نفر',
          this.squad ? 'با هم‌تیمی‌ها غارت کن و زنده بمان' : 'سلاح و زره بردار و در دایره بمان',
          'wave',
        );
      }, 400);
    }
    this.bigMap.onClose = opts?.onMapClose || this.bigMap.onClose;
    this.bigMap.setContext({
      world,
      camera: player.camera,
      storm: this.storm,
      flight: this.drop.snapshot(player.camera, world.colliders),
      loot: this.loot,
      allies: enemyMgr.enemies.filter(e => e.alive && e.team === 'ally').map(e => ({ x: e.group.position.x, z: e.group.position.z, downed: !!e.brDowned, name: e.sndName })),
      inventory: this.inventory,
      weapon,
      aliveCount: this.state.aliveCount,
      totalCount: this.state.totalCount,
      mode: 'br',
    });
    void soundEffects;
  }

  handlePlayerLanded(combatFeed, soundEffects) {
    this._armPlayerShield?.();
    combatFeed?.showBanner?.('فرود آمدی!', 'سریع سلاح و زره بردار', 'clear');
    soundEffects?.pickup?.();
  }

  handlePlayerRevived(player, weapon, combatFeed, soundEffects, byBot = null) {
    this.pendingElimination = null;
    this.playerDowned = false;
    player.downed = false;
    player.alive = true;
    player.health = BR_SQUAD.reviveHp;
    player.crouchBlend = 0;
    if (this.allowedSlots.size > 0) weapon.setUnarmed(false);
    combatFeed.showBanner('احیا شدی!', byBot?.sndName ? `${byBot.sndName} نجاتت داد` : 'بازگشت به نبرد', 'clear');
    soundEffects?.pickup?.();
  }

  consumeLoot(entry) {
    entry.active = false;
    if (entry.mesh) entry.mesh.visible = false;
  }

  handleBotEliminated(bot, killerId, ev, colliders, combatFeed) {
    if (!ev) return;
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
    // The pickup replaces this magazine. Retire its old hand/audio clock,
    // without touching cooldown or background reloads on other slots.
    target.reloading = false;
    target.reloadRemaining = 0;
    target.reloadBeat = null;
    const overflow = Math.max(0, prevMag - target.mag);
    if (overflow > 0) this.inventory.ammo[item.slot] = (this.inventory.ammo[item.slot] || 0) + overflow;
    target.ammo = Math.min(prevMag, target.mag);
    const need = Math.max(0, target.mag - target.ammo);
    const take = Math.min(need, this.inventory.ammo[item.slot] || 0);
    target.ammo += take;
    this.inventory.ammo[item.slot] = Math.max(0, (this.inventory.ammo[item.slot] || 0) - take);
    weapon.setUnarmed(false);
    if (weapon.index !== idx) weapon.switchTo(idx);
    else {
      weapon.inspectT = 0;
      weapon.autoCadenceWeapon = null;
      weapon.buildViewModel();
      // Same-index swaps bypass switchTo, including its burst cancellation.
      weapon.onSwitch?.(target.id);
    }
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

  update(dt, { camera, player, weapon, enemyMgr, combatFeed, soundEffects, endGame, updateHud, reviveHold = false, reviveActionEl = null, reviveActionLabel = null, input = null }) {
    this.lootClock += dt;
    for (const entry of this.loot) {
      if (!entry.active || !entry.box) continue;
      entry.box.rotation.y += dt * 1.9;
      entry.box.position.y = 0.42 + Math.sin(this.lootClock * 3 + entry.x) * 0.08;
    }

    const bounds = this.world?.bounds || this.bigMap.context?.world?.bounds || 120;
    const colliders = enemyMgr.colliders || this.world?.colliders || [];
    if (this.drop.active) {
      if (this.drop.isPlayerAirborne() && !this._playerAirStepped) {
        this.drop.stepPlayer(dt, input || {}, {
          camera,
          player,
          colliders,
          bounds,
          waypoint: this.bigMap?.waypoint,
          soundEffects,
          combatFeed,
          onLanded: () => this.handlePlayerLanded(combatFeed, soundEffects),
        });
      }
      this._playerAirStepped = false;
      this.drop.update(dt, {
        player,
        camera,
        colliders,
        bounds,
        waypoint: this.bigMap?.waypoint,
        actionHeld: !!reviveHold,
        soundEffects,
        combatFeed,
        onLanded: () => this.handlePlayerLanded(combatFeed, soundEffects),
      });
    }
    const airborne = this.drop.isPlayerAirborne();

    if (!airborne && player.alive !== false && !this.playerDowned) {
      const px = camera.position.x, pz = camera.position.z;
      const eye = typeof player.eyeNow === 'function' ? player.eyeNow() : (player.eyeHeight || 1.7);
      const py = Number.isFinite(player.feetY) ? player.feetY : (camera.position.y - eye);
      for (const entry of this.loot) {
        if (!entry.active) continue;
        if (Math.hypot(entry.x - px, entry.z - pz) > 1.85 || Math.abs((entry.y || 0) - py) > 1.8) continue;
        if (!canReviveLineOfSight({ x: px, y: py, z: pz }, entry, colliders)) continue;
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

    // Air-drop Jump / Parachute prompt OR ground downed squadmate Revive prompt on #snd-action.
    if (airborne) {
      this.state.cancelReviveBy('player');
      if (reviveActionEl) {
        const phase = this.drop.playerPhase;
        const showDropBtn = phase === 'aboard' || phase === 'freefall';
        reviveActionEl.classList.toggle('on', showDropBtn);
        reviveActionEl.classList.remove('defuse');
        reviveActionEl.style.setProperty('--p', '0');
        if (reviveActionLabel && showDropBtn) reviveActionLabel.textContent = phase === 'aboard' ? 'پرش' : 'چتر';
      }
    } else if (this.squad && this.state.phase === 'live' && !this.playerDowned && player.alive !== false) {
      let target = null, bestD = BR_SQUAD.reviveDist;
      const px = camera.position.x, pz = camera.position.z;
      const eye = typeof player.eyeNow === 'function' ? player.eyeNow() : (player.eyeHeight || 1.7);
      const py = Number.isFinite(player.feetY) ? player.feetY : (camera.position.y - eye);
      const pFeet = { x: px, y: py, z: pz };
      const colliders = enemyMgr.colliders;
      for (const e of enemyMgr.enemies || []) {
        if (!e.alive || e.team !== 'ally' || !e.brDowned) continue;
        if (Math.abs((e.group.position.y || 0) - py) > BR_SQUAD.reviveHeight) continue;
        const d = Math.hypot(e.group.position.x - px, e.group.position.z - pz);
        if (d <= bestD && canReviveLineOfSight(pFeet, e.group.position, colliders)) {
          bestD = d;
          target = e;
        }
      }
      if (target) {
        this.state.cancelReviveBy('player', target.brId);
        if (reviveActionEl) {
          reviveActionEl.classList.add('on', 'defuse');
          if (reviveActionLabel) reviveActionLabel.textContent = 'احیا';
        }
        const r = this.state.reviveTick(target.brId, 'player', dt, !!reviveHold);
        if (reviveActionEl) reviveActionEl.style.setProperty('--p', String(r.progress || 0));
        if (r.state === 'revived') {
          target.brDowned = false;
          target.health = BR_SQUAD.reviveHp;
          target.speed = target.brBaseSpeed || target.speed;
          enemyMgr.br?.syncDownedVisual?.(target);
          if (reviveActionEl) {
            reviveActionEl.classList.remove('on', 'defuse');
            reviveActionEl.style.setProperty('--p', '0');
          }
          combatFeed.showBanner('هم‌تیمی احیا شد!', target.sndName, 'clear');
          soundEffects.pickup();
        }
      } else {
        this.state.cancelReviveBy('player');
        if (reviveActionEl) {
          reviveActionEl.classList.remove('on', 'defuse');
          reviveActionEl.style.setProperty('--p', '0');
        }
      }
    } else {
      this.state.cancelReviveBy('player');
      if (reviveActionEl) {
        reviveActionEl.classList.remove('on', 'defuse');
        reviveActionEl.style.setProperty('--p', '0');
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
        combatFeed.showBanner('برو!', this.squad ? 'جوخهٔ بتل رویال شروع شد' : 'بتل رویال شروع شد', 'clear');
        soundEffects.matchStart();
      } else if (ev.type === 'over') {
        const won = this.state.wonBy('player');
        if (!won && this.playerDowned) this.finishKnockdown(player);
        endGame({ br: { place: won ? 1 : this.state.stats('player').place, total: this.squad ? 2 : BR.size, squad: this.squad, won, kills: enemyMgr.kills } });
        return;
      }
    }

    const meActor = this.state.actors.get('player');
    if (this.playerDowned) {
      if (!meActor || !meActor.alive) {
        this.finishKnockdown(player);
      } else {
        player.health = Math.max(1, Math.round((meActor.bleedLeft / BR_SQUAD.bleedout) * 100));
        if (!weapon.unarmed) weapon.setUnarmed(true);
      }
    }

    if (!airborne && this.state.phase === 'live' && player.alive !== false) {
      const px = camera.position.x, pz = camera.position.z;
      const inStorm = !this.storm.contains(px, pz);
      if (typeof document !== 'undefined') document.body.classList.toggle('br-in-storm', inStorm);
      const dmg = this.storm.damageAt(px, pz, dt);
      if (dmg > 0) {
        if (this.playerDowned && meActor) {
          meActor.bleedLeft = Math.max(0, meActor.bleedLeft - dmg * 0.25);
        } else {
          const wasAlive = player.alive !== false && player.health > 0;
          if (wasAlive) this.lastDeathByStorm = true;
          player.damage(dmg, null, { storm: true, bypassArmor: true, bypassShield: true });
          // The synchronous death callback already settled the eliminated player.
          if (player.alive === false && meActor?.alive === false) return;
          if (player.alive !== false && player.health > 0) this.lastDeathByStorm = false;
        }
        if (this.state.elapsed - this.stormBannerAt > 4.5 && player.alive) {
          this.stormBannerAt = this.state.elapsed;
          combatFeed.showBanner('درون طوفان!', 'به داخل حلقهٔ آبی بدو', 'wave');
        }
      }
    } else if (typeof document !== 'undefined') {
      document.body.classList.remove('br-in-storm');
    }

    if (this.state.over) {
      const won = this.state.wonBy('player');
      this.playerDowned = false;
      player.downed = false;
      endGame({ br: { place: won ? 1 : this.state.stats('player').place, total: this.squad ? 2 : BR.size, squad: this.squad, won, kills: enemyMgr.kills } });
      return;
    }
    if (this.state.phase === 'live') updateHud();
    this.bigMap.setContext({
      world: this.world || this.bigMap.context?.world,
      camera,
      storm: this.storm,
      flight: this.drop.snapshot(camera, colliders),
      loot: this.loot,
      allies: (enemyMgr.enemies || []).filter(e => e.alive && e.team === 'ally').map(e => ({ x: e.group.position.x, z: e.group.position.z, downed: !!e.brDowned, name: e.sndName })),
      inventory: this.inventory,
      weapon,
      aliveCount: this.state.aliveCount,
      totalCount: this.state.totalCount,
      mode: 'br',
    });
    this.bigMap.update(dt);
  }

  // Bleedout and squad wipes are settled by BrMatchState without a second
  // Player.damage callback. Record the loss once before constructing results.
  finishKnockdown(player) {
    this.playerDowned = false;
    player.downed = false;
    player.alive = false;
    player.health = 0;
    const settle = this.pendingElimination;
    this.pendingElimination = null;
    settle?.();
  }

  onPlayerDeath({ player, soundEffects, scoreKeeper, clearInput, weapon, enemyMgr, matchStats, statsActor, combatFeed, endGame }) {
    const stormDeath = this.lastDeathByStorm;
    this.lastDeathByStorm = false;
    const by = stormDeath ? null : enemyMgr.lastAttacker;
    const killerId = by?.brId || null;

    if (this.squad && !this.playerDowned && !this.state.over) {
      const ev = this.state.down('player', killerId);
      if (ev?.type === 'downed') {
        this.playerDowned = true;
        this.pendingElimination = () => {
          soundEffects.death();
          scoreKeeper.died();
          // No fresh lethal attacker: never credit the old hit twice on wipe.
          matchStats.playerDied(statsActor(null));
        };
        if (player) {
          player.alive = true;
          player.downed = true;
          player.health = 100;
          player.crouchBlend = 1;
        }
        clearInput();
        weapon.setTrigger(false);
        weapon.setUnarmed(true);
        soundEffects.tone(240, .2, 'sawtooth', .05, 160);
        combatFeed.showBanner('زمین خوردی!', 'هم‌تیمی در حال آمدن برای احیاست', 'wave');
        return;
      }
    }

    this.pendingElimination = null;
    this.playerDowned = false;
    if (player) player.downed = false;
    soundEffects.death();
    scoreKeeper.died();
    clearInput();
    weapon.setTrigger(false);
    matchStats.playerDied(statsActor(by));
    if (by?.sndName) combatFeed.botKill(by.sndName, 'تو', { killerAlly: false });
    else if (stormDeath) combatFeed.showBanner('طوفان!', 'در طوفان حذف شدی', 'wave');
    const ev = this.state.eliminate('player', killerId);
    endGame({ br: { place: ev?.place || (this.squad ? 2 : this.state.aliveCount + 1), total: this.squad ? 2 : BR.size, squad: this.squad, won: false, kills: enemyMgr.kills } });
  }

  hudStats() {
    const snap = this.storm.snapshot();
    const stats = this.state.stats('player', snap, this.inventory.armor?.value || 0);
    const camPos = this.boundPlayer?.camera?.position;
    stats.outsideMeters = camPos && !this.drop.isPlayerAirborne()
      ? Math.round(this.storm.outsideDistance(camPos.x, camPos.z))
      : 0;
    stats.drop = this.drop.snapshot(this.boundPlayer?.camera, this.world?.colliders);
    return stats;
  }

  radarState() {
    return {
      storm: this.storm.snapshot(),
      waypoint: this.bigMap?.waypoint || null,
      flight: this.drop.snapshot(this.boundPlayer?.camera, this.world?.colliders),
    };
  }

  radarExtra() {
    return {
      ...this.radarState(),
      lootPickups: this.loot.filter(p => p.active).map(p => ({
        position: { x: p.x, z: p.z },
        color: `#${(p.item.color || 0x5cc9ff).toString(16).padStart(6, '0')}`,
      })),
    };
  }
}
