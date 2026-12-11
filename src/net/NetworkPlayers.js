import * as THREE from 'three';
import { updateCharacterLod } from '../characters/CharacterOptimizer.js';

// v1.9.5 scratch vectors: the update runs per remote player per frame (60-120 Hz), so the old
// new Vector3 / .clone() pairs were a few hundred throwaway objects a second in a LAN match.
const _netTarget = new THREE.Vector3();
const _netVel = new THREE.Vector3();
const _shotTarget = { x: 0, y: 0, z: 0 };

function createMaterial(color) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.74, metalness: 0.08 });
}

export class NetworkPlayers {
  /** bodyFactory(): a rigged PlayerBody (same model as the TPP body) or null while loading. */
  constructor(scene, { bodyFactory = null, lodBias = () => 1, maxY = 24, onShot = null, onDeath = null } = {}) {
    this.scene = scene;
    this.actors = new Map();
    this.bodyFactory = bodyFactory;
    this.lodBias = lodBias;
    this.maxY = Number.isFinite(maxY) && maxY > 0 ? maxY : 24;
    this.onShot = typeof onShot === 'function' ? onShot : null;
    this.onDeath = typeof onDeath === 'function' ? onDeath : null;
    this.cameraPosition = null;
    this._seen = new Set();
  }

  // v0.9: remote players use the full animated soldier instead of capsules.
  tryUpgrade(actor) {
    if (actor.body || !this.bodyFactory || actor.upgradeFailed) return;
    let body = null;
    try { body = this.bodyFactory(); } catch (error) { actor.upgradeFailed = true; console.warn('LAN body unavailable.', error); }
    if (!body) return;
    actor.body = body;
    body.group.userData.networkPlayerId = actor.id;
    body.group.visible = actor.group.visible;
    for (const c of [...actor.group.children]) { actor.group.remove(c); c.geometry?.dispose(); c.material?.dispose(); }
    actor.group.add(body.group);
    body.group.visible = true;
  }

  createActor(id) {
    const group = new THREE.Group();
    group.userData.networkPlayerId = id;
    const color = id === 'host' ? 0x3ca9a3 : 0x528ad1;
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.36, 0.82, 4, 8), createMaterial(color));
    body.position.y = 0.82;
    body.castShadow = true;
    const vest = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.5, 0.22), createMaterial(0x263841));
    vest.position.set(0, 0.9, 0.06);
    vest.castShadow = true;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.23, 12, 10), createMaterial(0xd5ad91));
    head.position.y = 1.55;
    head.castShadow = true;
    const rifle = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.09, 0.62), createMaterial(0x303a40));
    rifle.position.set(0.31, 1.12, 0.38);
    rifle.castShadow = true;
    group.add(body, vest, head, rifle);
    group.visible = false;
    this.scene.add(group);
    return { id, group, initialized: false, name: id === 'host' ? 'میزبان' : 'بازیکن' };
  }

  disposeActor(actor) {
    this.scene.remove(actor.group);
    // Rigged bodies share geometry/materials with the bots: never dispose them.
    if (actor.body) { actor.body.actor.mixer.stopAllAction(); return; }
    actor.group.traverse((object) => {
      object.geometry?.dispose();
      object.material?.dispose();
    });
  }

  update(playerStates, localId, dt) {
    const seen = this._seen;
    seen.clear();
    for (const state of playerStates || []) {
      if (!state || typeof state.id !== 'string' || state.id === localId) continue;
      const x = Number(state.x);
      const y = Number(state.y);
      const z = Number(state.z);
      const yaw = Number(state.yaw);
      if (![x, y, z, yaw].every(Number.isFinite)) continue;

      const actorId = state.id;
      seen.add(actorId);
      let actor = this.actors.get(actorId);
      if (!actor) {
        actor = this.createActor(actorId);
        this.actors.set(actorId, actor);
      }
      actor.name = typeof state.name === 'string' ? state.name.slice(0, 20) : actor.name;
      const group = actor.group;
      const rawFeetY = Number.isFinite(Number(state.feetY))
        ? Number(state.feetY)
        : y - (state.crouch === true ? 1.12 : 1.7);
      const target = _netTarget.set(x, Math.max(0, Math.min(this.maxY, rawFeetY)), z);
      const isAlive = state.alive !== false;
      const wasAlive = actor.alive === true;
      const snapped = !actor.initialized || (actor.alive === false && isAlive);
      actor.alive = isAlive;
      if (wasAlive && !isAlive) this.onDeath?.(actor, state);
      if (snapped) {
        group.position.copy(target);
        actor.initialized = true;
        actor.prev?.copy(target);
        actor.vel?.set(0, 0, 0);
      } else {
        group.position.lerp(target, Math.min(1, Math.max(0, dt) * 14));
      }
      group.visible = isAlive;
      const pitch = Number.isFinite(Number(state.pitch)) ? Number(state.pitch) : 0;
      const shots = Number(state.shots) || 0;
      if (isAlive && actor.shots !== undefined && shots > actor.shots) {
        actor.body?.shot();
        if (this.onShot) {
          const cp = Math.cos(pitch);
          const p = group.position;
          _shotTarget.x = p.x - Math.sin(yaw) * cp * 22;
          _shotTarget.y = p.y + 1.35 + Math.sin(pitch) * 22;
          _shotTarget.z = p.z - Math.cos(yaw) * cp * 22;
          this.onShot(actor, state, _shotTarget);
        }
      }
      actor.shots = shots;
      this.tryUpgrade(actor);
      if (actor.body) {
        if (state.operatorSkin && state.operatorSkin !== actor.operatorSkinId) {
          actor.operatorSkinId = state.operatorSkin;
          try {
            actor.body.actor?.setOperatorSkin?.(state.operatorSkin, { team: 'enemy', quality: 'medium', gear: true });
          } catch { /* catalog unavailable in minimal test harness */ }
        }
        // Velocity from the smoothed position; the body handles strafe lean,
        // walk/run/sprint/crouch clips and spine pitch itself.
        if (!actor.prev) actor.prev = group.position.clone();
        _netVel.subVectors(group.position, actor.prev).divideScalar(Math.max(1e-3, dt));
        actor.prev.copy(group.position);
        if (!actor.vel) actor.vel = new THREE.Vector3();
        if (snapped) actor.vel.set(0, 0, 0);
        else actor.vel.lerp(_netVel, Math.min(1, dt * 10));
        group.rotation.set(0, 0, 0);
        const reloadTotal = Number(state.reloadTotal);
        actor.body.update(dt, {
          position: { x: 0, z: 0 }, feetY: 0, yaw, pitch, velocity: actor.vel,
          sprint: state.sprint === true || Math.hypot(actor.vel.x, actor.vel.z) > 4.6, crouch: state.crouch === true, onGround: state.onGround !== false,
          aiming: state.aiming === true, reloading: state.reloading === true, sliding: state.sliding === true,
          reloadTime: Number.isFinite(reloadTotal) && reloadTotal > 0.05 ? reloadTotal : 1.4,
        });
        actor.body.group.position.set(0, 0, 0);
        if (this.cameraPosition) updateCharacterLod(actor.body.group, this.cameraPosition, this.lodBias());
      } else {
        group.rotation.y = yaw;
      }
    }

    for (const [id, actor] of this.actors) {
      if (!seen.has(id)) {
        this.disposeActor(actor);
        this.actors.delete(id);
      }
    }
  }

  clear() {
    for (const actor of this.actors.values()) {
      this.disposeActor(actor);
    }
    this.actors.clear();
  }
}
