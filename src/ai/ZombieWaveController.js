import * as THREE from 'three';
import { resolveCircleBoxes, spawnFloorAt, STEP_UP, HEADROOM } from '../core/collision.js';
import { botLineOfSight } from './BotCombat.js';
import { applyRole, chooseZombieRole } from '../characters/RiggedCharacters.js';
import { DIRECTOR_STATES } from './ZombieDirector.js';
import { ZOMBIE_WANDER, ZOMBIE_MOB, chooseRearSpawn, playerForwardXZ } from './ZombieHorde.js';

export function zombieWavePlan(wave) {
  const level = Math.max(1, Math.floor(Number(wave) || 1));
  return {
    count: Math.min(36, 5 + level * 2),
    maxAlive: Math.min(10, 6 + Math.floor(level / 2)),
    health: 72 + (level - 1) * 11,
    speed: Math.min(3.8, 2.55 + (level - 1) * 0.11),
    damage: Math.min(28, 12 + (level - 1) * 1.5),
    attackRate: Math.max(0.62, 1.15 - (level - 1) * 0.035),
  };
}

export function chooseFairSpawn(spawns, targets, random = Math.random) {
  const players = (Array.isArray(targets) ? targets : [targets])
    .filter(p => p?.alive !== false && p?.camera?.position)
    .map(p => p.camera.position);
  const distance = spawn => players.length ? Math.min(...players.map(p => Math.hypot(spawn.x - p.x, spawn.z - p.z))) : Infinity;
  const scored = spawns.map(spawn => ({ spawn, distance: distance(spawn) }));
  const safe = scored.filter(item => item.distance > 12);
  if (safe.length) return safe[Math.min(safe.length - 1, Math.floor(random() * safe.length))].spawn;
  return scored.reduce((best, item) => !best || item.distance > best.distance ? item : best, null)?.spawn;
}

export function chooseZombieSwarmSpawn(spawns, targets, random = Math.random) {
  if (!Array.isArray(spawns) || !spawns.length) return null;
  const players = (Array.isArray(targets) ? targets : [targets])
    .filter(p => p?.alive !== false)
    .map(p => p?.camera?.position || (Number.isFinite(p?.x) && Number.isFinite(p?.z) ? p : null))
    .filter(Boolean);
  if (!players.length) return chooseFairSpawn(spawns, targets, random);
  const scored = spawns.map(spawn => ({
    spawn,
    distance: Math.min(...players.map(p => Math.hypot(spawn.x - p.x, spawn.z - p.z))),
  }));
  const ring = scored.filter(item => item.distance >= 14 && item.distance <= 52);
  if (ring.length) return ring[Math.min(ring.length - 1, Math.floor(random() * ring.length))].spawn;
  const mid = scored.filter(item => item.distance >= 12 && item.distance <= 84);
  if (mid.length) return mid[Math.min(mid.length - 1, Math.floor(random() * mid.length))].spawn;
  return chooseFairSpawn(spawns, targets, random);
}

export function beginZombieWave(manager, wave) {
  const plan = zombieWavePlan(wave);
  manager.wave = wave;
  if (manager.onWaveStart) manager.onWaveStart(wave);
  manager.waveQueue = plan.count;
  manager.maxZombiesAlive = plan.maxAlive;
  manager.spawnCooldown = 0.25;
  manager.stragglerIdleTimer = 0;
  manager.aasTransferQueue = [];
  manager.aasStallTimer = 0;
  manager.zombieAas?.reset();
  manager.zombieDirector.startWave(wave, { count: plan.count, maxAlive: plan.maxAlive });
}

