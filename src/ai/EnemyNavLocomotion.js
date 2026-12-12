import { clamp, resolveCircleBoxes, floorHeightAt, landingSurfaceAt, BOT_STEP_UP, STEP_UP, HEADROOM, segmentIntersectsBox } from '../core/collision.js';
import { advanceMotion, chooseOffset, createMotion, shortestAngle } from './BotLocomotion.js';

const SEPARATION_SLACK = 0.9;
const SEPARATION_STEP = 0.12;
const _walkBox = { minX: 0, maxX: 0, minZ: 0, maxZ: 0 };

export function canWalkDirect(from, target, fromFloor, targetFeet, colliders, radius = 0.35, ignore = null, ignoreSrc = null) {
  if (targetFeet !== null && Math.abs(targetFeet - fromFloor) > 0.6) return false;
  const x0 = from.x, z0 = from.z, x1 = target.x, z1 = target.z;
  for (let i = 0; i < colliders.length; i++) {
    const b = colliders[i];
    if (b === ignore || b === ignoreSrc) continue;
    if (b.floor && !b.climb && b.maxY <= fromFloor + BOT_STEP_UP) continue;
    if ((b.minY || 0) >= fromFloor + HEADROOM || (b.maxY ?? Infinity) <= fromFloor + STEP_UP) continue;
    _walkBox.minX = b.minX - radius; _walkBox.maxX = b.maxX + radius;
    _walkBox.minZ = b.minZ - radius; _walkBox.maxZ = b.maxZ + radius;
    if (segmentIntersectsBox(x0, z0, x1, z1, _walkBox)) return false;
  }
  return true;
}

