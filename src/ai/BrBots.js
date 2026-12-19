// Battle Royale Core (1.1–1.5): bot director for solo (7 bots) and 4-player
// Squads (3 allied squadmates with follow/revive AI + 4 enemy squadmates).
import * as THREE from 'three';
import { SndDirector, markerTexture } from './SndBots.js';
import { laneFor, laneGoal, watchClue } from './BotTactics.js';
import { BR, BR_SQUAD, canReviveLineOfSight } from '../modes/battleRoyale/BrMatch.js';
import { clamp, floorHeightAt } from '../core/collision.js';
import { absorbBrArmor, applyBrLoot, createBrInventory } from '../modes/battleRoyale/BrLoot.js';

export const BR_NAMES = ['شبح', 'عقاب', 'شاهین', 'گرگ', 'پلنگ', 'رعد', 'سایه'];
export const BR_ALLY_NAMES = ['کاوه', 'آرش', 'سروش'];
const SQUAD_OFFSETS = [
  { x: -4.2, z: 3.8 },
  { x: 4.2, z: 3.8 },
  { x: 0, z: -4.6 },
];

// BR bots fight with a single tier-based damage profile. Do not route to
// discarded sidegrades or consume a less useful gun intended for a squadmate.
function usefulPickup(bot, item) {
  if (item.type === 'weapon') return item.tier > (bot.brInventory?.weapon?.tier || 0);
  if (item.type === 'armor') return item.quantity > (bot.brInventory?.armor?.value || 0);
  return true;
}

class NoObjective {
  constructor() {
    this.phase = 'live';
    this.playerSide = 'att';
    this.bomb = { state: 'carried', pos: { x: 0, z: 0 }, carrier: null, site: null, fuse: 0 };
  }
  sideOf() { return 'att'; }
  teamOf(team) { return team; }
  siteAt() { return null; }
  tryPickup() { return false; }
  plantTick() { return null; }
  defuseTick() { return null; }
  canDefuse() { return false; }
  cancelPlant() {}
  cancelDefuse() {}
}

export class BrDirector extends SndDirector {
  /**
   * @param manager EnemyManager
   * @param state   BrMatchState
   * @param layout  { spawns, allySpawns, enemySpawns, flags, centre, storm, loot, squad, onLootPicked, onBotEliminated, onPlayerRevived }
   */
  constructor(manager, state, layout = {}) {
    super(manager, new NoObjective(), layout);
    this.br = state;
    this.squad = !!layout.squad;
    this.storm = layout.storm || null;
    this.loot = layout.loot || [];
    this.onLootPicked = layout.onLootPicked || null;
    this.onBotEliminated = layout.onBotEliminated || null;
    this.onPlayerRevived = layout.onPlayerRevived || null;
    this.spawns = layout.spawns || [];
    this.allySpawns = layout.allySpawns?.length ? layout.allySpawns : this.spawns;
    this.enemySpawns = layout.enemySpawns?.length ? layout.enemySpawns : this.spawns;
    this.points = layout.flags?.length ? layout.flags : (layout.centre ? [layout.centre] : []);
    this.centre = layout.centre || { x: 0, z: 0 };
    this.investigateHeard = true;
    this.callout = null;
    this.downedMarker = null;
  }