export function spawnZombieUnit(manager, player, options = {}, EnemyClass) {
  const alive = { stalker: 0, breaker: 0, caller: 0, screamer: 0, mutant: 0, spitter: 0, tank: 0 };
  for (const enemy of manager.enemies) if (enemy.alive && enemy.kind === 'zombie' && enemy.role in alive) alive[enemy.role]++;
  const plan = applyRole(zombieWavePlan(manager.wave), chooseZombieRole(manager.wave, alive));
  const rearMob = !!options.rearMob;
  const spawn = rearMob ? chooseRearSpawn(manager.spawns, player) : chooseZombieSwarmSpawn(manager.spawns, player);
  if (rearMob) {
    plan.speed *= ZOMBIE_MOB.mobSpeedBoost;
    plan.rearMob = true;
  } else if (options.wanderer && spawn) {
    const players = (Array.isArray(player) ? player : [player])
      .filter((p) => p?.alive !== false && p?.camera?.position);
    const minDist = players.length
      ? Math.min(...players.map((p) => Math.hypot(spawn.x - p.camera.position.x, spawn.z - p.camera.position.z)))
      : Infinity;
    if (minDist > ZOMBIE_WANDER.proximityRange + 1.5) plan.wanderer = true;
  }
  let zombie = manager.enemies.find((enemy) => enemy.kind === 'zombie' && !enemy.alive && !enemy.group.visible);
  if (!zombie) {
    zombie = manager.registerEnemy(new EnemyClass(manager.scene, spawn, manager, 'zombie', plan));
  } else {
    zombie.spawnAt(spawn, plan);
  }
  manager.waveQueue--;
  return zombie;
}

export function stepZombieAasSpawn(manager, player, directorState, colliders, dt, EnemyClass) {
  if (!manager.zombieAas || manager.mode !== 'zombie' || manager.waveIntermission > 0) return null;
  const primary = Array.isArray(player) ? player.find((p) => p?.alive !== false && p?.camera?.position) : player;
  if (!primary?.camera?.position) return null;
  const playerPos = primary.camera.position;
  const playerEye = typeof primary.eyeNow === 'function' ? primary.eyeNow() : (primary.eyeHeight || 1.7);
  const playerFeetY = Number.isFinite(primary.floorY)
    ? primary.floorY
    : Math.max(0, (playerPos.y || playerEye) - playerEye);
  const playerForward = playerForwardXZ(primary);
  const cols = Array.isArray(colliders) ? colliders : [];
  const spawnRadius = manager.zombieAas.cfg.spawnRadius || 0.55;
  const checkNav = manager.navigation && (cols === manager.colliders || cols === manager.moveColliders);
  const step = manager.zombieAas.step({
    playerPos,
    playerForward,
    zombies: manager.enemies,
    directorState,
    aliveCount: manager.aliveCount,
    maxAlive: manager.maxZombiesAlive,
    colliders: cols,
    canPlayerSee: (pt) => {
      const sy = spawnFloorAt(pt.x, pt.z, cols);
      return botLineOfSight(
        { x: playerPos.x, y: playerFeetY, z: playerPos.z },
        { x: pt.x, y: sy + 1.5, z: pt.z },
        cols,
        1.55
      );
    },
    isValidSpawn: (pt) => {
      const sy = spawnFloorAt(pt.x, pt.z, cols);
      const [rx, rz] = resolveCircleBoxes(pt.x, pt.z, spawnRadius, cols, sy, STEP_UP, HEADROOM);
      if (Math.abs(rx - pt.x) > 1e-4 || Math.abs(rz - pt.z) > 1e-4) return false;
      if (checkNav) {
        const c = manager.navigation.cell(pt);
        if (!manager.navigation.isOpen(c.x, c.z)) return false;
        if (manager.navigation.multiLevel && Math.abs(manager.navigation.heightAt(c.x, c.z) - sy) > 0.6) return false;
        const path = manager.navigation.findPath({ x: pt.x, y: sy, z: pt.z }, playerPos, playerFeetY);
        if (path.length === 0) return false;
        const end = path[path.length - 1];
        const endCell = manager.navigation.cell(end);
        if (manager.navigation.multiLevel
          && Math.abs(manager.navigation.heightAt(endCell.x, endCell.z) - playerFeetY) > manager.navigation.maxClimb) {
          return false;
        }
        if (Math.hypot(end.x - playerPos.x, end.z - playerPos.z) > manager.navigation.cellSize * 2) {
          return false;
        }
      }
      return true;
    },
  });
  for (const enemy of step.despawn) {
    manager.aasTransferQueue.push({
      role: enemy.role,
      health: enemy.maxHealth,
      speed: enemy.speed,
      damage: enemy.damage,
      attackRange: enemy.attackRange,
      attackRate: enemy.attackRate,
      detectRange: enemy.detectRange,
      shootRange: enemy.shootRange,
      hitChance: enemy.hitChance,
      windup: enemy.windupTime,
      wanderer: true,
    });
    enemy.alive = false;
    enemy.group.visible = false;
    enemy.wander = null;
  }
  for (const spot of step.spawns) {
    const sy = spawnFloorAt(spot.x, spot.z, cols);
    const plan = manager.aasTransferQueue.shift() || { ...zombieWavePlan(manager.wave), role: 'walker', wanderer: true };
    const spawn = new THREE.Vector3(spot.x, sy, spot.z);
    let zombie = manager.enemies.find((enemy) => enemy.kind === 'zombie' && !enemy.alive && !enemy.group.visible);
    if (!zombie) zombie = manager.registerEnemy(new EnemyClass(manager.scene, spawn, manager, 'zombie', plan));
    else zombie.spawnAt(spawn, plan);
  }
  if (step.blockedByNoSpot && manager.waveQueue === 0 && manager.aliveCount === 0) {
    manager.aasStallTimer += Math.max(0, dt);
    if (manager.aasStallTimer >= 2) {
      manager.zombieAas.pendingTransfer = 0;
      manager.aasTransferQueue = [];
      manager.aasStallTimer = 0;
    }
  } else {
    manager.aasStallTimer = 0;
  }
  return step;
}

