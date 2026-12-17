import * as THREE from 'three';
import { impactFx } from '../combat/Materials.js';
import { createDecalAndSparkPool } from '../render/ImpactDecalPool.js';
import { segmentBoxEntry } from '../core/collision.js';

const _bloodStart = { x: 0, y: 0, z: 0 };
const _bloodEnd = { x: 0, y: 0, z: 0 };

/** Raycast behind a hit target onto nearby cover/walls for projected blood splatter. */
export function projectBloodToCollider(point, dir, colliders, maxDist = 3.6) {
  if (!point || !dir || !colliders?.length) return null;
  const len = Math.hypot(dir.x, dir.y, dir.z);
  if (!(len > 1e-5)) return null;
  const dx = dir.x / len;
  const dy = dir.y / len;
  const dz = dir.z / len;
  _bloodStart.x = point.x;
  _bloodStart.y = point.y;
  _bloodStart.z = point.z;
  _bloodEnd.x = point.x + dx * maxDist;
  _bloodEnd.y = point.y + dy * maxDist;
  _bloodEnd.z = point.z + dz * maxDist;

  let bestT = Infinity;
  let bestNormal = null;
  for (let i = 0; i < colliders.length; i++) {
    const b = colliders[i];
    if (!b) continue;
    // Skip ground/floor slabs strictly under the hit height; walls, crates, and pillars catch splatter.
    if (b.floor && (b.maxY ?? -Infinity) <= point.y - 0.15) continue;
    const hit = segmentBoxEntry(_bloodStart, _bloodEnd, b);
    if (!hit || hit.t <= 0.01 || hit.t >= bestT) continue;
    bestT = hit.t;
    bestNormal = hit.normal;
  }
  if (!bestNormal) return null;
  const dist = bestT * maxDist;
  return {
    distance: dist,
    normal: bestNormal,
    point: {
      x: _bloodStart.x + dx * dist + bestNormal.x * 0.014,
      y: _bloodStart.y + dy * dist + bestNormal.y * 0.014,
      z: _bloodStart.z + dz * dist + bestNormal.z * 0.014,
    },
  };
}

