import * as THREE from 'three';
import { mergeColoured } from '../render/StaticBatcher.js';
import { segmentIntersectsBox3D } from '../core/collision.js';

// Grenades, explosive barrels and the shared explosion model.
// Design reference only: the sample APK's script names (GrenadeObject,
// GrenadCounter, ExplosiveObject, MineExplosion) showed which systems the
// game had; the IL2CPP stubs contained no method bodies, so every line here
// is original code written for this Three.js project.

export const GRENADE = Object.freeze({
  fuse: 2.1,
  radius: 6.5,
  maxDamage: 140,
  throwSpeed: 15.5,
  upBoost: 3.2,
  gravity: 18,
  restitution: 0.38,
  groundFriction: 0.62,
  size: 0.09,
  cooldown: 0.75,
  startCount: 2,
  maxCount: 4,
});

export const BARREL = Object.freeze({
  health: 30,
  radius: 5.5,
  maxDamage: 120,
  chainDelay: 0.14,
  respawn: 30,
  bodyRadius: 0.42,
  height: 1.18,
});

// Full damage inside 25 % of the radius, then a smooth falloff to zero.
export function explosionDamage(distance, radius, maxDamage) {
  if (!(radius > 0) || !(distance >= 0) || distance >= radius) return 0;
  const inner = radius * 0.25;
  if (distance <= inner) return maxDamage;
  const t = (distance - inner) / (radius - inner);
  return maxDamage * (1 - t) * (1 - t * 0.35);
}

// Cover blocks the blast: a segment from slightly above the blast centre to the
// target's chest must not cross any collider box.
export function blastReaches(center, target, colliders = []) {
  const from = { x: center.x, y: Math.max(0.35, center.y + 0.25), z: center.z };
  const to = { x: target.x, y: Math.max(0.9, target.y), z: target.z };
  for (const box of colliders) {
    if (box?.ignoreBlast) continue;
    if (segmentIntersectsBox3D(from, to, box)) return false;
  }
  return true;
}

// Pure: returns the damage each candidate should receive. Candidates provide
// { position: {x,y,z}, alive } and the caller applies the damage.
export function collectExplosionHits(center, radius, maxDamage, candidates, colliders = []) {
  const hits = [];
  for (const candidate of candidates) {
    if (!candidate || candidate.alive === false || !candidate.position) continue;
    const p = candidate.position;
    const distance = Math.hypot(p.x - center.x, ((p.y ?? center.y) - center.y) * 0.5, p.z - center.z);
    const amount = explosionDamage(distance, radius, maxDamage);
    if (amount <= 0 || !blastReaches(center, p, colliders)) continue;
    hits.push({ candidate, amount, distance });
  }
  return hits;
}

// Advance the existing discrete collision solver in short, bounded substeps.
// This prevents common high-speed tunnelling through thin cover at the game's
// maximum 50 ms simulation step. It is not a general continuous collision
// solver: grazing corners and travel above the substep cap need separate work.
export function stepGrenade(state, dt, colliders = [], bounds = Infinity, config = GRENADE) {
  if (!Number.isFinite(dt) || dt <= 0) return { bounced: false };
  const maxAxisSpeed = Math.max(Math.abs(state.vel.x), Math.abs(state.vel.y) + Math.abs(config.gravity * dt), Math.abs(state.vel.z));
  const distance = config.size > 0 ? config.size * 1.5 : .1;
  const count = Math.min(64, Math.max(1, Math.ceil(maxAxisSpeed * dt / distance)));
  const subDt = dt / count;
  let bounced = false;
  for (let i = 0; i < count; i++) {
    const hit = stepGrenadeOnce(state, subDt, colliders, bounds, config);
    bounced ||= hit.bounced;
    if (state.resting) break;
  }
  return { bounced };
}