export function alertNearbyZombieWanderers(manager, origin, radius = ZOMBIE_WANDER.rippleRadius) {
  if (!origin || !(radius > 0)) return 0;
  let woken = 0;
  for (const enemy of manager.enemies) {
    if (!enemy.alive || enemy.kind !== 'zombie' || enemy.alerted) continue;
    const ep = enemy.group.position;
    if (Math.hypot(ep.x - origin.x, ep.z - origin.z) <= radius && enemy.alert(false)) woken++;
  }
  return woken;
}

export function triggerZombieCallerHorde(manager, callerEnemy) {
  if (!callerEnemy?.group?.position) return { woken: 0, mobCount: 0 };
  const woken = alertNearbyZombieWanderers(manager, callerEnemy.group.position, 18);
  const mobCount = manager.zombieDirector.triggerImmediateMob(manager.waveQueue, 3);
  if (mobCount > 0) manager.spawnCooldown = Math.min(manager.spawnCooldown, 0.05);
  manager.onCallerTriggered?.(callerEnemy, mobCount, woken);
  return { woken, mobCount };
}

export function stepZombieDirectorFrame(manager, dt, player) {
  const candidates = Array.isArray(player) ? player : [player];
  let primary = null;
  let lowestRatio = Infinity;
  for (const candidate of candidates) {
    if (!candidate?.camera?.position || candidate.alive === false) continue;
    const maxHp = Number.isFinite(candidate.maxHealth) && candidate.maxHealth > 0 ? candidate.maxHealth : 100;
    const ratio = Number.isFinite(candidate.health) ? candidate.health / maxHp : 1;
    if (!primary || ratio < lowestRatio) { primary = candidate; lowestRatio = ratio; }
  }
  const pos = primary?.camera?.position || null;
  if (pos) { manager.lastZombieTargetPos.x = pos.x; manager.lastZombieTargetPos.z = pos.z; manager.hasZombieTargetPos = true; }
  const contactRange = manager.zombieDirector.cfg.contactRange;
  let engagedCount = 0;
  for (const enemy of manager.enemies) {
    if (!enemy.alive || enemy.kind !== 'zombie' || !enemy.alerted) continue;
    if (enemy.windup > 0) { engagedCount++; continue; }
    const ep = enemy.group.position;
    for (const candidate of candidates) {
      const cp = candidate?.camera?.position;
      if (!cp || candidate.alive === false) continue;
      if (Math.hypot(ep.x - cp.x, ep.z - cp.z) <= contactRange) { engagedCount++; break; }
    }
  }
  const prevState = manager.zombieDirector.state;
  const decision = manager.zombieDirector.step({
    dt,
    engagedCount: manager.waveIntermission > 0 ? 0 : engagedCount,
    aliveCount: manager.aliveCount,
    waveQueue: manager.waveQueue,
    playerHealth: Number.isFinite(primary?.health) ? primary.health : null,
    playerMaxHealth: Number.isFinite(primary?.maxHealth) ? primary.maxHealth : 100,
    playerX: pos ? pos.x : NaN,
    playerZ: pos ? pos.z : NaN,
  });
  if (prevState !== decision.state) {
    if (prevState === DIRECTOR_STATES.RELAX && decision.state === DIRECTOR_STATES.BUILD_UP) {
      manager.spawnCooldown = Math.min(manager.spawnCooldown, 0.15);
    }
    manager.onDirectorStateChange?.(decision.state, prevState, decision.intensity);
  }
  return decision;
}
