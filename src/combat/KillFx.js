import * as THREE from 'three';
import { KILL_FX } from '../progression/SkinFx.js';

// v1.2 kill effects for legendary / mythic skins: the body turns to gold,
// freezes, burns or dissolves while it falls, with a matching particle burst.
// Cosmetic only. Costs: one shared material per effect (skinning works with
// any MeshStandardMaterial) + one Points draw for every burst on screen.

const MAX_PARTICLES = 220;

function makeSoftKillTexture() {
  if (typeof document === 'undefined' || !document.createElement) return null;
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const ctx = c.getContext?.('2d', { willReadFrequently: true });
  if (!ctx || typeof ctx.createRadialGradient !== 'function') return null;
  const g = ctx.createRadialGradient(16, 16, 1, 16, 16, 15);
  if (!g?.addColorStop) return null;
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.34, 'rgba(255,255,255,0.92)');
  g.addColorStop(0.72, 'rgba(255,255,255,0.36)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 32, 32);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeMaterials() {
  return {
    gold: new THREE.MeshStandardMaterial({ color: 0xffc94a, metalness: 1, roughness: .22, emissive: 0x6b4400, emissiveIntensity: .65 }),
    ice: new THREE.MeshStandardMaterial({ color: 0xcdf1ff, metalness: .1, roughness: .08, emissive: 0x1f5f8a, emissiveIntensity: .85 }),
    burn: new THREE.MeshStandardMaterial({ color: 0x140c08, metalness: 0, roughness: .95, emissive: 0xff4a10, emissiveIntensity: 1.15 }),
    dissolve: new THREE.MeshStandardMaterial({ color: 0x9affef, metalness: .2, roughness: .4, emissive: 0x2affd0, emissiveIntensity: .95, transparent: true, opacity: 1, depthWrite: false }),
  };
}

export class KillFx {
  constructor(scene) {
    this.scene = scene;
    this.materials = makeMaterials();
    this.active = []; // { enemy, kind, t, dur }
    const geo = new THREE.BufferGeometry();
    this.pos = new Float32Array(MAX_PARTICLES * 3); this.col = new Float32Array(MAX_PARTICLES * 3);
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    this.particleTex = makeSoftKillTexture();
    this.points = new THREE.Points(geo, new THREE.PointsMaterial({
      size: .38, map: this.particleTex, vertexColors: true, transparent: true, opacity: .98, alphaTest: 0.02,
      blending: THREE.AdditiveBlending, depthWrite: false, sizeAttenuation: true,
    }));
    this.points.frustumCulled = false; this.points.visible = false; this.points.raycast = () => {};
    this.parts = Array.from({ length: MAX_PARTICLES }, () => ({ life: 0, x: 0, y: -99, z: 0, floorY: .02, vx: 0, vy: 0, vz: 0, g: 0, r: 1, gg: 1, b: 1 }));
    this.next = 0;
    scene?.add(this.points);
  }

  /** Start an effect on a freshly killed enemy. power > 1 = mythic level 7+. */
  play(enemy, kind, power = 1) {
    if (!enemy?.group || !KILL_FX[kind]) return false;
    const mat = this.materials[kind];
    if (enemy.group.visible) {
      const saved = enemy.fxSaved || [];
      enemy.group.traverse((o) => { if (isFxTarget(o) && !saved.some(([m]) => m === o)) { saved.push([o, o.material]); o.material = mat; } });
      enemy.fxSaved = saved;
    }
    const dur = Math.max(.6, enemy.deathRemaining || 1);
    this.active.push({ enemy, kind, t: 0, dur });
    const p = enemy.group.position;
    this.burst(kind, p.x, p.y + 1, p.z, Math.round(44 * power));
    return true;
  }