  createCombatants(EnemyClass, scene) {
    const count = BR.size - 1;
    const allyCount = this.squad ? BR_SQUAD.teamSize - 1 : 0;
    for (let i = 0; i < count; i++) {
      const isAlly = this.squad && i < allyCount;
      const team = this.squad ? (isAlly ? 'ally' : 'enemy') : `solo${i}`;
      const bot = this.m.registerEnemy(new EnemyClass(scene, new THREE.Vector3(0, 0, 0), this.m, 'bot', { team }));
      bot.slot = i;
      bot.team = team;
      bot.brId = isAlly ? `ally${i}` : `bot${i}`;
      bot.sndName = isAlly
        ? BR_ALLY_NAMES[i % BR_ALLY_NAMES.length]
        : BR_NAMES[(this.squad ? i - allyCount : i) % BR_NAMES.length];
      bot.group.userData.team = this.squad ? bot.team : null;
      bot.group.userData.br = true;
      if (isAlly) this.addMarker(bot);
    }
    let aIdx = 0, eIdx = 0;
    for (const b of this.bots) {
      if (this.squad && b.team === 'ally') {
        this.place(b, this.allySpawns[aIdx++ % Math.max(1, this.allySpawns.length)] || this.centre);
      } else if (this.squad) {
        this.place(b, this.enemySpawns[eIdx++ % Math.max(1, this.enemySpawns.length)] || this.centre);
      } else {
        this.place(b, this.spawns[b.slot % Math.max(1, this.spawns.length)] || this.centre);
      }
    }
  }

  addMarker(bot) {
    super.addMarker(bot);
    if (!this.downedMarker) {
      const map = markerTexture('#ffae38');
      this.downedMarker = map ? new THREE.SpriteMaterial({ map, depthTest: false, transparent: true }) : null;
    }
  }

  syncDownedVisual(bot) {
    if (!bot) return;
    bot.setGunVisible?.(bot.alive !== false && !!bot.brHasWeapon && !bot.brDowned);
    if (bot.marker && this.allyMarker) {
      bot.marker.material = (bot.brDowned && this.downedMarker) ? this.downedMarker : this.allyMarker;
      bot.marker.position.y = bot.brDowned ? 1.55 : 2.25;
    }
    if (!bot.brDowned) {
      const root = bot.slideRoot?.();
      if (root) { root.rotation.x = 0; root.position.y = 0; }
    }
  }

  place(bot, spot, random = Math.random) {
    const p = spot || this.centre;
    bot.spawnAt(new THREE.Vector3(p.x, 0, p.z));
    bot.respawnAt = null;
    bot.sndTarget = null;
    bot.sndRetarget = random() * .15;
    bot.lastHit = null;
    bot.heard = null;
    bot.cover = null;
    bot.inContact = false;
    bot.reactionLeft = 0;
    bot.lastShotAt = -9;
    bot.lastDamagedAt = -9;
    bot.goal = null;
    bot.goalAge = 0;
    bot.goalHeld = 0;
    bot.brInventory = createBrInventory();
    bot.brHasWeapon = false;
    bot.brDowned = false;
    bot.brAirborne = false;
    bot.brDropPhase = 'landed';
    if (bot.brChute) bot.brChute.visible = false;
    bot.brBaseDamage = bot.damage;
    bot.brBaseSpeed = bot.speed;
    bot.armorFilter = (amount) => {
      const r = absorbBrArmor(bot.brInventory, amount);
      if (r.absorbed > 0) bot.lastArmorAbsorb = { absorbed: r.absorbed, broken: r.remaining <= 0 };
      return r.hpDamage;
    };
    this.syncDownedVisual(bot);
  }

  handleBotLethal(bot) {
    if (!this.squad || !bot || bot.brDowned || bot.brAirborne) return false;
    const actor = this.br?.actors?.get(bot.brId);
    if (!actor || !actor.alive) return false;
    // The final standing member must go through onBotDied once. Calling down()
    // here would already eliminate them and lose the killer before scoring.
    if (this.br.teamStandingCount(actor.team) <= 1) return false;
    const hit = bot.lastHit;
    const killerId = hit?.storm ? null : (hit?.by ? (hit.by.brId || (hit.by === 'player' ? 'player' : null)) : (hit ? 'player' : null));
    const ev = this.br.down(bot.brId, killerId);
    if (!ev || ev.type !== 'downed') return false;
    bot.brDowned = true;
    bot.health = BR_SQUAD.downedHp;
    bot.sndTarget = null;
    bot.speed = Math.min(bot.brBaseSpeed || 3.4, 1.35);
    this.syncDownedVisual(bot);
    return true;
  }

