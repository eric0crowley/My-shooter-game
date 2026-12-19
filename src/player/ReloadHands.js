import { shellPush } from './ShellCycle.js';
import * as THREE from 'three';

function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / Math.max(1e-6, edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * D1 / D2: shared reload phase contract consumed by FPP hand poses, TPP body animation,
 * and LAN player state snapshots.
 */
export function resolveReloadPhase({ reloading = false, reloadRemaining = 0, reloadTotal = 1.4, weaponId = 'rifle' } = {}) {
  if (!reloading) {
    return { active: false, phase: 'idle', progress: 0, supportWeight: 0, socket: 'grip' };
  }
  const total = Number.isFinite(reloadTotal) && reloadTotal > 0.05 ? reloadTotal : 1.4;
  const rem = Number.isFinite(reloadRemaining) ? Math.max(0, reloadRemaining) : 0;
  const progress = Math.max(0, Math.min(1, 1 - rem / total));

  if (weaponId === 'shotgun') {
    if (progress < 0.14) return { active: true, phase: 'start', progress, supportWeight: smoothstep(0, 0.14, progress) * 0.85, socket: 'mag' };
    if (progress < 0.80) return { active: true, phase: 'mag-in', progress, supportWeight: 0.85, socket: 'mag' };
    if (progress < 0.94) return { active: true, phase: 'bolt', progress, supportWeight: 1, socket: 'pump' };
    return { active: true, phase: 'regrip', progress, supportWeight: 1 - smoothstep(0.94, 1, progress), socket: 'grip' };
  }

  if (progress < 0.12) {
    return { active: true, phase: 'start', progress, supportWeight: smoothstep(0, 0.12, progress) * 0.45, socket: 'mag' };
  }
  if (progress < 0.28) {
    return { active: true, phase: 'release', progress, supportWeight: 0.45 + 0.55 * smoothstep(0.12, 0.28, progress), socket: 'mag' };
  }
  if (progress < 0.52) {
    return { active: true, phase: 'mag-out', progress, supportWeight: 1, socket: 'mag' };
  }
  if (progress < 0.74) {
    return { active: true, phase: 'mag-in', progress, supportWeight: 1, socket: 'mag' };
  }
  if (progress < 0.88) {
    return { active: true, phase: 'bolt', progress, supportWeight: 1, socket: 'bolt' };
  }
  return { active: true, phase: 'regrip', progress, supportWeight: 1 - smoothstep(0.88, 1, progress), socket: 'grip' };
}

const _magWorld = new THREE.Vector3();
const _invInst = new THREE.Matrix4();

function nodeLocalInInstance(node, viewInstance, out) {
  if (!node || !viewInstance) return false;
  viewInstance.updateMatrixWorld(true);
  node.updateMatrixWorld(true);
  _invInst.copy(viewInstance.matrixWorld).invert();
  out.setFromMatrixPosition(node.matrixWorld).applyMatrix4(_invInst);
  return Number.isFinite(out.x) && Number.isFinite(out.y) && Number.isFinite(out.z);
}

/**
 * D1: support-hand reload choreography controller for SkinViewArms.
 * Reuses a cloned target slot without mutating viewInstance.userData.handTargets,
 * and cleans up immediately on cancel, weapon switch, death, or pause.
 */
export function createReloadHandPoseController() {
  const scratchLeftWrist = new THREE.Vector3();
  const scratchGoal = new THREE.Vector3();
  const mechanism = new THREE.Vector3();
  let lastWeaponId = null;
  let lastPhase = 'idle';

  function reset() {
    lastWeaponId = null;
    lastPhase = 'idle';
  }

  function resolve(weapon, targets, { reduceMotion = false, paused = false, playerDead = false } = {}) {
    if (!targets || !targets.l?.wrist || !targets.r?.wrist) return targets;
    const cur = weapon?.current;
    if (!cur || paused || playerDead || cur.id !== lastWeaponId) {
      lastWeaponId = cur?.id || null;
      if (paused || playerDead || !cur?.reloading) {
        lastPhase = 'idle';
        return targets;
      }
    }
    const state = resolveReloadPhase({
      reloading: !!cur.reloading,
      reloadRemaining: cur.reloadRemaining,
      reloadTotal: cur.reload,
      weaponId: cur.id,
    });
    lastPhase = state.phase;
    if (!state.active || state.supportWeight <= 1e-4) return targets;

    const inst = weapon.viewInstance;
    const parts = weapon.parts || {};
    const fallbacks = targets.reloadSockets || {};
    const baseWrist = targets.l.wrist;

    // Evaluate the handoff from absolute reload time, not the previous frame.
    // Retain the mechanism through regrip: supportWeight releases it to grip.
    const shotgun = cur.id === 'shotgun';
    const t = state.progress;
    const transfer = shotgun ? smoothstep(.80,.86,t) : smoothstep(.68,.81,t);
    const liveMag = nodeLocalInInstance(parts.magNode, inst, _magWorld);
    if (liveMag) {
      scratchGoal.copy(_magWorld);
      scratchGoal.y -= .04;
    } else if (fallbacks.mag) {
      scratchGoal.fromArray(fallbacks.mag).add(baseWrist);
    } else {
      scratchGoal.set(baseWrist.x + .02, baseWrist.y - .14, baseWrist.z + .09);
    }
    if (shotgun) {
      scratchGoal.y -= .045 * (1 - shellPush(t, cur.reloadBeat?.shells));
    } else if (!liveMag) {
      scratchGoal.y -= .09 * smoothstep(.28,.44,t) * (1 - smoothstep(.52,.72,t));
    }
    if (transfer > 0) {
      const node = shotgun ? parts.pumpNode : parts.boltNode;
      const offset = shotgun ? fallbacks.pump : fallbacks.bolt;
      if (nodeLocalInInstance(node, inst, mechanism)) {
        // The moving socket already includes the mechanical travel.
        mechanism.x -= shotgun ? 0 : .025;
        mechanism.y -= shotgun ? .03 : .015;
      } else if (offset) {
        mechanism.fromArray(offset).add(baseWrist);
      } else mechanism.copy(baseWrist);
      scratchGoal.lerp(mechanism, transfer);
    }

    const motionScale = reduceMotion ? 0.45 : 1;
    const w = Math.max(0, Math.min(1, (shotgun && t >= .8 ? state.supportWeight * (.85 + .15 * transfer) : state.supportWeight) * motionScale));
    scratchLeftWrist.copy(baseWrist).lerp(scratchGoal, w);

    return {
      ...targets,
      l: { ...targets.l, wrist: scratchLeftWrist },
    };
  }

  return {
    resolve,
    reset,
    get lastPhase() { return lastPhase; },
  };
}