  burst(kind, x, y, z, n) {
    const c = new THREE.Color(KILL_FX[kind].color), c2 = new THREE.Color(kind === 'burn' ? 0xffd27a : kind === 'gold' ? 0xfff2c0 : 0xffffff);
    const floorY = y - .98;
    for (let i = 0; i < n; i++) {
      const q = this.parts[this.next]; this.next = (this.next + 1) % MAX_PARTICLES;
      const a = Math.random() * Math.PI * 2, s = kind === 'dissolve' ? .5 : 1.2 + Math.random() * 1.8;
      q.x = x + (Math.random() - .5) * .5; q.y = y + (Math.random() - .5) * 1.2; q.z = z + (Math.random() - .5) * .5;
      q.floorY = floorY;
      q.vx = Math.cos(a) * s; q.vz = Math.sin(a) * s;
      q.vy = kind === 'burn' || kind === 'dissolve' ? 1.1 + Math.random() * 1.6 : 1.3 + Math.random() * 2.4;
      q.g = kind === 'burn' || kind === 'dissolve' ? -.4 : 6;
      const mix = Math.random(); q.r = c.r + (c2.r - c.r) * mix; q.gg = c.g + (c2.g - c.g) * mix; q.b = c.b + (c2.b - c.b) * mix;
      q.life = .85 + Math.random() * .7;
    }
    this.points.visible = true;
  }

  update(dt, time = 0) {
    // body materials: burn flickers, dissolve fades out
    this.materials.burn.emissiveIntensity = .7 + .4 * Math.sin(time * 18);
    let dissolving = false;
    for (let i = this.active.length - 1; i >= 0; i--) {
      const a = this.active[i]; a.t += dt;
      if (a.kind === 'dissolve') { dissolving = true; this.materials.dissolve.opacity = Math.max(0, 1 - a.t / a.dur); }
      if (a.kind === 'burn' && Math.random() < dt * 30) { const p = a.enemy.group.position; this.burst('burn', p.x, p.y + .4, p.z, 1); }
      if (a.t >= a.dur + .1 || !a.enemy.group.visible) this.active.splice(i, 1);
    }
    if (!dissolving) this.materials.dissolve.opacity = 1;
    let any = false;
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const q = this.parts[i];
      if (q.life > 0) {
        q.life -= dt; q.vy -= q.g * dt;
        q.x += q.vx * dt; q.y = Math.max(q.floorY ?? .02, q.y + q.vy * dt); q.z += q.vz * dt;
        q.vx *= 1 - 2 * dt; q.vz *= 1 - 2 * dt;
        const k = Math.max(0, Math.min(1, q.life * 1.6));
        this.pos[i * 3] = q.x; this.pos[i * 3 + 1] = q.life > 0 ? q.y : -99; this.pos[i * 3 + 2] = q.z;
        this.col[i * 3] = q.r * k; this.col[i * 3 + 1] = q.gg * k; this.col[i * 3 + 2] = q.b * k;
        any = true;
      } else if (this.pos[i * 3 + 1] !== -99) { this.pos[i * 3 + 1] = -99; }
    }
    this.points.visible = any;
    if (any) { this.points.geometry.attributes.position.needsUpdate = true; this.points.geometry.attributes.color.needsUpdate = true; }
  }

  clear() {
    for (const a of this.active) restoreKillFx(a.enemy);
    this.active = [];
    for (const q of this.parts) q.life = 0;
    this.pos.fill(0); for (let i = 0; i < MAX_PARTICLES; i++) this.pos[i * 3 + 1] = -99;
    this.points.visible = false;
  }

  dispose() {
    this.clear();
    this.points.parent?.remove(this.points);
    this.points.geometry?.dispose?.();
    this.points.material?.dispose?.();
    this.particleTex?.dispose?.();
    this.particleTex = null;
    for (const m of Object.values(this.materials)) m?.dispose?.();
  }
}

/** Visible, drawn meshes only (hitboxes use colorWrite:false / invisible materials). */
export function isFxTarget(o) {
  if (!o.isMesh || !o.visible) return false;
  const m = Array.isArray(o.material) ? o.material[0] : o.material;
  return !!m && m.visible !== false && m.colorWrite !== false && !(m.opacity === 0 && m.transparent);
}

/** Put the enemy's own materials back (called on respawn). */
export function restoreKillFx(enemy) {
  if (!enemy?.fxSaved) return;
  for (const [mesh, mat] of enemy.fxSaved) mesh.material = mat;
  enemy.fxSaved = null;
}