  opponentsOf(bot, player) {
    const standing = [];
    const downed = [];
    for (const other of this.bots) {
      if (other === bot || !other.alive || other.brAirborne) continue;
      if (this.squad && other.team === bot.team) continue;
      const entry = { bot: other, pos: other.group.position, isPlayer: false };
      if (other.brDowned) downed.push(entry);
      else standing.push(entry);
    }
    const playerAllowed = player && player.alive !== false && !player.airborneUpdate && player.camera && !(this.squad && bot.team === 'ally');
    if (playerAllowed) {
      const pDowned = !!(this.squad && this.br?.actors?.get('player')?.downed);
      const entry = { isPlayer: true, player, pos: player.camera.position };
      if (pDowned) downed.push(entry);
      else standing.push(entry);
    }
    return standing.length ? standing : downed;
  }

  canSense(bot, opp, colliders) {
    if (!bot.brHasWeapon || bot.brDowned) return false;
    return super.canSense(bot, opp, colliders);
  }

  nearestLoot(bot, { weaponOnly = false, anchor = null, maxDist = Infinity } = {}) {
    const p = anchor || bot.group.position;
    let best = null, bestD = maxDist;
    for (const entry of this.loot) {
      if (!entry.active) continue;
      if (weaponOnly && entry.item.type !== 'weapon') continue;
      if (!usefulPickup(bot, entry.item)) continue;
      if (this.storm && !this.storm.contains(entry.x, entry.z)) continue;
      const d = Math.hypot(entry.x - p.x, entry.z - p.z);
      if (d < bestD) { bestD = d; best = entry; }
    }
    return best;
  }

  reviveTravelCost(bot, targetPos, colliders = this.m?.colliders, targetId = null) {
    const from = bot.group.position;
    const ty = targetPos.y ?? from.y;
    const nav = bot.manager?.navigation;
    const elapsed = this.m?.elapsed;
    const cacheKey = targetId ? `${bot.brId || bot.slot}:${targetId}` : null;
    if (cacheKey && Number.isFinite(elapsed)) {
      const cached = this._reviveCostCache?.get(cacheKey);
      if (cached && elapsed > cached.at && (elapsed - cached.at) < 0.2
        && cached.nav === nav && cached.colliders === colliders && cached.collidersLen === (colliders?.length ?? 0)
        && Math.abs(from.x - cached.fx) < 0.3 && Math.abs(from.z - cached.fz) < 0.3 && Math.abs(from.y - cached.fy) < 0.2
        && Math.abs(targetPos.x - cached.tx) < 0.3 && Math.abs(targetPos.z - cached.tz) < 0.3 && Math.abs(ty - cached.ty) < 0.2) {
        return cached.cost;
      }
    }

    const horiz = Math.hypot(targetPos.x - from.x, targetPos.z - from.z);
    const dy = Math.abs(ty - from.y);
    const targetFeet = { x: targetPos.x, y: ty, z: targetPos.z };
    const hasLOS = canReviveLineOfSight(from, targetFeet, colliders);
    let cost;
    if (horiz <= BR_SQUAD.reviveDist && dy <= BR_SQUAD.reviveHeight && hasLOS) {
      cost = horiz + dy * 0.5;
    } else if (nav && typeof nav.findPath === 'function') {
      const path = nav.findPath(from, targetPos, ty);
      if (path && path.length) {
        const last = path[path.length - 1];
        const endDist = Math.hypot(last.x - targetPos.x, last.z - targetPos.z);
        const endLOS = endDist <= 0.25 || canReviveLineOfSight({ x: last.x, y: ty, z: last.z }, targetFeet, colliders);
        if (endDist <= BR_SQUAD.reviveDist + 1.5 && endLOS) {
          let len = 0, px = from.x, pz = from.z;
          for (const wp of path) {
            len += Math.hypot(wp.x - px, wp.z - pz);
            px = wp.x; pz = wp.z;
          }
          len += Math.hypot(targetPos.x - px, targetPos.z - pz);
          cost = len + dy * 1.5;
        } else {
          cost = 1000 + horiz + dy * 4;
        }
      } else {
        const sameCell = typeof nav.cell === 'function'
          ? (() => {
              const c0 = nav.cell(from, from.y);
              const c1 = nav.cell(targetPos, ty);
              return c0 && c1 && c0.x === c1.x && c0.z === c1.z;
            })()
          : false;
        cost = (sameCell && dy <= BR_SQUAD.reviveHeight && hasLOS)
          ? (horiz + dy * 0.5)
          : (1000 + horiz + dy * 4);
      }
    } else if (dy <= BR_SQUAD.reviveHeight && hasLOS) {
      cost = horiz + dy * 0.5;
    } else {
      cost = horiz + (hasLOS ? 12 : 40) + dy * 3;
    }

    if (cacheKey && Number.isFinite(elapsed)) {
      if (!this._reviveCostCache) this._reviveCostCache = new Map();
      this._reviveCostCache.set(cacheKey, {
        at: elapsed, nav, colliders, collidersLen: colliders?.length ?? 0,
        fx: from.x, fy: from.y, fz: from.z,
        tx: targetPos.x, ty, tz: targetPos.z,
        cost,
      });
    }
    return cost;
  }

