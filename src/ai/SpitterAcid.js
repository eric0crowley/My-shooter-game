import * as THREE from 'three';
import { spawnFloorAt } from '../core/collision.js';

// Pooled Spitter acid projectile + floor puddle AoE controller.
// Pre-allocates fixed geometry/material/mesh slots to avoid GC churn on mobile.
export class SpitterAcidPool {
  constructor(scene, { maxProjectiles = 6, maxPuddles = 6 } = {}) {
    this.scene = scene;
    this.maxProjectiles = maxProjectiles;
    this.maxPuddles = maxPuddles;
    this._projGeo = null;
    this._projMat = null;
    this._puddleGeo = null;
    this._puddleMat = null;
    this._ringGeo = null;
    this._ringMat = null;
    this.projectiles = [];
    this.puddles = [];
    this._initialized = false;
  }

  _ensurePool() {
    if (this._initialized) return;
    this._initialized = true;
    this._projGeo = new THREE.SphereGeometry(0.16, 8, 6);
    this._projMat = new THREE.MeshBasicMaterial({ color: 0x7eff3a, transparent: true, opacity: 0.92 });
    this._puddleGeo = new THREE.CircleGeometry(1, 18);
    this._puddleGeo.rotateX(-Math.PI / 2);
    this._puddleMat = new THREE.MeshBasicMaterial({
      color: 0x4de626,
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
    });
    this._ringGeo = new THREE.RingGeometry(0.86, 1, 22);
    this._ringGeo.rotateX(-Math.PI / 2);
    this._ringMat = new THREE.MeshBasicMaterial({
      color: 0xa6ff54,
      transparent: true,
      opacity: 0.75,
      depthWrite: false,
    });

    for (let i = 0; i < this.maxProjectiles; i++) {
      const mesh = new THREE.Mesh(this._projGeo, this._projMat);
      mesh.visible = false;
      mesh.frustumCulled = false;
      this.scene?.add?.(mesh);
      this.projectiles.push({
        active: false,
        mesh,
        start: new THREE.Vector3(),
        end: new THREE.Vector3(),
        elapsed: 0,
        duration: 0.6,
        arcHeight: 1.4,
        splashDamage: 10,
        splashRadius: 1.65,
        puddleRadius: 2.0,
        puddleDuration: 3.2,
        dotPerSec: 6,
      });
    }

    for (let i = 0; i < this.maxPuddles; i++) {
      const group = new THREE.Group();
      const fill = new THREE.Mesh(this._puddleGeo, this._puddleMat);
      const ring = new THREE.Mesh(this._ringGeo, this._ringMat);
      ring.position.y = 0.005;
      group.add(fill, ring);
      group.visible = false;
      group.frustumCulled = false;
      this.scene?.add?.(group);
      this.puddles.push({
        active: false,
        mesh: group,
        x: 0,
        y: 0,
        z: 0,
        radius: 2.0,
        life: 0,
        maxLife: 3.2,
        dotPerSec: 6,
        tickAccum: 0,
      });
    }
  }

  fire(fromPos, targetPos, {
    damage = 10,
    splashRadius = 1.65,
    puddleRadius = 2.0,
    puddleDuration = 3.2,
    dotPerSec = 6,
  } = {}) {
    if (!fromPos || !targetPos) return null;
    this._ensurePool();
    let slot = this.projectiles.find((p) => !p.active);
    if (!slot) slot = this.projectiles[0];
    slot.active = true;
    slot.start.set(fromPos.x, (fromPos.y || 0) + 1.38, fromPos.z);
    slot.end.set(targetPos.x, Math.max(0, (targetPos.y || 0) - 0.1), targetPos.z);
    const dist = Math.hypot(slot.end.x - slot.start.x, slot.end.z - slot.start.z);
    slot.duration = Math.min(1.05, Math.max(0.32, dist / 13.5));
    slot.arcHeight = Math.min(2.6, Math.max(0.65, dist * 0.16));
    slot.elapsed = 0;
    slot.splashDamage = Math.min(16, Math.max(4, Number(damage) || 10));
    slot.splashRadius = splashRadius;
    slot.puddleRadius = puddleRadius;
    slot.puddleDuration = puddleDuration;
    slot.dotPerSec = dotPerSec;
    slot.mesh.position.copy(slot.start);
    slot.mesh.visible = true;
    return slot;
  }

  spawnPuddle(x, y, z, { radius = 2.0, duration = 3.2, dotPerSec = 6 } = {}) {
    this._ensurePool();
    let slot = this.puddles.find((p) => !p.active);
    if (!slot) {
      slot = this.puddles.reduce((oldest, p) => (!oldest || p.life < oldest.life ? p : oldest), null);
    }
    slot.active = true;
    slot.x = x;
    slot.y = y + 0.03;
    slot.z = z;
    slot.radius = radius;
    slot.life = duration;
    slot.maxLife = duration;
    slot.dotPerSec = dotPerSec;
    slot.tickAccum = 0.25;
    slot.mesh.position.set(slot.x, slot.y, slot.z);
    slot.mesh.scale.setScalar(radius);
    slot.mesh.visible = true;
    return slot;
  }