export function moveEnemyToward(enemy, target, dt, colliders, bounds, distance, isWaypoint = false, speed = enemy.speed * enemy.speedScale) {
  const from = enemy.group.position;
  const motion = enemy.motion || (enemy.motion = createMotion());
  const canMove = Number.isFinite(dt) && dt > 0;
  const stopAt = isWaypoint ? 0.2 : enemy.attackRange * 0.8;
  if (!canMove || distance <= stopAt) {
    const braked = advanceMotion(motion, { desiredAngle: motion.heading, targetSpeed: 0, dt });
    motion.speed = braked.speed;
    enemy.botMoving = false;
    return;
  }
  const baseAngle = Math.atan2(target.x - from.x, target.z - from.z);
  const offsets = [0, 0.55, -0.55, 1.05, -1.05, 1.6, -1.6];
  const probeStep = Math.max(motion.speed || 0, 0.35) * dt;
  let best = { offset: 0, x: from.x, z: from.z, distance };

  for (const offset of offsets) {
    if (motion.wallSide && offset !== 0 && Math.sign(offset) !== motion.wallSide) continue;
    const angle = baseAngle + offset;
    let x = from.x + Math.sin(angle) * probeStep;
    let z = from.z + Math.cos(angle) * probeStep;
    [x, z] = resolveCircleBoxes(x, z, enemy.radius, colliders, enemy.floorY || 0, BOT_STEP_UP);
    x = clamp(x, -bounds + enemy.radius, bounds - enemy.radius);
    z = clamp(z, -bounds + enemy.radius, bounds - enemy.radius);
    const nextDistance = Math.hypot(target.x - x, target.z - z);
    if (nextDistance < best.distance - 0.0001) best = { offset, x, z, distance: nextDistance };
  }

  if (motion.stallX !== undefined && Math.hypot(from.x - motion.stallX, from.z - motion.stallZ) > 1.5) {
    motion.wallStalls = 0;
  }
  const bestStep = Math.hypot(best.x - from.x, best.z - from.z);
  const clearForward = best.distance < distance - 0.0001 && bestStep >= probeStep * 0.75;
  let usedSlide = false;
  if (clearForward && best.offset === 0) {
    motion.wallSide = 0;
  } else if (clearForward && Math.abs(best.offset) >= 1.0) {
    if (!motion.wallSide) motion.wallSide = Math.sign(best.offset);
  } else if (!clearForward && ((motion.blocked || 0) >= 0.06 || motion.wallSide) && (motion.wallStalls || 0) < 2) {
    const pref = motion.wallSide || 1;
    const lat = [1.35 * pref, 1.75 * pref, -1.35 * pref, -1.75 * pref];
    let slideBest = null;
    for (const offset of lat) {
      if (slideBest && motion.wallSide && Math.sign(offset) !== motion.wallSide) break;
      const angle = baseAngle + offset;
      let x = from.x + Math.sin(angle) * probeStep;
      let z = from.z + Math.cos(angle) * probeStep;
      [x, z] = resolveCircleBoxes(x, z, enemy.radius, colliders, enemy.floorY || 0, BOT_STEP_UP);
      x = clamp(x, -bounds + enemy.radius, bounds - enemy.radius);
      z = clamp(z, -bounds + enemy.radius, bounds - enemy.radius);
      const stepGot = Math.hypot(x - from.x, z - from.z);
      if (stepGot < probeStep * 0.6) continue;
      const nextDistance = Math.hypot(target.x - x, target.z - z);
      if (!slideBest || stepGot > slideBest.stepGot + 0.0005 ||
          (Math.abs(stepGot - slideBest.stepGot) <= 0.0005 && nextDistance < slideBest.distance)) {
        slideBest = { offset, x, z, distance: nextDistance, stepGot };
      }
    }
    if (slideBest) {
      const nextSide = Math.sign(slideBest.offset);
      if (!motion.wallSide || nextSide !== motion.wallSide) {
        motion.wallStalls = (motion.wallStalls || 0) + 1;
        if (motion.wallStalls === 1) { motion.stallX = from.x; motion.stallZ = from.z; }
      }
      if ((motion.wallStalls || 0) < 2) {
        best = slideBest;
        motion.wallSide = nextSide;
        motion.hold = 0;
        usedSlide = true;
      }
    }
  }

  const wanted = chooseOffset(motion, best.offset, dt);
  motion.offset = wanted.offset;
  motion.hold = usedSlide ? 0 : wanted.hold;

  const step = advanceMotion(motion, {
    desiredAngle: baseAngle + motion.offset,
    targetSpeed: speed,
    dt,
  });
  let x = from.x + step.dx;
  let z = from.z + step.dz;
  [x, z] = resolveCircleBoxes(x, z, enemy.radius, colliders, enemy.floorY || 0, BOT_STEP_UP);
  x = clamp(x, -bounds + enemy.radius, bounds - enemy.radius);
  z = clamp(z, -bounds + enemy.radius, bounds - enemy.radius);

  const asked = Math.hypot(step.dx, step.dz);
  const got = Math.hypot(x - from.x, z - from.z);
  const blocked = asked > 1e-4 && got < asked * 0.5;
  motion.blocked = blocked ? Math.min(0.35, (motion.blocked || 0) + dt) : 0;
  motion.heading = step.heading;
  if (blocked) {
    motion.speed = 0;
    enemy.botMoving = false;
    return;
  }
  motion.speed = step.speed;
  if (Math.abs(shortestAngle(step.heading, baseAngle + motion.offset)) > 0.5) motion.hold = 0;

  enemy.botMoving = got > 0.0001;
  from.x = x;
  from.z = z;
  if (enemy.botMoving && (enemy.manager?.multiLevel || enemy.manager?.climbable || (enemy.floorY || 0) > 0)) {
    const fy = enemy.floorY || 0;
    const nf = Math.max(
      floorHeightAt(from.x, from.z, fy, colliders, BOT_STEP_UP),
      landingSurfaceAt(from.x, from.z, fy, colliders),
    );
    if (nf < fy - .6) enemy.climb = { up: false, t: 0, dur: Math.min(.55, .22 + (fy - nf) * .09), x0: from.x, z0: from.z, y0: from.y, x1: from.x, z1: from.z, y1: nf };
    else { enemy.floorY = nf; from.y = nf; }
  }
}

