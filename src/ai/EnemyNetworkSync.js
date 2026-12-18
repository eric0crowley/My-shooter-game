import { ZOMBIE_ROLES } from '../characters/RiggedCharacters.js';
import { advanceStep } from '../audio/BotSteps.js';
import * as THREE from 'three';

export function serializeEnemyNetworkState(manager) {
  return {
    mode: manager.mode,
    wave: manager.wave,
    waveQueue: manager.waveQueue,
    waveIntermission: manager.waveIntermission,
    kills: manager.kills,
    enemies: manager.enemies.map((enemy) => ({
      id: enemy.netId,
      kind: enemy.kind,
      x: enemy.group.position.x,
      y: enemy.group.position.y,
      z: enemy.group.position.z,
      yaw: enemy.group.rotation.y,
      health: enemy.health,
      maxHealth: enemy.maxHealth,
      alive: enemy.alive,
      animationTime: enemy.animationTime,
      speed: enemy.speed,
      role: enemy.role,
      winding: enemy.windup > 0,
      shots: enemy.shotSeq || 0,
      shotTarget: enemy.lastShotTarget || null,
    })),
  };
}

export function applyEnemyNetworkState(manager, state, EnemyClass) {
  if (!state || !Array.isArray(state.enemies)) return;
  const prevWave = manager.wave;
  const prevIntermission = manager.waveIntermission;
  manager.mode = state.mode === 'zombie' ? 'zombie' : 'training';
  manager.wave = Math.max(0, Math.floor(Number(state.wave) || 0));
  manager.waveQueue = Math.max(0, Math.floor(Number(state.waveQueue) || 0));
  manager.waveIntermission = Math.max(0, Number(state.waveIntermission) || 0);
  manager.kills = Math.max(0, Math.floor(Number(state.kills) || 0));
  manager.score = manager.kills;
  if (manager.mode === 'zombie' && prevWave > 0) {
    if (prevIntermission === 0 && manager.waveIntermission > 0 && manager.wave === prevWave) {
      manager.onWaveCleared?.(manager.wave);
    } else if (manager.wave > prevWave) {
      manager.onWaveStart?.(manager.wave);
    }
  }

  const firstSync = !manager._netSynced;
  const receivedIds = new Set();
  let highestId = 0;
  for (const remote of state.enemies) {
    const id = remote?.id;
    const x = Number(remote?.x);
    const y = Number(remote?.y);
    const z = Number(remote?.z);
    if (typeof id !== 'number' || !Number.isInteger(id) || id < 1 || ![x, y, z].every(Number.isFinite)) continue;
    const kind = remote.kind === 'zombie' ? 'zombie' : 'bot';
    const maxHealth = Math.max(1, Number(remote.maxHealth) || 100);
    const role = kind === 'zombie' && typeof remote.role === 'string' && Object.hasOwn(ZOMBIE_ROLES, remote.role) ? remote.role : (kind === 'zombie' ? 'walker' : 'soldier');
    let enemy = manager.enemies.find((candidate) => candidate.netId === id);
    const isNew = !enemy;
    const rawShots = remote?.shots;
    const remoteShots = typeof rawShots === 'number' && Number.isSafeInteger(rawShots) && rawShots >= 0 ? Math.min(rawShots, 1000000) : 0;
    if (isNew) {
      enemy = new EnemyClass(manager.scene, new THREE.Vector3(x, y, z), manager, kind, {
        health: maxHealth,
        speed: Math.max(0, Number(remote.speed) || 0),
        role,
      });
      enemy.netId = id;
      enemy.shotSeq = remoteShots;
      manager.enemies.push(enemy);
    }

    const suppressTransitions = isNew || firstSync;
    const alive = remote.alive === true;
    const wasAlive = !suppressTransitions && enemy.alive;
    const freshLife = alive && (!wasAlive || enemy.role !== role);
    if (!isNew && freshLife) {
      enemy.spawnAt(new THREE.Vector3(x, y, z), {
        health: maxHealth,
        speed: Math.max(0, Number(remote.speed) || enemy.speed),
        role,
      });
    }
    if (remote.winding === true && !enemy.remoteWinding) enemy.animatedZombie?.attack();
    enemy.remoteWinding = remote.winding === true;
    enemy.alive = alive;
    if (suppressTransitions && !alive) {
      enemy.deathRemaining = 0;
      enemy.group.visible = false;
    } else if (!alive && wasAlive) {
      const playingDeath = enemy.animatedZombie?.play?.('death', false);
      if (playingDeath) {
        const ownDeath = enemy.animatedZombie.puppet?.duration?.('death');
        enemy.deathRemaining = ownDeath > 0 ? Math.min(5, Math.max(.4, ownDeath)) : Math.min(2.5, Math.max(.4, enemy.animatedZombie.oneShotRemaining));
        enemy.group.visible = true;
      } else {
        enemy.deathRemaining = 0;
        enemy.group.visible = false;
      }
      manager.onKillEvent?.(enemy);
    } else {
      enemy.group.visible = alive || (enemy.deathRemaining || 0) > 0;
    }
    const dx = x - enemy.group.position.x, dz = z - enemy.group.position.z;
    const distance = Math.hypot(dx, dz);
    const interval = manager.elapsed - (enemy.netMotionAt ?? manager.elapsed);
    const speed = alive && !freshLife && interval > 0 && interval <= .5 ? distance / interval : 0;
    enemy.actualMoveSpeed = Number.isFinite(speed) && speed <= 20 ? speed : 0;
    enemy.botMoving = enemy.actualMoveSpeed > .05 && distance > .025;
    enemy.actualMoveVec = enemy.botMoving ? { x: dx, z: dz } : null;
    enemy.netMotionAt = manager.elapsed;
    enemy.group.position.set(x, y, z);
    // Only confirmed displacement pays for footsteps. Integrating the last
    // reported speed on every render tick invents movement during packet loss.
    if (freshLife || !alive || interval > .5) enemy.stepDistance = 0;
    else if (interval > 0) {
      const step = advanceStep(enemy.stepDistance || 0, speed, interval, { zombie: kind === 'zombie' });
      enemy.stepDistance = step.distance;
      if (step.step) manager.onBotStep?.(enemy, step.sprint);
    }
    enemy.group.rotation.y = Number.isFinite(Number(remote.yaw)) ? Number(remote.yaw) : 0;
    if (!suppressTransitions && remoteShots > (enemy.shotSeq || 0)) {
      enemy.shotSeq = Math.min(remoteShots, (enemy.shotSeq || 0) + 32);
      if (alive) {
        enemy.operator?.shot();
        enemy.animatedZombie?.shot?.();
        const st = remote.shotTarget;
        if (Array.isArray(st) && st.length >= 3 && [st[0], st[1], st[2]].every(Number.isFinite)) {
          const targetPt = { x: Number(st[0]), y: Number(st[1]), z: Number(st[2]) };
          const hit = !!st[3];
          manager.onBotShot?.(enemy.group.position, targetPt, hit, null);
          manager.spawnTracer(enemy.group.position, targetPt, hit);
        }
      }
    } else if (remoteShots > (enemy.shotSeq || 0)) {
      enemy.shotSeq = remoteShots;
    }
    enemy.maxHealth = maxHealth;
    enemy.health = Math.max(0, Math.min(maxHealth, Number(remote.health) || 0));
    if (Number.isFinite(Number(remote.animationTime))) enemy.animationTime = Number(remote.animationTime);
    enemy.respawnAt = null;
    receivedIds.add(id);
    highestId = Math.max(highestId, id);
  }

  for (const enemy of manager.enemies) {
    if (!receivedIds.has(enemy.netId)) {
      enemy.alive = false;
      enemy.deathRemaining = 0;
      enemy.group.visible = false;
    }
  }
  manager.nextNetId = Math.max(manager.nextNetId, highestId + 1);
  manager._netSynced = true;
}