// One ballistic step with floor and axis-aligned cover bounces.
function stepGrenadeOnce(state, dt, colliders, bounds, config) {
  const r = config.size;
  state.vel.y -= config.gravity * dt;
  let bounced = false;
  const next = {
    x: state.pos.x + state.vel.x * dt,
    y: state.pos.y + state.vel.y * dt,
    z: state.pos.z + state.vel.z * dt,
  };
  if (next.y <= r) {
    next.y = r;
    if (state.vel.y < -1.2) bounced = true;
    state.vel.y = Math.abs(state.vel.y) > 1.2 ? -state.vel.y * config.restitution : 0;
    state.vel.x *= config.groundFriction;
    state.vel.z *= config.groundFriction;
    if (Math.abs(state.vel.y) < 0.01 && Math.hypot(state.vel.x, state.vel.z) < 0.15) {
      state.vel.x = 0; state.vel.z = 0; state.resting = true;
    }
  }
  for (const box of colliders) {
    const top = box.maxY ?? Infinity, bottom = box.minY || 0;
    if (next.y - r > top) continue;
    // v1.7: passing under an elevated deck, sign or roof (boxes with minY) is free.
    if (next.y + r < bottom) continue;
    if (next.x < box.minX - r || next.x > box.maxX + r || next.z < box.minZ - r || next.z > box.maxZ + r) continue;
    // Landing on top of a cover object / container roof.
    if (Number.isFinite(top) && state.pos.y - r >= top - 0.02) {
      next.y = top + r;
      const hard = Math.abs(state.vel.y) > 1.2;
      state.vel.y = hard ? Math.abs(state.vel.y) * config.restitution : 0;
      state.vel.x *= config.groundFriction; state.vel.z *= config.groundFriction;
      if (hard) bounced = true;
      // v1.7: settle on roofs too (was only on the ground at y = 0).
      if (!hard && Math.hypot(state.vel.x, state.vel.z) < 0.15) { state.vel.x = 0; state.vel.z = 0; state.resting = true; }
      continue;
    }
    // v1.7: hitting the underside of a deck / roof from below.
    if (bottom > 0 && state.pos.y + r <= bottom + 0.02) {
      next.y = bottom - r;
      state.vel.y = -Math.abs(state.vel.y) * config.restitution;
      bounced = true;
      continue;
    }
    // Side hit: reflect on the axis we entered through.
    const wasInsideX = state.pos.x >= box.minX - r && state.pos.x <= box.maxX + r;
    if (!wasInsideX) {
      next.x = state.vel.x > 0 ? box.minX - r : box.maxX + r;
      state.vel.x = -state.vel.x * config.restitution;
    } else {
      next.z = state.vel.z > 0 ? box.minZ - r : box.maxZ + r;
      state.vel.z = -state.vel.z * config.restitution;
    }
    bounced = true;
  }
  if (Number.isFinite(bounds)) {
    const limit = bounds - r;
    if (Math.abs(next.x) > limit) { next.x = Math.sign(next.x) * limit; state.vel.x = -state.vel.x * config.restitution; bounced = true; }
    if (Math.abs(next.z) > limit) { next.z = Math.sign(next.z) * limit; state.vel.z = -state.vel.z * config.restitution; bounced = true; }
  }
  state.pos.x = next.x; state.pos.y = next.y; state.pos.z = next.z;
  return { bounced };
}

// Initial grenade velocity from the camera: forward throw plus a small lob,
// inheriting a share of the player's own movement.
export function grenadeLaunch(origin, direction, playerVelocity = { x: 0, z: 0 }, config = GRENADE) {
  const len = Math.hypot(direction.x, direction.y, direction.z) || 1;
  const d = { x: direction.x / len, y: direction.y / len, z: direction.z / len };
  return {
    pos: { x: origin.x + d.x * 0.6, y: origin.y - 0.15 + d.y * 0.6, z: origin.z + d.z * 0.6 },
    vel: {
      x: d.x * config.throwSpeed + (playerVelocity.x || 0) * 0.5,
      y: d.y * config.throwSpeed + config.upBoost,
      z: d.z * config.throwSpeed + (playerVelocity.z || 0) * 0.5,
    },
    fuse: config.fuse,
    resting: false,
  };
}