  reviveGoalFor(bot, player, colliders = this.m?.colliders) {
    if (!this.squad || bot.brDowned) return null;
    const downedList = [];
    for (const other of this.bots) {
      if (other === bot || !other.alive || !other.brDowned || other.team !== bot.team) continue;
      downedList.push({ id: other.brId, bot: other, pos: other.group.position });
    }
    if (bot.team === 'ally' && this.br?.actors?.get('player')?.downed && player?.camera?.position) {
      const eye = typeof player.eyeNow === 'function' ? player.eyeNow() : (player.eyeHeight || 1.7);
      const py = Number.isFinite(player.feetY) ? player.feetY : (player.camera.position.y - eye);
      downedList.push({ id: 'player', bot: null, pos: { x: player.camera.position.x, y: py, z: player.camera.position.z } });
    }
    if (!downedList.length) return null;

    let best = null, bestCost = Infinity;
    for (const d of downedList) {
      const cost = this.reviveTravelCost(bot, d.pos, colliders, d.id);
      if (cost < bestCost) { bestCost = cost; best = d; }
    }
    if (!best || bestCost >= 1000) return null;
    // Only the most eligible standing bot teammate (preferring same-floor / reachable rescuers)
    // peels off to revive, while others keep fighting or covering.
    const activeOwnerId = this.br?.actors?.get(best.id)?.revivedBy || null;
    const targetFeet = { x: best.pos.x, y: best.pos.y ?? bot.group.position.y, z: best.pos.z };
    const costFor = (candidate, rawCost) => {
      if (activeOwnerId && candidate.brId === activeOwnerId) {
        const p = candidate.group.position;
        const hd = Math.hypot(best.pos.x - p.x, best.pos.z - p.z);
        const hdy = Math.abs((best.pos.y ?? p.y) - p.y);
        if (hd <= BR_SQUAD.reviveDist && hdy <= BR_SQUAD.reviveHeight && canReviveLineOfSight(p, targetFeet, colliders)) {
          return rawCost - 2.0;
        }
      }
      return rawCost;
    };
    const standing = this.bots.filter(b => b.alive && !b.brDowned && b.team === bot.team);
    let rescuer = bot;
    let rescuerCost = costFor(bot, bestCost);
    for (const s of standing) {
      const sc = costFor(s, this.reviveTravelCost(s, best.pos, colliders, best.id));
      if (sc + 0.05 < rescuerCost || (Math.abs(sc - rescuerCost) <= 0.05 && s.slot < rescuer.slot)) {
        rescuer = s;
        rescuerCost = sc;
      }
    }
    if (rescuer !== bot) return null;
    return {
      x: best.pos.x,
      z: best.pos.z,
      hold: false,
      action: 'revive',
      reviveId: best.id,
      reviveBot: best.bot,
      revivePos: best.pos,
    };
  }