// A small fixed-size particle pool: no mesh or material allocated per shot.
// Cosmetic only: gameplay collision is determined in Weapon/collision.js.
export class ShotEffects {
  constructor(scene, capacity = 120) {
    this.capacity = capacity;
    this.next = 0;
    this.positions = new Float32Array(capacity * 3);
    this.colors = new Float32Array(capacity * 3);
    this.velocity = new Float32Array(capacity * 3);
    this.life = new Float32Array(capacity);
    this.base = new Float32Array(capacity * 3); // per-particle colour (sparks orange, blood red)
    for (let i=0;i<capacity;i++) this.positions[i*3+1] = -1000;
    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.positions,3).setUsage(THREE.DynamicDrawUsage));
    this.geometry.setAttribute('color', new THREE.BufferAttribute(this.colors,3).setUsage(THREE.DynamicDrawUsage));
    let particleTex = null;
    const sc = typeof document !== 'undefined' ? document.createElement('canvas') : null;
    if (sc?.getContext) {
      sc.width = sc.height = 32;
      const sg = sc.getContext('2d', { willReadFrequently: true });
      if (sg?.createRadialGradient) {
        const gr = sg.createRadialGradient(16, 16, 1, 16, 16, 16);
        gr.addColorStop(0, 'rgba(255,255,255,1)');
        gr.addColorStop(0.45, 'rgba(255,255,255,0.88)');
        gr.addColorStop(1, 'rgba(255,255,255,0)');
        sg.fillStyle = gr;
        sg.fillRect(0, 0, 32, 32);
        particleTex = new THREE.CanvasTexture(sc);
      }
    }
    this.material = new THREE.PointsMaterial({ size: .092, map: particleTex, vertexColors: true, transparent: true, alphaTest: 0.02, depthWrite: false, sizeAttenuation: true });
    this.points = new THREE.Points(this.geometry,this.material);
    this.points.frustumCulled = false;
    this.points.raycast = () => {};
    scene.add(this.points);

    // Bullet-hole decals (design cue: FadeOutDecals in the sample APK).
    // A ring buffer of instanced quads: the oldest hole is reused first.
    this.decalCapacity = 40;
    this.decalNext = 0;
    this.decalAge = new Float32Array(this.decalCapacity).fill(Infinity);
    // v1.4: a 2×2 atlas — 0 concrete crater, 1 metal (bare-metal ring), 2 wood (splinters), 3 soft dark spot
    const holeTexture = makeHoleAtlas();
    const holeGeo = new THREE.PlaneGeometry(.16, .16);
    this.holeOffset = new Float32Array(this.decalCapacity * 2);
    holeGeo.setAttribute('holeOffset', new THREE.InstancedBufferAttribute(this.holeOffset, 2).setUsage(THREE.DynamicDrawUsage));
    const holeMat = new THREE.MeshBasicMaterial({ color: holeTexture ? 0xffffff : 0x111111, map: holeTexture, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 });
    if (holeTexture) holeMat.onBeforeCompile = (sh) => {
      sh.vertexShader = 'attribute vec2 holeOffset;\n' + sh.vertexShader.replace('#include <uv_vertex>', '#include <uv_vertex>\n#ifdef USE_MAP\n  vMapUv = vMapUv * .5 + holeOffset;\n#endif');
    };
    this.decals = new THREE.InstancedMesh(holeGeo, holeMat, this.decalCapacity);
    this.decalTransform = new THREE.Object3D();
    this.decalNormal = new THREE.Vector3();
    for (let i = 0; i < this.decalCapacity; i++) this.hideDecal(i);
    scene.add(this.decals);

    // v1.1 blood splats on the floor (pooled, 1 draw). Disabled by the gore setting.
    this.bloodCapacity = 18; this.bloodNext = 0;
    let bloodTex = null;
    const bc = typeof document !== 'undefined' ? document.createElement('canvas') : null;
    if (bc?.getContext) {
      bc.width = bc.height = 128; const g = bc.getContext('2d', { willReadFrequently: true });
      if (g) {
        let seed = 7; const r = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
        g.fillStyle = 'rgba(92,6,8,.9)';
        g.beginPath(); g.arc(64, 64, 26, 0, Math.PI * 2); g.fill();
        for (let i = 0; i < 22; i++) {
          const a = r() * Math.PI * 2, d = 20 + r() * 38, rad = 2 + r() * 9 * (1 - d / 70);
          g.globalAlpha = .6 + r() * .35; g.beginPath(); g.arc(64 + Math.cos(a) * d, 64 + Math.sin(a) * d, Math.max(1.2, rad), 0, Math.PI * 2); g.fill();
        }
        g.globalAlpha = .45; g.fillStyle = 'rgba(40,2,3,1)'; g.beginPath(); g.arc(60, 66, 15, 0, Math.PI * 2); g.fill();
        bloodTex = new THREE.CanvasTexture(bc); bloodTex.colorSpace = THREE.SRGBColorSpace;
      }
    }
    this.blood = new THREE.InstancedMesh(new THREE.PlaneGeometry(.9, .9).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: bloodTex ? 0xffffff : 0x4a0405, map: bloodTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, fog: true }),
      this.bloodCapacity);
    this.blood.name = 'blood-splats';
    this.blood.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.blood.frustumCulled = false; this.blood.raycast = () => {};
    for (let i = 0; i < this.bloodCapacity; i++) this.hideInstance(this.blood, i);
    scene.add(this.blood);

    // v1.4 dust / splash puffs: soft round points with per-point alpha (1 draw)
    this.puffCapacity = 28; this.puffNext = 0;
    this.puffPos = new Float32Array(this.puffCapacity * 3); this.puffCol = new Float32Array(this.puffCapacity * 4);
    this.puffVel = new Float32Array(this.puffCapacity * 3); this.puffLife = new Float32Array(this.puffCapacity); this.puffMax = new Float32Array(this.puffCapacity).fill(1);
    for (let i = 0; i < this.puffCapacity; i++) this.puffPos[i * 3 + 1] = -1000;
    this.puffGeo = new THREE.BufferGeometry();
    this.puffGeo.setAttribute('position', new THREE.BufferAttribute(this.puffPos, 3).setUsage(THREE.DynamicDrawUsage));
    this.puffGeo.setAttribute('color', new THREE.BufferAttribute(this.puffCol, 4).setUsage(THREE.DynamicDrawUsage));
    let puffTex = null;
    const pc = typeof document !== 'undefined' ? document.createElement('canvas') : null;
    if (pc?.getContext) {
      pc.width = pc.height = 32; const g = pc.getContext('2d', { willReadFrequently: true });
      if (g) { const gr = g.createRadialGradient(16, 16, 0, 16, 16, 16); gr.addColorStop(0, 'rgba(255,255,255,.9)'); gr.addColorStop(.5, 'rgba(255,255,255,.35)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 32, 32); puffTex = new THREE.CanvasTexture(pc); }
    }
    this.puffs = new THREE.Points(this.puffGeo, new THREE.PointsMaterial({ size: .42, map: puffTex, vertexColors: true, transparent: true, depthWrite: false, sizeAttenuation: true }));
    this.puffs.name = 'impact-puffs'; this.puffs.frustumCulled = false; this.puffs.raycast = () => {};
    scene.add(this.puffs);
    this.scene = scene;
    this.elapsed = 0;
    this.impactPool = createDecalAndSparkPool(scene);
  }
  hideInstance(mesh, i) {
    this.decalTransform.position.set(0, -1000, 0); this.decalTransform.scale.setScalar(.0001); this.decalTransform.rotation.set(0, 0, 0);
    this.decalTransform.updateMatrix(); mesh.setMatrixAt(i, this.decalTransform.matrix);
  }
  /**
   * v1.1 body hit: point = hit position, dir = bullet direction, gore: 'full'|'reduced'|'off'.
   * 'off' shows a grey dust puff only; 'reduced' a few dark drops and no floor splat.
   */
  bloodHit(point, dir, { gore = 'full', headshot = false, kill = false, floorY = 0, colliders = null } = {}) {
    const n = gore === 'full' ? (headshot ? 10 : 7) : 3;
    const col = gore === 'off' ? [.55, .53, .5] : gore === 'reduced' ? [.22, .02, .02] : [.5, .03, .03];
    for (let p = 0; p < n; p++) {
      const i = this.next++ % this.capacity, k = i * 3;
      this.life[i] = .28 + Math.random() * .2;
      this.positions[k] = point.x; this.positions[k + 1] = point.y; this.positions[k + 2] = point.z;
      const sp = gore === 'off' ? .6 : 1.4 + Math.random() * 1.8;
      this.velocity[k] = dir.x * sp + (Math.random() - .5) * 1.6;
      this.velocity[k + 1] = dir.y * sp + Math.random() * 1.4;
      this.velocity[k + 2] = dir.z * sp + (Math.random() - .5) * 1.6;
      this.base[k] = col[0]; this.base[k + 1] = col[1]; this.base[k + 2] = col[2];
      this.colors[k] = col[0]; this.colors[k + 1] = col[1]; this.colors[k + 2] = col[2];
    }
    this.geometry.attributes.position.needsUpdate = true; this.geometry.attributes.color.needsUpdate = true;
    if (gore !== 'full') return -1;
    // Project directional blood splatter onto walls / cover behind the victim.
    const wallHit = colliders ? projectBloodToCollider(point, dir, colliders, kill || headshot ? 3.8 : 2.8) : null;
    if (wallHit) {
      const wallScale = (kill || headshot ? 1.15 : 0.82) * Math.max(0.55, 1.15 - wallHit.distance * 0.14);
      this.impactPool?.stampDecal?.(wallHit.point, wallHit.normal, this.elapsed, 0, wallScale);
    }
    if (!kill && Math.random() > .45) return -1;
    const i = this.bloodNext++ % this.bloodCapacity;
    const t = this.decalTransform;
    t.position.set(point.x + dir.x * .45, floorY + .012, point.z + dir.z * .45);
    t.rotation.set(0, Math.random() * Math.PI * 2, 0);
    t.scale.setScalar((kill ? 1.1 : .6) * (.8 + Math.random() * .4));
    t.updateMatrix(); this.blood.setMatrixAt(i, t.matrix); this.blood.instanceMatrix.needsUpdate = true;
    this.impactPool?.stampDecal?.(
      { x: point.x + dir.x * .45, y: floorY + .016, z: point.z + dir.z * .45 },
      { x: 0, y: 1, z: 0 },
      this.elapsed,
      0,
      kill ? 1.15 : .78,
    );
    if (kill || headshot) {
      this.impactPool?.stampDecal?.(
        { x: point.x + dir.x * .95, y: floorY + .018, z: point.z + dir.z * .95 },
        { x: 0, y: 1, z: 0 },
        this.elapsed,
        0,
        headshot ? .92 : .72,
      );
    }
    return i;
  }

  /** Armor-plate impact sparks (icy cyan + bright core), amplified on armor break. */
  armorHit(point, dir, { broken = false } = {}) {
    if (!point || !dir) return;
    const count = broken ? 16 : 8;
    const nx = -dir.x, ny = -dir.y, nz = -dir.z;
    for (let p = 0; p < count; p++) {
      const i = this.next++ % this.capacity, k = i * 3;
      this.life[i] = (broken ? .22 : .15) + Math.random() * .14;
      this.positions[k] = point.x; this.positions[k + 1] = point.y; this.positions[k + 2] = point.z;
      const sp = (broken ? 2.8 : 1.9) + Math.random() * 2.1;
      this.velocity[k] = nx * sp + (Math.random() - .5) * 2.6;
      this.velocity[k + 1] = ny * sp + Math.random() * 1.9;
      this.velocity[k + 2] = nz * sp + (Math.random() - .5) * 2.6;
      const whiteCore = p % 3 === 0;
      const c0 = whiteCore ? .95 : .42, c1 = whiteCore ? .98 : .86, c2 = 1.0;
      this.base[k] = this.colors[k] = c0;
      this.base[k + 1] = this.colors[k + 1] = c1;
      this.base[k + 2] = this.colors[k + 2] = c2;
    }
    this.geometry.attributes.position.needsUpdate = true;
    this.geometry.attributes.color.needsUpdate = true;
    this.impactPool?.spawnSparks?.(point, { x: nx, y: Math.max(0.2, ny), z: nz }, broken ? 10 : 5, 0.02);
    if (broken) {
      for (let p = 0; p < 2; p++) {
        const i = this.puffNext++ % this.puffCapacity, k = i * 3, c = i * 4;
        this.puffLife[i] = this.puffMax[i] = .34;
        this.puffPos[k] = point.x; this.puffPos[k + 1] = point.y + .05; this.puffPos[k + 2] = point.z;
        this.puffVel[k] = (Math.random() - .5) * .9; this.puffVel[k + 1] = .45 + Math.random() * .4; this.puffVel[k + 2] = (Math.random() - .5) * .9;
        this.puffCol[c] = .55; this.puffCol[c + 1] = .9; this.puffCol[c + 2] = 1.0; this.puffCol[c + 3] = .55;
      }
      this.puffGeo.attributes.position.needsUpdate = true;
      this.puffGeo.attributes.color.needsUpdate = true;
    }
  }

  /** Faint barrel gunsmoke wisp using the existing puff pool (zero extra draw calls). */
  muzzleSmoke(point, dir, { quiet = false } = {}) {
    if (!point || !dir) return;
    const i = this.puffNext++ % this.puffCapacity, k = i * 3, c = i * 4;
    const life = quiet ? .26 : .38;
    this.puffLife[i] = this.puffMax[i] = life;
    this.puffPos[k] = point.x + dir.x * .12;
    this.puffPos[k + 1] = point.y + dir.y * .12;
    this.puffPos[k + 2] = point.z + dir.z * .12;
    this.puffVel[k] = dir.x * 1.15 + (Math.random() - .5) * .25;
    this.puffVel[k + 1] = dir.y * 1.15 + .38;
    this.puffVel[k + 2] = dir.z * 1.15 + (Math.random() - .5) * .25;
    this.puffCol[c] = .82; this.puffCol[c + 1] = .84; this.puffCol[c + 2] = .86;
    this.puffCol[c + 3] = quiet ? .22 : .34;
    this.puffGeo.attributes.position.needsUpdate = true;
    this.puffGeo.attributes.color.needsUpdate = true;
  }
  hideDecal(i) {
    this.decalTransform.position.set(0, -1000, 0); this.decalTransform.scale.setScalar(.0001);
    this.decalTransform.updateMatrix(); this.decals.setMatrixAt(i, this.decalTransform.matrix);
  }
  addDecal(point, normal, cell = 0) {
    const i = this.decalNext++ % this.decalCapacity;
    if (this.holeOffset) {
      this.holeOffset[i * 2] = (cell % 2) * .5; this.holeOffset[i * 2 + 1] = cell < 2 ? .5 : 0; // texture v is bottom-up
      this.decals.geometry.attributes.holeOffset.needsUpdate = true;
    }
    this.decalNormal.set(normal.x, normal.y, normal.z).normalize();
    this.decalTransform.position.set(point.x + normal.x * .012, point.y + normal.y * .012, point.z + normal.z * .012);
    this.decalTransform.lookAt(this.decalTransform.position.x + this.decalNormal.x, this.decalTransform.position.y + this.decalNormal.y, this.decalTransform.position.z + this.decalNormal.z);
    this.decalTransform.rotateZ(Math.random() * Math.PI * 2);
    this.decalTransform.scale.setScalar(.75 + Math.random() * .5);
    this.decalTransform.updateMatrix();
    this.decals.setMatrixAt(i, this.decalTransform.matrix);
    this.decals.instanceMatrix.needsUpdate = true;
    this.decalAge[i] = 0;
    return i;
  }
  /** v1.4+: material-aware hit — normal-aligned sparks, debris, dust/splash puff and matching bullet hole. */
  impact(point, normal, material = 'concrete') {
    const fx = impactFx(material);
    if (fx.hole >= 0) this.addDecal(point, normal, fx.hole);
    if (fx.hole >= 0) {
      this.impactPool?.stampDecal?.(point, normal, this.elapsed, 1, .72);
    }
    const nx = normal?.x || 0, ny = normal?.y || 1, nz = normal?.z || 0;
    if (fx.sparks) this.impactPool?.spawnSparks?.(point, normal, Math.min(10, fx.sparks + 2), 0.02);
    const spawn = (count, col, speed, life, up = 0) => {
      for (let p = 0; p < count; p++) {
        const i = this.next++ % this.capacity, k = i * 3;
        this.life[i] = life * (.75 + Math.random() * .5);
        this.positions[k] = point.x + nx * .025; this.positions[k + 1] = point.y + ny * .025; this.positions[k + 2] = point.z + nz * .025;
        const s = speed * (.55 + Math.random() * .95);
        this.velocity[k] = nx * s + (Math.random() - .5) * speed * .85;
        this.velocity[k + 1] = ny * s + (Math.random() - .5) * speed * .85 + up;
        this.velocity[k + 2] = nz * s + (Math.random() - .5) * speed * .85;
        this.colors[k] = this.base[k] = col[0]; this.colors[k + 1] = this.base[k + 1] = col[1]; this.colors[k + 2] = this.base[k + 2] = col[2];
      }
    };
    if (fx.sparks) spawn(fx.sparks, [1, .76, .36], 3.5, .17);
    if (fx.debris) spawn(fx.debris, fx.debrisColor, fx.splash ? 1.2 : 1.9, .3, fx.splash ? 3.6 : .6);
    this.geometry.attributes.position.needsUpdate = true; this.geometry.attributes.color.needsUpdate = true;
    for (let p = 0; p < fx.puff; p++) {
      const i = this.puffNext++ % this.puffCapacity, k = i * 3, c = i * 4;
      const life = fx.splash ? .45 : .7 + Math.random() * .3;
      this.puffLife[i] = this.puffMax[i] = life;
      this.puffPos[k] = point.x + nx * .08; this.puffPos[k + 1] = point.y + ny * .08 + .02; this.puffPos[k + 2] = point.z + nz * .08;
      this.puffVel[k] = nx * .7 + (Math.random() - .5) * .4; this.puffVel[k + 1] = ny * .7 + .25 + (fx.splash ? 1.2 : 0); this.puffVel[k + 2] = nz * .7 + (Math.random() - .5) * .4;
      this.puffCol[c] = fx.puffColor[0]; this.puffCol[c + 1] = fx.puffColor[1]; this.puffCol[c + 2] = fx.puffColor[2]; this.puffCol[c + 3] = .55;
    }
    if (fx.puff) { this.puffGeo.attributes.position.needsUpdate = true; this.puffGeo.attributes.color.needsUpdate = true; }
    return fx;
  }
  update(dt) {
    let dirty=false;
    for(let i=0;i<this.capacity;i++) {
      if(this.life[i]<=0) continue;
      this.life[i]=Math.max(0,this.life[i]-dt);
      const k=i*3;
      if(this.life[i]===0) { this.positions[k+1]=-1000; }
      else {
        this.velocity[k+1]-=5*dt;
        for(let j=0;j<3;j++) this.positions[k+j]+=this.velocity[k+j]*dt;
        const fade=Math.min(1,this.life[i]/.16);
        this.colors[k]=fade*this.base[k];this.colors[k+1]=fade*this.base[k+1];this.colors[k+2]=fade*this.base[k+2];
      }
      dirty=true;
    }
    if(dirty){this.geometry.attributes.position.needsUpdate=true;this.geometry.attributes.color.needsUpdate=true;}
    let puffDirty = false;
    for (let i = 0; i < (this.puffCapacity || 0); i++) {
      if (this.puffLife[i] <= 0) continue;
      this.puffLife[i] = Math.max(0, this.puffLife[i] - dt); puffDirty = true;
      const k = i * 3, t = this.puffLife[i] / this.puffMax[i];
      if (t === 0) { this.puffPos[k + 1] = -1000; this.puffCol[i * 4 + 3] = 0; continue; }
      for (let j = 0; j < 3; j++) { this.puffPos[k + j] += this.puffVel[k + j] * dt; this.puffVel[k + j] *= 1 - 2.2 * dt; }
      this.puffCol[i * 4 + 3] = .55 * t;
    }
    if (puffDirty) { this.puffGeo.attributes.position.needsUpdate = true; this.puffGeo.attributes.color.needsUpdate = true; }
    this.elapsed += dt;
    this.impactPool?.update?.(dt, this.elapsed);
  }
  clear() {
    for (let i = 0; i < this.decalCapacity; i++) this.hideDecal(i);
    this.decalAge.fill(Infinity); this.decals.instanceMatrix.needsUpdate = true;
    for (let i = 0; i < this.bloodCapacity; i++) this.hideInstance(this.blood, i); this.blood.instanceMatrix.needsUpdate = true;
    if (this.puffLife) { this.puffLife.fill(0); for (let i = 0; i < this.puffCapacity; i++) this.puffPos[i * 3 + 1] = -1000; this.puffGeo.attributes.position.needsUpdate = true; }
    this.life.fill(0);for(let i=0;i<this.capacity;i++)this.positions[i*3+1]=-1000;this.geometry.attributes.position.needsUpdate=true;
    this.impactPool?.clear?.();
  }
  dispose() {
    this.impactPool?.dispose?.();
    this.geometry?.dispose?.();
    this.material?.map?.dispose?.();
    this.material?.dispose?.();
    this.decals?.geometry?.dispose?.();
    this.decals?.material?.map?.dispose?.();
    this.decals?.material?.dispose?.();
    this.blood?.geometry?.dispose?.();
    this.blood?.material?.map?.dispose?.();
    this.blood?.material?.dispose?.();
    this.puffGeo?.dispose?.();
    this.puffs?.material?.map?.dispose?.();
    this.puffs?.material?.dispose?.();
    this.scene?.remove?.(this.points, this.decals, this.blood, this.puffs);
  }
}