export class GrenadeSystem {
  constructor(scene, colliders, bounds, onExplode) {
    this.scene = scene;
    this.colliders = colliders;
    this.bounds = bounds;
    this.onExplode = onExplode;
    this.onBounce = null;
    this.count = GRENADE.startCount;
    this.max = GRENADE.maxCount;
    this.cooldown = 0;
    this.live = [];
    this.geometry = new THREE.SphereGeometry(GRENADE.size, 10, 8);
    this.material = new THREE.MeshStandardMaterial({ color: 0x3a4632, roughness: 0.55, metalness: 0.35 });
    this.pinMaterial = new THREE.MeshBasicMaterial({ color: 0xffb347 });
    this.pool = [];
  }

  makeMesh() {
    const mesh = this.pool.pop() || (() => {
      const group = new THREE.Group();
      const body = new THREE.Mesh(this.geometry, this.material);
      body.scale.set(1, 1.22, 1);
      const light = new THREE.Mesh(new THREE.SphereGeometry(0.025, 6, 4), this.pinMaterial);
      light.position.y = GRENADE.size * 1.15;
      group.add(body, light);
      group.traverse(o => { o.raycast = () => {}; });
      return group;
    })();
    mesh.visible = true;
    this.scene.add(mesh);
    return mesh;
  }

  canThrow() { return this.count > 0 && this.cooldown <= 0; }

  throwFrom(camera, playerVelocity) {
    if (!this.canThrow()) return false;
    const origin = new THREE.Vector3();
    const direction = new THREE.Vector3();
    camera.getWorldPosition(origin);
    camera.getWorldDirection(direction);
    const state = grenadeLaunch(origin, direction, playerVelocity);
    state.mesh = this.makeMesh();
    state.mesh.position.set(state.pos.x, state.pos.y, state.pos.z);
    state.spin = (Math.random() - 0.5) * 18;
    this.live.push(state);
    this.count--;
    this.cooldown = GRENADE.cooldown;
    return true;
  }

  add(amount = 1) {
    const before = this.count;
    this.count = Math.min(this.max, this.count + amount);
    return this.count - before;
  }

  update(dt) {
    this.cooldown = Math.max(0, this.cooldown - dt);
    for (let i = this.live.length - 1; i >= 0; i--) {
      const g = this.live[i];
      g.fuse -= dt;
      if (!g.resting) {
        const { bounced } = stepGrenade(g, dt, this.colliders, this.bounds);
        if (bounced && this.onBounce) this.onBounce(g.pos);
        g.mesh.rotation.x += g.spin * dt;
        g.mesh.rotation.z += g.spin * 0.6 * dt;
      }
      g.mesh.position.set(g.pos.x, g.pos.y, g.pos.z);
      // The pin light blinks faster as the fuse runs out.
      const blink = g.fuse < 0.8 ? 18 : 7;
      g.mesh.children[1].visible = Math.sin(g.fuse * blink) > 0;
      if (g.fuse <= 0) {
        this.live.splice(i, 1);
        this.release(g.mesh);
        this.onExplode?.(new THREE.Vector3(g.pos.x, g.pos.y, g.pos.z), { radius: GRENADE.radius, maxDamage: GRENADE.maxDamage, source: 'grenade' });
      }
    }
  }

  release(mesh) { this.scene.remove(mesh); this.pool.push(mesh); }

  reset() {
    for (const g of this.live) this.release(g.mesh);
    this.live = [];
    this.count = GRENADE.startCount;
    this.cooldown = 0;
  }
}