  goalFor(bot, player) {
    const from = bot.group.position;
    // 1. Revive downed squadmate (highest priority when safe/designated rescuer).
    const rev = this.reviveGoalFor(bot, player);
    if (rev) return rev;

    // 2. Storm priority: run back inside the safe ring before looting or fighting.
    if (this.storm) {
      const snap = this.storm.snapshot();
      const targetCenter = snap.state === 'shrink' ? snap.nextCenter : snap.center;
      const safeRadius = snap.state === 'closed' ? 0.5 : Math.max(1.2, snap.radius * 0.72);
      const dist = Math.hypot(from.x - snap.center.x, from.z - snap.center.z);
      if (dist > safeRadius || !this.storm.contains(from.x, from.z)) {
        const angle = (bot.slot * 0.9) % (Math.PI * 2);
        const inset = snap.state === 'closed' ? 0 : Math.min(3.5, safeRadius * 0.3);
        return {
          x: targetCenter.x + Math.cos(angle) * inset,
          z: targetCenter.z + Math.sin(angle) * inset,
          hold: false,
          action: 'storm',
        };
      }
    }

    // 3. Unarmed bots prioritize grabbing the closest available weapon pickup.
    if (!bot.brHasWeapon) {
      const wLoot = this.nearestLoot(bot, { weaponOnly: true });
      if (wLoot) return { x: wLoot.x, z: wLoot.z, hold: false, action: 'loot' };
    }

    // 4. Allied Squad Follow AI: keep formation near the player so the squad fights together.
    if (this.squad && bot.team === 'ally' && player?.camera?.position && player.alive !== false && !this.br?.actors?.get('player')?.downed) {
      const p = player.camera.position;
      const off = SQUAD_OFFSETS[bot.slot % SQUAD_OFFSETS.length];
      const fx = p.x + off.x, fz = p.z + off.z;
      const distToPlayer = Math.hypot(p.x - from.x, p.z - from.z);
      if (distToPlayer > 12.5) {
        return { x: fx, z: fz, hold: false, action: 'follow' };
      }
      const nearLoot = this.nearestLoot(bot, { anchor: p, maxDist: 15 });
      if (nearLoot && Math.hypot(nearLoot.x - from.x, nearLoot.z - from.z) > 1.8) {
        return { x: nearLoot.x, z: nearLoot.z, hold: false };
      }
      return { x: fx, z: fz, hold: true };
    }

    // 5. Roam toward nearby loot or safe-zone landmarks.
    const pickup = bot.goal?.pickup;
    if (pickup && (!pickup.active || !usefulPickup(bot, pickup.item))) bot.goal = null;
    if (bot.goal && this.storm && !this.storm.contains(bot.goal.x, bot.goal.z)) bot.goal = null;
    if (!bot.goal || (bot.goalAge || 0) > 8 || (bot.goalHeld || 0) > 3) {
      const loot = Math.random() < 0.45 ? this.nearestLoot(bot) : null;
      if (loot) {
        bot.goal = { x: loot.x, z: loot.z, hold: false, pickup: loot };
      } else {
        const pt = this.points.length ? this.points[bot.slot % this.points.length] : this.centre;
        const center = this.storm ? this.storm.snapshot().center : this.centre;
        const mix = { x: (pt.x + center.x) * 0.5 + (Math.random() - .5) * 6, z: (pt.z + center.z) * 0.5 + (Math.random() - .5) * 6 };
        const axis = { x: center.x - from.x, z: center.z - from.z };
        const point = laneGoal(mix, laneFor(bot.slot ?? 0), 6, axis);
        if (this.storm && !this.storm.contains(point.x, point.z)) {
          const radius = this.storm.snapshot().radius * .65;
          const scale = radius / Math.max(.01, Math.hypot(point.x-center.x, point.z-center.z));
          point.x = center.x + (point.x-center.x)*scale;
          point.z = center.z + (point.z-center.z)*scale;
        }
        bot.goal = { ...point, hold: true };
      }
      bot.goalAge = 0;
      bot.goalHeld = 0;
    }
    return bot.goal;
  }

