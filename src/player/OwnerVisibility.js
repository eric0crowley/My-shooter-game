/**
 * E1 / E2: Visibility contract across owner FPP, owner TPP, shadows, menu preview,
 * and remote observers, plus an opt-in owner FPP legs/lower-torso sample behind a feature flag.
 */

export function resolveVisibilityContract({
  role = 'owner',
  thirdPerson = false,
  running = false,
  playerAlive = true,
  fppBodyEnabled = false,
} = {}) {
  if (role === 'remote' || role === 'preview') {
    return {
      head: true,
      hairHat: true,
      tppArms: true,
      tppTorso: true,
      tppLegs: true,
      fppSkinArms: false,
      shadowCast: role === 'preview' || playerAlive !== false,
    };
  }

  // Local owner
  if (!running) {
    return {
      head: false,
      hairHat: false,
      tppArms: false,
      tppTorso: false,
      tppLegs: false,
      fppSkinArms: false,
      shadowCast: false,
    };
  }

  if (thirdPerson) {
    return {
      head: true,
      hairHat: true,
      tppArms: true,
      tppTorso: true,
      tppLegs: true,
      fppSkinArms: false,
      shadowCast: playerAlive !== false,
    };
  }

  // First-person owner: never render head/hat/TPP arms; contact shadow stays active,
  // and legs/lower-torso only appear when explicitly opted in via feature flag (E2).
  const showSample = !!fppBodyEnabled && playerAlive !== false;
  return {
    head: false,
    hairHat: false,
    tppArms: false,
    tppTorso: showSample,
    tppLegs: showSample,
    fppSkinArms: true,
    shadowCast: playerAlive !== false,
  };
}

const UPPER_HIDE_RE = /^(head|neck|clavicle|shoulder|upperarm|lowerarm|hand|thumb|index|middle|ring|pinky|.*(Head|Neck|Shoulder|Arm|ForeArm|Hand|Helmet|Hat|Hair|Visor|Mask))/i;

/**
 * E2: Feature-flagged FPP lower-body presence sample.
 * Hides head/neck/arm bones and held TPP gun when active in FPP, and restores
 * every modified object cleanly when switching back to TPP or disabling the flag.
 */
export function createFppBodySampleController() {
  const hiddenBones = [];
  let hiddenGun = null;
  let active = false;

  function restore() {
    for (let i = 0; i < hiddenBones.length; i++) {
      const entry = hiddenBones[i];
      entry.obj.scale.copy(entry.scale);
    }
    hiddenBones.length = 0;
    if (hiddenGun) {
      hiddenGun.obj.visible = hiddenGun.visible;
      hiddenGun = null;
    }
    active = false;
  }

  function apply(playerBodyCtl, { enabled = false, running = false, thirdPerson = false, playerAlive = true } = {}) {
    const want = !!enabled && !!running && !thirdPerson && playerAlive !== false;
    if (!want || !playerBodyCtl?.actor?.model) {
      if (active) restore();
      return false;
    }
    if (!active) {
      const root = playerBodyCtl.actor.model;
      root.traverse((obj) => {
        if (obj.isBone && UPPER_HIDE_RE.test(obj.name || '')) {
          hiddenBones.push({ obj, scale: obj.scale.clone() });
          obj.scale.set(0.0001, 0.0001, 0.0001);
        }
      });
      if (playerBodyCtl.actor.gun) {
        hiddenGun = { obj: playerBodyCtl.actor.gun, visible: playerBodyCtl.actor.gun.visible };
        playerBodyCtl.actor.gun.visible = false;
      }
      active = true;
    }
    return true;
  }

  return {
    apply,
    restore,
    get isActive() { return active; },
  };
}