// Shootable red barrels. Each barrel exposes userData.enemy so the existing
// hitscan path (findEnemyFromObject) can damage it without special cases.
export function buildBarrelMesh(body, rim, labelGeometry) {
  const m = (x, y, z, ry = 0) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, ry, 0)), new THREE.Vector3(1, 1, 1));
  const parts = [[body, 0x9b2a1d, m(0, BARREL.height / 2, 0)]];
  for (const y of [0.05, 0.42, 0.78, BARREL.height - 0.05]) parts.push([rim, 0x2b2522, m(0, y, 0)]);
  for (const angle of [0, Math.PI]) parts.push([labelGeometry, 0xf2c14e, m(Math.sin(angle) * (BARREL.bodyRadius + 0.012), 0.6, Math.cos(angle) * (BARREL.bodyRadius + 0.012), angle)]);
  return mergeColoured(parts, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, metalness: 0.35, emissive: 0x140503 }));
}

export class BarrelSystem {
  constructor(scene, defs, colliders, onExplode) {
    this.scene = scene;
    this.colliders = colliders;
    this.onExplode = onExplode;
    this.barrels = [];
    const body = new THREE.CylinderGeometry(BARREL.bodyRadius, BARREL.bodyRadius, BARREL.height, 16);
    const rim = new THREE.CylinderGeometry(BARREL.bodyRadius + 0.02, BARREL.bodyRadius + 0.02, 0.06, 16);
    const labelGeometry = new THREE.PlaneGeometry(0.34, 0.2);
    let barrelMesh = null;
    for (const def of defs) {
      const group = new THREE.Group();
      // v0.9: shell + 4 bands + 2 labels baked into one vertex-coloured
      // mesh (7 → 1 draw call per barrel).
      const shell = barrelMesh || (barrelMesh = buildBarrelMesh(body, rim, labelGeometry));
      const inst = new THREE.Mesh(shell.geometry, shell.material);
      inst.castShadow = true; inst.receiveShadow = true;
      group.add(inst);
      group.position.set(def.x, 0, def.z);
      // An inscribed square keeps player/enemy collision without letting the
      // box intercept bullets before they reach the round mesh.
      const half = BARREL.bodyRadius * 0.7;
      const collider = { minX: def.x - half, maxX: def.x + half, minZ: def.z - half, maxZ: def.z + half, minY: 0, maxY: BARREL.height, barrel: true, ignoreBlast: true };
      const barrel = {
        kind: 'barrel', group, collider, alive: true, health: BARREL.health,
        fuse: -1, respawnRemaining: 0,
        position: new THREE.Vector3(def.x, 0.6, def.z),
        takeDamage: (amount) => this.damage(barrel, amount),
      };
      group.userData.enemy = barrel;
      scene.add(group);
      colliders.push(collider);
      this.barrels.push(barrel);
    }
  }

  getMeshes() { return this.barrels.filter(b => b.alive && b.fuse < 0).map(b => b.group); }

  damage(barrel, amount, delay = 0) {
    if (!barrel.alive || barrel.fuse >= 0 || !(amount > 0)) return;
    barrel.health -= amount;
    if (barrel.health <= 0) barrel.fuse = delay;
  }

  // Explosions from other sources use this so barrels chain with a short delay.
  blastDamage(barrel, amount) { this.damage(barrel, amount, BARREL.chainDelay); }

  explode(barrel) {
    barrel.alive = false;
    barrel.fuse = -1;
    barrel.group.visible = false;
    barrel.respawnRemaining = BARREL.respawn;
    const index = this.colliders.indexOf(barrel.collider);
    if (index >= 0) this.colliders.splice(index, 1);
    this.onExplode?.(new THREE.Vector3(barrel.position.x, 0.7, barrel.position.z), { radius: BARREL.radius, maxDamage: BARREL.maxDamage, source: 'barrel', barrel });
  }

  update(dt, isBlocked = () => false) {
    for (const barrel of this.barrels) {
      if (barrel.alive && barrel.fuse >= 0) {
        barrel.fuse -= dt;
        // Small shake while the fuse burns.
        barrel.group.rotation.z = Math.sin(barrel.fuse * 90) * 0.03;
        if (barrel.fuse <= 0) this.explode(barrel);
      } else if (!barrel.alive) {
        barrel.respawnRemaining = Math.max(0, barrel.respawnRemaining - dt);
        if (barrel.respawnRemaining === 0 && !isBlocked(barrel.position)) this.restore(barrel);
      }
    }
  }