  stepBot(bot, dt, player, colliders, bounds) {
    bot.botCrouch = false;
    if (bot.brAirborne) {
      bot.botMoving = false;
      this.br?.cancelReviveBy?.(bot.brId);
      return;
    }
    if (this.br?.phase === 'prep' || this.br?.phase === 'over') {
      bot.botMoving = false;
      this.br?.cancelReviveBy?.(bot.brId);
      return;
    }
    if (bot.brDowned) {
      bot.botMoving = false;
      this.br?.cancelReviveBy?.(bot.brId);
      const mates = this.bots.filter(b => b !== bot && b.alive && !b.brDowned && b.team === bot.team);
      const anchor = (this.squad && bot.team === 'ally' && player?.camera?.position && !this.br?.actors?.get('player')?.downed)
        ? player.camera.position
        : mates[0]?.group?.position;
      if (anchor) {
        const d = Math.hypot(anchor.x - bot.group.position.x, anchor.z - bot.group.position.z);
        if (d > 2.2) {
          bot.navigateToward({ x: anchor.x, z: anchor.z }, dt, colliders, bounds, d, false);
          bot.botMoving = true;
        }
      }
      return;
    }

    const cols = colliders ?? this.m?.colliders;
    const fy = bot.floorY ?? bot.group.position.y ?? 0;
    const walkableFloor = floorHeightAt(bot.group.position.x, bot.group.position.z, fy, cols || [], 1.25);
    if (!bot.brDowned && fy > walkableFloor + 0.5) {
      const px = bot.group.position.x, pz = bot.group.position.z;
      const lim = Math.max(4, (bounds || 120) - 1.5);
      let bestEdge = null, bestScore = Infinity;
      for (const b of cols || []) {
        if (b.floor || b.barrel || !Number.isFinite(b.maxY)) continue;
        if (px < b.minX || px > b.maxX || pz < b.minZ || pz > b.maxZ) continue;
        if (Math.abs(b.maxY - fy) > 0.6) continue;
        const cands = [
          { x: clamp(b.minX - 1.2, -lim, lim), z: clamp(pz, -lim, lim) },
          { x: clamp(b.maxX + 1.2, -lim, lim), z: clamp(pz, -lim, lim) },
          { x: clamp(px, -lim, lim), z: clamp(b.minZ - 1.2, -lim, lim) },
          { x: clamp(px, -lim, lim), z: clamp(b.maxZ + 1.2, -lim, lim) },
        ];
        for (const c of cands) {
          const blocked = (cols || []).some(o => o !== b && !o.floor && !o.barrel && (o.maxY ?? Infinity) > 0.5 && c.x >= o.minX - 0.5 && c.x <= o.maxX + 0.5 && c.z >= o.minZ - 0.5 && c.z <= o.maxZ + 0.5);
          const score = Math.hypot(c.x - px, c.z - pz) + (blocked ? 200 : 0);
          if (score < bestScore) { bestScore = score; bestEdge = c; }
        }
      }
      if (bestEdge) {
        bot.moveToward(bestEdge, dt, cols, bounds);
        return;
      }
    }

    const rev = this.reviveGoalFor(bot, player, cols);
    if (rev) {
      this.br?.cancelReviveBy?.(bot.brId, rev.reviveId);
      const from = bot.group.position;
      const d = Math.hypot(rev.x - from.x, rev.z - from.z);
      const ty = rev.revivePos?.y ?? from.y;
      const dy = Math.abs(ty - from.y);
      const hasLOS = canReviveLineOfSight(from, { x: rev.x, y: ty, z: rev.z }, cols);
      if (d <= BR_SQUAD.reviveDist && dy <= BR_SQUAD.reviveHeight && hasLOS) {
        bot.botMoving = false;
        bot.group.rotation.y = Math.atan2(rev.x - from.x, rev.z - from.z);
        const res = this.br.reviveTick(rev.reviveId, bot.brId, dt, true);
        if (res.state === 'revived') {
          if (rev.reviveId === 'player') {
            this.onPlayerRevived?.(bot);
          } else if (rev.reviveBot) {
            rev.reviveBot.brDowned = false;
            rev.reviveBot.health = BR_SQUAD.reviveHp;
            rev.reviveBot.speed = rev.reviveBot.brBaseSpeed || rev.reviveBot.speed;
            this.syncDownedVisual(rev.reviveBot);
          }
        }
        return;
      }
      this.br?.cancelReviveBy?.(bot.brId);
      if ((dy > BR_SQUAD.reviveHeight || !hasLOS) && this.m?.navigation && (!bot.sndTarget || d < 1.2)) {
        bot.navigateToward({ x: rev.x, z: rev.z }, dt, colliders, bounds, d, false, ty);
        return;
      }
    } else {
      this.br?.cancelReviveBy?.(bot.brId);
    }

    super.stepBot(bot, dt, player, colliders, bounds);
  }