export function climbEnemyToward(enemy, target, feet, dt, colliders, bounds) {
  const from = enemy.group.position, floorY = enemy.floorY || 0;
  let s = enemy.manager.climbSurfaceAt(target.x, target.z, feet, false);
  if (!s && floorY < feet - BOT_STEP_UP) {
    const fs = enemy.manager.climbSurfaceAt(target.x, target.z, feet, true);
    if (fs) {
      const nav = enemy.manager.navigation;
      const end = enemy.path && enemy.path.length ? enemy.path[enemy.path.length - 1] : null;
      const endH = nav && end ? nav.heightAt(nav.cell(end).x, nav.cell(end).z) : floorY;
      const noStairGoal = !nav || !end || Math.abs(endH - feet) > 0.6;
      if (noStairGoal) s = fs;
    }
  }
  if (!s) return false;
  const h = s.maxY - floorY;
  if (h > 3.15 || h < .3) return false;
  const ex = clamp(from.x, s.minX, s.maxX), ez = clamp(from.z, s.minZ, s.maxZ);
  const d = Math.hypot(from.x - ex, from.z - ez);
  if (d > 3.5) return false;
  if (!canWalkDirect(from, { x: ex, z: ez }, floorY, null, colliders, 0.25, s, s.src)) return false;
  const nx = (ex - from.x) / (d || 1), nz = (ez - from.z) / (d || 1);
  const padX = Math.min(0.25, (s.maxX - s.minX) * 0.35);
  const padZ = Math.min(0.25, (s.maxZ - s.minZ) * 0.35);
  const x1 = clamp(ex + nx * (enemy.radius + .3), s.minX + padX, s.maxX - padX);
  const z1 = clamp(ez + nz * (enemy.radius + .3), s.minZ + padZ, s.maxZ - padZ);
  for (let i = 0; i < colliders.length; i++) {
    const b = colliders[i];
    if (b === s || b === s.src) continue;
    if ((b.minY || 0) >= s.maxY + HEADROOM || (b.maxY ?? Infinity) <= s.maxY + 0.05) continue;
    if (x1 + 0.35 > b.minX && x1 - 0.35 < b.maxX && z1 + 0.35 > b.minZ && z1 - 0.35 < b.maxZ) return false;
  }
  if (d > enemy.radius + .35) { enemy.moveToward({ x: ex, z: ez }, dt, colliders, bounds, d, true); return true; }
  const dur = h <= BOT_STEP_UP ? 0.32 + h * 0.14 : (enemy.kind === 'zombie' ? .95 : .75) + h * .1;
  enemy.climb = { up: true, t: 0, dur, x0: from.x, z0: from.z, y0: from.y, x1, z1, y1: s.maxY };
  enemy.group.rotation.y = Math.atan2(x1 - from.x, z1 - from.z);
  return true;
}

export function stepEnemyClimb(enemy, dt) {
  const c = enemy.climb, p = enemy.group.position;
  c.t += dt;
  const k = Math.min(1, c.t / c.dur);
  if (c.up) {
    const ky = Math.min(1, k / .65), kx = Math.max(0, (k - .45) / .55);
    p.y = c.y0 + (c.y1 - c.y0) * (1 - (1 - ky) * (1 - ky));
    p.x = c.x0 + (c.x1 - c.x0) * kx; p.z = c.z0 + (c.z1 - c.z0) * kx;
  } else p.y = c.y0 + (c.y1 - c.y0) * k * k;
  enemy.botMoving = c.up;
  if (k >= 1) { enemy.floorY = c.y1; p.y = c.y1; enemy.climb = null; enemy.path = []; enemy.pathTimer = 0; }
}