  _hitSolidBox(x, y, z, colliders) {
    if (!Array.isArray(colliders)) return false;
    for (let i = 0; i < colliders.length; i++) {
      const b = colliders[i];
      if (!b || b.floor || b.ramp || b.climb) continue;
      if (x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ && y >= b.minY && y <= b.maxY) {
        return true;
      }
    }
    return false;
  }

  _detonate(proj, targetPlayer, colliders, manager) {
    const impactX = proj.mesh.position.x;
    const impactZ = proj.mesh.position.z;
    const floorY = Array.isArray(colliders) ? spawnFloorAt(impactX, impactZ, colliders) : proj.end.y;
    proj.active = false;
    proj.mesh.visible = false;
    this.spawnPuddle(impactX, floorY, impactZ, {
      radius: proj.puddleRadius,
      duration: proj.puddleDuration,
      dotPerSec: proj.dotPerSec,
    });

    if (targetPlayer && targetPlayer.alive !== false && targetPlayer.camera?.position) {
      const tp = targetPlayer.camera.position;
      const feetY = tp.y - (targetPlayer.eyeNow?.() ?? 1.7);
      const dist = Math.hypot(tp.x - impactX, tp.z - impactZ);
      if (dist <= proj.splashRadius && Math.abs(feetY - floorY) < 1.55) {
        targetPlayer.damage?.(proj.splashDamage, proj.start);
        manager?.zombieDirector?.recordDamage?.(proj.splashDamage, targetPlayer.health, targetPlayer.maxHealth);
      }
    }
  }

  update(dt, targetPlayer, colliders, manager) {
    if (!this._initialized || !(dt > 0)) return;
    const player = Array.isArray(targetPlayer)
      ? targetPlayer.find((p) => p?.alive !== false && p?.camera?.position)
      : targetPlayer;

    for (let i = 0; i < this.projectiles.length; i++) {
      const p = this.projectiles[i];
      if (!p.active) continue;
      p.elapsed += dt;
      const t = Math.min(1, p.elapsed / p.duration);
      const x = p.start.x + (p.end.x - p.start.x) * t;
      const z = p.start.z + (p.end.z - p.start.z) * t;
      const baseY = p.start.y + (p.end.y - p.start.y) * t;
      const y = baseY + 4 * p.arcHeight * t * (1 - t);
      p.mesh.position.set(x, y, z);

      const floorAtPos = Array.isArray(colliders) ? spawnFloorAt(x, z, colliders) : 0;
      const hitWall = t > 0.08 && this._hitSolidBox(x, y, z, colliders);
      let hitPlayer = false;
      if (player?.alive !== false && player?.camera?.position) {
        const tp = player.camera.position;
        if (Math.hypot(tp.x - x, tp.z - z) < 0.65 && Math.abs((tp.y - 0.5) - y) < 1.05) hitPlayer = true;
      }
      if (t >= 1 || y <= floorAtPos + 0.05 || hitWall || hitPlayer) {
        this._detonate(p, player, colliders, manager);
      }
    }

    for (let i = 0; i < this.puddles.length; i++) {
      const pd = this.puddles[i];
      if (!pd.active) continue;
      pd.life -= dt;
      if (pd.life <= 0) {
        pd.active = false;
        pd.mesh.visible = false;
        continue;
      }
      const fade = Math.min(1, pd.life / 0.6);
      pd.mesh.scale.setScalar(pd.radius * (0.94 + 0.06 * fade));
      if (player?.alive !== false && player?.camera?.position) {
        const tp = player.camera.position;
        const feetY = tp.y - (player.eyeNow?.() ?? 1.7);
        const dist = Math.hypot(tp.x - pd.x, tp.z - pd.z);
        if (dist <= pd.radius && Math.abs(feetY - pd.y) < 1.35) {
          pd.tickAccum += dt;
          if (pd.tickAccum >= 0.5) {
            pd.tickAccum -= 0.5;
            const dot = Math.max(1, Math.round(pd.dotPerSec * 0.5));
            player.damage?.(dot, { x: pd.x, y: pd.y, z: pd.z });
            manager?.zombieDirector?.recordDamage?.(dot, player.health, player.maxHealth);
          }
        }
      }
    }
  }

  get activeProjectileCount() {
    let n = 0;
    for (const p of this.projectiles) if (p.active) n++;
    return n;
  }

  get activePuddleCount() {
    let n = 0;
    for (const p of this.puddles) if (p.active) n++;
    return n;
  }

  clear() {
    for (const p of this.projectiles) {
      p.active = false;
      p.mesh.visible = false;
    }
    for (const pd of this.puddles) {
      pd.active = false;
      pd.mesh.visible = false;
    }
  }

  dispose() {
    this.clear();
    for (const p of this.projectiles) this.scene?.remove?.(p.mesh);
    for (const pd of this.puddles) this.scene?.remove?.(pd.mesh);
    this.projectiles = [];
    this.puddles = [];
    this._projGeo?.dispose?.();
    this._projMat?.dispose?.();
    this._puddleGeo?.dispose?.();
    this._puddleMat?.dispose?.();
    this._ringGeo?.dispose?.();
    this._ringMat?.dispose?.();
    this._initialized = false;
  }
}
