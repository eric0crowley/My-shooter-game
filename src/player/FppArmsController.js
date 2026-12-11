import * as THREE from 'three';
import { SkinViewArms, waitForOwnRigArms } from './SkinViewArms.js';
import { VIEW_LAYER } from './ViewArms.js';
import { applyExtraCalibration, clampReachTarget } from './ExtraWeaponCalibrations.js';
import { createReloadHandPoseController } from './ReloadHands.js';

/**
 * C3 / C4 / D1 / F1 controller for first-person operator arms.
 * Handles asynchronous rig availability, rapid operator switches, fallback safety,
 * supplemental calibration, reload hand choreography, and clean disposal.
 */
export function createFppArmsController({
  camera,
  weapon,
  debugFlags,
  SkinViewArmsClass = SkinViewArms,
  waitForOwnRig = waitForOwnRigArms,
  warn = (...args) => console.warn(...args),
}) {
  let fppArms = null;
  let fppArmsSig = '';
  let buildEpoch = 0;
  const reloadPose = createReloadHandPoseController();
  const calibratedCache = new WeakMap();
  const scratchClamp = new THREE.Vector3();

  function clearArms() {
    fppArmsSig = '';
    if (fppArms) {
      fppArms.dispose();
      fppArms = null;
    }
    weapon.setSkinArms(false);
    reloadPose.reset();
  }

  function hasArms() {
    return !!fppArms;
  }

  function currentWeaponModelId() {
    const id = weapon.current?.id;
    return id ? (weapon.loadout?.[id]?.model || null) : null;
  }

  function buildCalibratedTargets(rawTargets, arms) {
    if (!rawTargets) return null;
    const modelId = currentWeaponModelId();
    const weaponId = weapon.current?.id || null;
    const reach = arms?.reach0 ? arms.reach0 * (arms.scale || 1) : null;
    let cached = calibratedCache.get(rawTargets);
    if (!cached || cached.modelId !== modelId || cached.weaponId !== weaponId) {
      const next = applyExtraCalibration(rawTargets, { modelId, weaponId, armReach: reach });
      cached = { modelId, weaponId, targets: next };
      calibratedCache.set(rawTargets, cached);
    }
    return cached.targets;
  }

  function parseFloatFlag(name) {
    const raw = debugFlags?.get?.(name);
    const val = parseFloat(raw);
    return Number.isFinite(val) ? val : null;
  }

  function update(dt, {
    running,
    thirdPerson,
    playerDead = false,
    reduceMotion = false,
    playerBodyCtl,
    ensurePlayerBody,
    viewPresentationState,
  }) {
    const stockArms = !!debugFlags?.has?.('stockarms');
    const fpp = !!running && !thirdPerson && !stockArms;
    if (!fpp) {
      if (fppArms) fppArms.group.visible = false;
      if (!running || playerDead) reloadPose.reset();
      return;
    }
    if (!playerBodyCtl) {
      ensurePlayerBody?.();
      return;
    }
    const actor = playerBodyCtl.actor;
    if (waitForOwnRig(actor.operatorSkin, actor.puppet)) {
      buildEpoch++;
      clearArms();
      return;
    }
    const sig = `${actor.operatorSkin?.id || ''}|${actor.model?.userData?.operatorBody || ''}|${actor.puppet ? actor.puppetKey : '-'}`;
    if (sig !== fppArmsSig) {
      const seq = ++buildEpoch;
      clearArms();
      fppArmsSig = sig;
      try {
        const arms = new SkinViewArmsClass(actor.visualModel, {
          layer: VIEW_LAYER,
          isolateWeights: actor.operatorSkin?.item?.operatorId === 'soldier',
          capCut: !debugFlags?.has?.('armshell'),
          debugMaterial: debugFlags?.get?.('armdebug'),
          isolation: debugFlags?.get?.('armisolation') || 'arm',
          shoulderDepth: debugFlags?.has?.('armdepth') ? (parseFloatFlag('armdepth') ?? -0.5) : -0.5,
        });
        // Guard against an interleaved or cancelled build overwriting newer state.
        if (seq !== buildEpoch) {
          arms.dispose?.();
          return;
        }
        if (arms.ok) {
          fppArms = arms;
          camera.add(arms.group);
        }
      } catch (error) {
        warn('Operator arms unavailable; stock arms stay.', error);
      }
      weapon.setSkinArms(!!fppArms);
    }

    const vis = viewPresentationState();
    if (fppArms) fppArms.group.visible = vis.showFppSkinArms;
    if (!vis.showFppSkinArms) return;

    const rawTargets = weapon.viewInstance?.userData?.handTargets || null;
    if (!rawTargets) {
      fppArms?.update(weapon.viewInstance, null, dt);
      return;
    }

    const calibrated = buildCalibratedTargets(rawTargets, fppArms);
    const posed = reloadPose.resolve(weapon, calibrated, {
      reduceMotion,
      paused: !running,
      playerDead,
    });
    if (posed && posed !== calibrated && posed.l?.wrist && posed.r?.wrist) {
      const reach = fppArms?.reach0 ? fppArms.reach0 * (fppArms.scale || 1) : 0.52;
      clampReachTarget(posed.l.wrist, posed.r.wrist, reach * 0.96, scratchClamp);
      posed.l.wrist.copy(scratchClamp);
    }
    fppArms?.update(weapon.viewInstance, posed, dt);
  }

  function dispose() {
    buildEpoch++;
    clearArms();
  }

  return {
    update,
    dispose,
    hasArms,
    get signature() { return fppArmsSig; },
    get reloadPhase() { return reloadPose.lastPhase; },
    get arms() { return fppArms; },
  };
}