// v1.4 bullet-hole atlas (128 px, 2×2): procedural, no download.
function makeHoleAtlas() {
  const c = typeof document !== 'undefined' ? document.createElement('canvas') : null;
  const g = c?.getContext?.('2d', { willReadFrequently: true }); if (!g) return null;
  c.width = c.height = 128;
  let seed = 11; const r = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const cell = (ix, iy, draw) => { g.save(); g.translate(ix * 64 + 32, iy * 64 + 32); draw(); g.restore(); };
  const radial = (stops, rad = 30) => { const gr = g.createRadialGradient(0, 0, 1, 0, 0, rad); for (const [o, col] of stops) gr.addColorStop(o, col); g.fillStyle = gr; g.beginPath(); g.arc(0, 0, rad, 0, Math.PI * 2); g.fill(); };
  // 0 concrete: dark core, chipped grey crater with cracks
  cell(0, 0, () => {
    radial([[0, 'rgba(6,6,6,1)'], [.24, 'rgba(22,20,18,.95)'], [.42, 'rgba(70,66,60,.6)'], [.7, 'rgba(120,114,104,.25)'], [1, 'rgba(120,114,104,0)']]);
    g.strokeStyle = 'rgba(30,28,26,.55)'; g.lineWidth = 1.2;
    for (let i = 0; i < 6; i++) { const a = r() * Math.PI * 2; g.beginPath(); g.moveTo(Math.cos(a) * 7, Math.sin(a) * 7); g.lineTo(Math.cos(a + .2) * (16 + r() * 12), Math.sin(a + .2) * (16 + r() * 12)); g.stroke(); }
  });
  // 1 metal: small hole, bright bare-metal ring, scorched halo
  cell(1, 0, () => {
    radial([[0, 'rgba(40,30,20,0)'], [.5, 'rgba(25,20,16,.35)'], [1, 'rgba(25,20,16,0)']], 26);
    g.fillStyle = 'rgba(210,205,195,.95)'; g.beginPath(); g.arc(0, 0, 9, 0, Math.PI * 2); g.fill();
    g.fillStyle = 'rgba(4,4,4,1)'; g.beginPath(); g.arc(0, 0, 5.5, 0, Math.PI * 2); g.fill();
  });
  // 2 wood: dark hole with pale splinters
  cell(0, 1, () => {
    g.strokeStyle = 'rgba(214,180,128,.9)'; g.lineWidth = 2.2;
    for (let i = 0; i < 9; i++) { const a = r() * Math.PI * 2, l = 10 + r() * 16; g.beginPath(); g.moveTo(0, 0); g.lineTo(Math.cos(a) * l, Math.sin(a) * l * .45); g.stroke(); }
    radial([[0, 'rgba(8,6,4,1)'], [.4, 'rgba(30,20,10,.9)'], [1, 'rgba(30,20,10,0)']], 12);
  });
  // 3 soft dark spot (dirt, cloth)
  cell(1, 1, () => radial([[0, 'rgba(20,14,8,.75)'], [.5, 'rgba(40,30,18,.35)'], [1, 'rgba(40,30,18,0)']], 22));
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