  restore(barrel) {
    barrel.alive = true;
    barrel.health = BARREL.health;
    barrel.fuse = -1;
    barrel.group.visible = true;
    barrel.group.rotation.set(0, 0, 0);
    if (!this.colliders.includes(barrel.collider)) this.colliders.push(barrel.collider);
  }

  reset() { for (const barrel of this.barrels) this.restore(barrel); }
}

// Pooled fireball, smoke and floor scorch; one permanent light so adding an
// explosion never changes the scene's light count (no shader recompiles).
export class ExplosionEffects {
  constructor(scene, capacity = 4) {
    this.scene = scene;
    this.items = [];
    this.light = new THREE.PointLight(0xff8a3d, 0, 16, 1.6);
    this.light.position.set(0, -100, 0);
    scene.add(this.light);
    this.lightTime = 0;
    const sphere = new THREE.SphereGeometry(1, 16, 12);
    const scorchGeometry = new THREE.CircleGeometry(1, 20);
    for (let i = 0; i < capacity; i++) {
      const fire = new THREE.Mesh(sphere, new THREE.MeshBasicMaterial({ color: 0xffa040, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
      const smoke = new THREE.Mesh(sphere, new THREE.MeshStandardMaterial({ color: 0x2c2a27, transparent: true, opacity: 0, depthWrite: false, roughness: 1 }));
      const scorch = new THREE.Mesh(scorchGeometry, new THREE.MeshBasicMaterial({ color: 0x0b0a09, transparent: true, opacity: 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
      scorch.rotation.x = -Math.PI / 2;
      for (const m of [fire, smoke, scorch]) { m.visible = false; m.raycast = () => {}; m.frustumCulled = false; scene.add(m); }
      this.items.push({ fire, smoke, scorch, t: Infinity, radius: 1 });
    }
    this.next = 0;
  }

  spawn(position, radius) {
    const item = this.items[this.next++ % this.items.length];
    item.t = 0;
    item.radius = radius;
    item.fire.position.copy(position);
    item.smoke.position.copy(position);
    item.scorch.position.set(position.x, 0.03, position.z);
    item.scorch.scale.setScalar(radius * 0.32);
    for (const m of [item.fire, item.smoke, item.scorch]) m.visible = true;
    this.light.position.set(position.x, position.y + 1.2, position.z);
    this.lightTime = 0.32;
  }

  update(dt) {
    this.lightTime = Math.max(0, this.lightTime - dt);
    this.light.intensity = this.lightTime > 0 ? 60 * (this.lightTime / 0.32) : 0;
    for (const item of this.items) {
      if (!Number.isFinite(item.t)) continue;
      item.t += dt;
      const t = item.t;
      const fireK = Math.min(1, t / 0.38);
      item.fire.scale.setScalar(0.3 + item.radius * 0.42 * Math.sqrt(fireK));
      item.fire.material.opacity = Math.max(0, 1 - fireK) * 0.95;
      item.fire.material.color.setRGB(1, 0.62 - 0.3 * fireK, 0.25 - 0.2 * fireK);
      const smokeK = Math.min(1, t / 2.2);
      item.smoke.scale.setScalar(0.5 + item.radius * 0.55 * smokeK);
      item.smoke.position.y += dt * 1.1;
      item.smoke.material.opacity = t < 0.12 ? t / 0.12 * 0.55 : 0.55 * (1 - smokeK);
      item.scorch.material.opacity = 0.55 * Math.max(0, 1 - Math.max(0, t - 6) / 4);
      if (t > 10) {
        item.t = Infinity;
        for (const m of [item.fire, item.smoke, item.scorch]) m.visible = false;
      }
    }
  }

  clear() {
    this.lightTime = 0; this.light.intensity = 0;
    for (const item of this.items) { item.t = Infinity; for (const m of [item.fire, item.smoke, item.scorch]) m.visible = false; }
  }
}
