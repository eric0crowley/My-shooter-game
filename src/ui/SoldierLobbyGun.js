// Own-rig operator lobby grip: the UAL hand is hidden when an operator uses
// its own puppet. Reuse the existing IK layer instead of leaving the gun on
// that hidden skeleton. Only the two tested real operators are eligible.
import * as THREE from 'three';
import { RifleRig } from '../characters/RifleRig.js';

function restore(stage, actor) {
  const state = stage.soldierLobbyRifle;
  if (!state) return;
  const gun = state.gun;
  if (gun === actor?.gun && state.original.parent) {
    state.original.parent.add(gun);
    gun.position.copy(state.original.position);
    gun.quaternion.copy(state.original.quaternion);
    gun.scale.copy(state.original.scale);
    if (state.original.length === undefined) delete gun.userData.length;
    else gun.userData.length = state.original.length;
    gun.visible = !stage.foldedArms;
  }
  stage.soldierLobbyRifle = null;
}

export function syncSoldierLobbyGun(stage) {
  const actor = stage.actor, item = actor?.operatorSkin?.item, puppet = actor?.puppet, gun = actor?.gun;
  const eligible = (item?.operatorId === 'soldier' || item?.operatorId === 'immortal') && item.rig === 'own' && !actor.operatorSkin.placeholder
    && puppet?.item?.id === item.id && !!puppet.model && !!gun;
  const old = stage.soldierLobbyRifle;
  if (!eligible) { restore(stage, actor); stage.soldierLobbyFailed = null; return; }
  if (old?.gun === gun && old.model === puppet.model) return;
  restore(stage, actor);
  if (stage.soldierLobbyFailed?.gun === gun && stage.soldierLobbyFailed?.model === puppet.model) return;
  const original = { parent: gun.parent, position: gun.position.clone(), quaternion: gun.quaternion.clone(), scale: gun.scale.clone(), length: gun.userData.length };
  try {
    gun.position.set(0, 0, 0); gun.quaternion.identity();
    gun.userData.length = gun.children[0]?.userData?.length || original.length || .6;
    const rig = new RifleRig(puppet.model, gun, { host: actor.group });
    stage.soldierLobbyRifle = rig; rig.original = original;
    stage.soldierLobbyFailed = null;
  } catch (error) {
    if (original.parent) original.parent.add(gun);
    gun.position.copy(original.position); gun.quaternion.copy(original.quaternion); gun.scale.copy(original.scale);
    if (original.length === undefined) delete gun.userData.length; else gun.userData.length = original.length;
    stage.soldierLobbyFailed = { gun, model: puppet.model };
    console.warn('Soldier lobby grip unavailable; keeping existing weapon attachment.', error);
  }
}

const _lobbyFacing = new THREE.Vector3();
const _lobbyQuat = new THREE.Quaternion();

export function updateSoldierLobbyGun(stage, dt) {
  const rig = stage.soldierLobbyRifle, actor = stage.actor;
  if (!rig || !actor?.puppet) return;
  actor.group.updateWorldMatrix(true, false);
  _lobbyFacing.set(0, 0, 1).applyQuaternion(actor.group.getWorldQuaternion(_lobbyQuat));
  const yaw = Math.atan2(-_lobbyFacing.x, -_lobbyFacing.z);
  rig.update(dt, { yaw, pitch: 0, mode: stage.mode || 'ready', weight: actor.puppet.locked || stage.foldedArms ? 0 : 1 });
}