  watchPoint(bot) {
    return watchClue(bot, this.m?.elapsed) || (this.storm ? this.storm.snapshot().center : this.centre);
  }

  pickupNearbyLoot(bot) {
    if (bot.brDowned || bot.brAirborne) return;
    const p = bot.group.position;
    for (const entry of this.loot) {
      if (!entry.active) continue;
      if (!usefulPickup(bot, entry.item)) continue;
      if (Math.hypot(entry.x - p.x, entry.z - p.z) > 1.75 || Math.abs((entry.y || 0) - p.y) > 1.8) continue;
      if (!canReviveLineOfSight(p, entry, this.m?.colliders)) continue;
      const res = applyBrLoot(bot.brInventory, entry.item);
      if (!res.applied) continue;
      if (entry.item.type === 'weapon') {
        bot.brHasWeapon = true;
        bot.setGunVisible?.(true);
        const tierBoost = entry.item.tier === 3 ? 1.25 : entry.item.tier === 2 ? 1.1 : 0.95;
        bot.damage = Math.round((bot.brBaseDamage || 10) * tierBoost);
      }
      this.onLootPicked?.(entry, bot);
      break;
    }
  }

  onBotDied(bot) {
    bot.respawnAt = null;
    bot.brDowned = false;
    this.syncDownedVisual(bot);
    const hit = bot.lastHit;
    const killerId = hit?.storm ? null : (hit?.by ? (hit.by.brId || (hit.by === 'player' ? 'player' : null)) : (hit ? 'player' : null));
    const ev = this.br.eliminate(bot.brId, killerId);
    if (this.squad) {
      for (const b of this.bots) {
        if (b !== bot && b.alive && this.br.actors.get(b.brId)?.alive === false) {
          b.brDowned = false;
          b.die();
        }
      }
    }
    // Squad cleanup can call die() after the state already removed this actor.
    // Never reuse its last nonlethal hit as a second elimination.
    const credited = ev?.killer?.id ?? null;
    this.onBotEliminated?.(bot, credited, ev);
    return credited;
  }

  update(dt, player) {
    this.state.phase = this.br.phase === 'live' ? 'live' : this.br.phase;
    super.update(dt, player);
    if (this.br.phase !== 'live') return;
    for (const b of this.bots) {
      if (!b.alive) continue;
      if (this.br.actors.get(b.brId)?.alive === false) {
        b.brDowned = false;
        b.die();
        continue;
      }
      this.pickupNearbyLoot(b);
      if (this.storm && !b.brAirborne) {
        const dmg = this.storm.damageAt(b.group.position.x, b.group.position.z, dt);
        if (dmg > 0) b.takeDamage(dmg, { storm: true, bypassArmor: true });
      }
    }
  }

  ensureBombMesh() {}
  syncBombMesh() {}
  dispose() {}
}