export function navigateEnemyToward(enemy, target, dt, colliders, bounds, distance, canSeeTarget, targetFeet = null) {
  const from = enemy.group.position;
  const direct = targetFeet !== null
    ? canWalkDirect(from, target, enemy.floorY || 0, targetFeet, colliders)
    : canSeeTarget;
  if (direct || !enemy.manager.navigation) {
    enemy.path = [];
    enemy.pathTimer = 0;
    enemy.moveToward(target, dt, colliders, bounds, distance);
    return;
  }
  if ((enemy.motion?.blocked || 0) >= 0.25) enemy.pathTimer = 0;
  enemy.pathTimer -= dt;
  if (enemy.pathTimer <= 0) {
    const climbSurf = targetFeet !== null ? enemy.manager.climbSurfaceAt?.(target.x, target.z, targetFeet, false) : null;
    const navGoalY = climbSurf ? (climbSurf.minY || 0) : targetFeet;
    enemy.path = enemy.manager.navigation.findPath(from, target, navGoalY);
    enemy.pathTimer = 0.9 + Math.random() * 0.3;
  }
  while (enemy.path.length && Math.hypot(enemy.path[0].x - from.x, enemy.path[0].z - from.z) < 0.45) enemy.path.shift();
  let skips = 0;
  while (enemy.path.length > 1 && skips < 3) {
    if (!canWalkDirect(from, enemy.path[1], enemy.floorY || 0, enemy.floorY || 0, colliders, enemy.radius * 0.8)) break;
    enemy.path.shift();
    skips++;
  }
  if (enemy.path.length === 1 && (targetFeet === null || Math.abs(targetFeet - (enemy.floorY || 0)) <= 0.6)) {
    const w = enemy.path[0];
    if (Math.hypot(target.x - w.x, target.z - w.z) >= distance - 0.3) enemy.path.shift();
  }
  const waypoint = enemy.path[0] || target;
  const waypointDistance = Math.hypot(waypoint.x - from.x, waypoint.z - from.z);
  enemy.moveToward(waypoint, dt, colliders, bounds, waypointDistance, true);
}

export function separateManagerBots(manager, colliders) {
  const list = manager.enemies;
  if (list.length < 2) return 0;
  const cols = colliders || manager.moveColliders || manager.colliders || [];
  let pairs = 0;
  for (let i = 0; i < list.length; i++) {
    const a = list[i];
    if (!a.alive || a.climb) continue;
    const pa = a.group.position;
    for (let j = i + 1; j < list.length; j++) {
      const b = list[j];
      if (!b.alive || b.climb) continue;
      const pb = b.group.position;
      const min = (a.radius + b.radius) * SEPARATION_SLACK;
      const dx = pb.x - pa.x, dz = pb.z - pa.z;
      const gap = Math.hypot(dx, dz);
      if (gap >= min) continue;
      let nx, nz, overlap;
      if (gap < 1e-4) {
        const angle = i * 2.39996 + j * 1.7;
        nx = Math.cos(angle); nz = Math.sin(angle); overlap = min;
      } else {
        nx = dx / gap; nz = dz / gap; overlap = min - gap;
      }
      const push = Math.min(overlap, SEPARATION_STEP) * .5;
      manager.shoveBot(a, -nx, -nz, push, cols);
      manager.shoveBot(b, nx, nz, push, cols);
      pairs++;
    }
  }
  return pairs;
}

export function shoveManagerBot(manager, bot, nx, nz, amount, colliders) {
  if (!(amount > 0)) return false;
  const p = bot.group.position, r = bot.radius;
  const [rawX, rawZ] = resolveCircleBoxes(p.x + nx * amount, p.z + nz * amount, r, colliders, bot.floorY || 0, BOT_STEP_UP);
  const x = clamp(rawX, -manager.bounds + r, manager.bounds - r);
  const z = clamp(rawZ, -manager.bounds + r, manager.bounds - r);
  if (manager.climbable || manager.multiLevel) {
    const nextFloor = floorHeightAt(x, z, bot.floorY || 0, colliders, BOT_STEP_UP);
    if (Math.abs(nextFloor - (bot.floorY || 0)) > BOT_STEP_UP) return false;
    bot.floorY = nextFloor;
    p.y = nextFloor;
  }
  bot.shoveX = (bot.shoveX || 0) + (x - p.x);
  bot.shoveZ = (bot.shoveZ || 0) + (z - p.z);
  p.x = x;
  p.z = z;
  return true;
}
