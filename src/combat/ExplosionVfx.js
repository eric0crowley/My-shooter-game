// The visible explosion: embers, smoke plume, sparks, dust ring, flash and light.
//
// Replaces the old "one orange sphere + one grey sphere". Three pooled THREE.Points objects hold every
// particle of every live blast (one draw call each), all positions come from the analytic model in
// Blast.js, and the sprite is a procedurally generated soft puff, so the effect needs no texture file
// and no extra memory on the phone.
//
// Counts are scaled by graphics tier: a low-end phone gets roughly half the particles, not a slower
// game. Nothing here allocates during a frame (attributes are written in place).
import * as THREE from 'three';
import { blastPlan, particleState, particleLook, blastLight, ringRadius, spriteAlpha } from './Blast.js';

const KINDS = ['fire', 'smoke', 'sparks'];

const VERTEX = `
  attribute float aSize;
  attribute float aAlpha;
  attribute vec3 aColor;
  varying float vAlpha;
  varying vec3 vColor;
  uniform float uSizeScale;
  void main() {
    vAlpha = aAlpha;
    vColor = aColor;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = clamp(aSize * uSizeScale / max(0.35, -mv.z), 1.0, 512.0);
    gl_Position = projectionMatrix * mv;
  }
`;

const FRAGMENT = `
  uniform sampler2D uMap;
  varying float vAlpha;
  varying vec3 vColor;
  void main() {
    float mask = texture2D(uMap, gl_PointCoord).a;
    float a = mask * vAlpha;
    if (a < 0.008) discard;
    gl_FragColor = vec4(vColor, a);
  }
`;

function spriteTexture() {
  const size = 64;
  const data = spriteAlpha(size, 11);
  const rgba = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    rgba[i * 4] = 255; rgba[i * 4 + 1] = 255; rgba[i * 4 + 2] = 255; rgba[i * 4 + 3] = data[i];
  }
  const tex = new THREE.DataTexture(rgba, size, size, THREE.RGBAFormat);
  tex.needsUpdate = true;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  return tex;
}

export class ExplosionEffects {
  /**
   * @param {THREE.Scene} scene
   * @param {{capacity?: number, tier?: string, viewport?: () => {height: number, fov: number}}} options
   */
  constructor(scene, { capacity = 3, tier = 'medium', viewport = null } = {}) {
    this.scene = scene;
    this.tier = tier;
    this.capacity = Math.max(1, capacity);
    this.viewport = viewport;
    this.time = 0;
    this.map = spriteTexture();

    // Worst-case particle count per blast (max radius, best tier) so the buffers never overflow.
    const probe = blastPlan({ radius: 60, tier: 'high', seed: 1 });
    this.maxPerKind = { fire: probe.fire.length, smoke: probe.smoke.length, sparks: probe.sparks.length };

    this.layers = {};
    for (const kind of KINDS) {
      this.layers[kind] = this.makeLayer(kind, this.maxPerKind[kind] * this.capacity);
    }

    this.light = new THREE.PointLight(0xffa257, 0, 22, 1.7);
    this.light.position.set(0, -100, 0);
    scene.add(this.light);

    const flashGeo = new THREE.SphereGeometry(1, 12, 10);
    this.flash = new THREE.Mesh(flashGeo, new THREE.MeshBasicMaterial({
      color: 0xfff3d0, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
    }));
    this.flash.visible = false;
    this.flash.frustumCulled = false;
    this.flash.raycast = () => {};
    scene.add(this.flash);

    const ringGeo = new THREE.RingGeometry(0.72, 1, 40);
    this.ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({
      color: 0xd8c9a8, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending, fog: false,
    }));
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.visible = false;
    this.ring.frustumCulled = false;
    this.ring.raycast = () => {};
    scene.add(this.ring);

    const scorchGeo = new THREE.CircleGeometry(1, 20);
    this.scorchPool = [];
    for (let i = 0; i < this.capacity; i++) {
      const scorch = new THREE.Mesh(scorchGeo, new THREE.MeshBasicMaterial({
        color: 0x0b0a09, transparent: true, opacity: 0, depthWrite: false,
        polygonOffset: true, polygonOffsetFactor: -2, fog: false,
      }));
      scorch.rotation.x = -Math.PI / 2;
      scorch.visible = false;
      scorch.frustumCulled = false;
      scorch.raycast = () => {};
      scene.add(scorch);
      this.scorchPool.push({ mesh: scorch, t: Infinity, size: 1 });
    }

    this.blasts = [];
    this.next = 0;
  }

  makeLayer(kind, capacity) {
    const geometry = new THREE.BufferGeometry();
    const position = new Float32Array(capacity * 3);
    const size = new Float32Array(capacity);
    const alpha = new Float32Array(capacity);
    const color = new Float32Array(capacity * 3);
    geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
    geometry.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
    geometry.setAttribute('aAlpha', new THREE.BufferAttribute(alpha, 1));
    geometry.setAttribute('aColor', new THREE.BufferAttribute(color, 3));
    geometry.setDrawRange(0, 0);
    geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6); // never cull a live blast
    const additive = kind !== 'smoke';
    const material = new THREE.ShaderMaterial({
      uniforms: { uMap: { value: this.map }, uSizeScale: { value: 600 } },
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      fog: false,
    });
    const points = new THREE.Points(geometry, material);
    points.frustumCulled = false;
    points.raycast = () => {};
    points.visible = false;
    points.renderOrder = additive ? 6 : 5;
    this.scene.add(points);
    return { points, geometry, position, size, alpha, color, capacity };
  }

  /** Screen-space scale for point sprites: pixel height of a 1 m sphere one metre away. */
  sizeScale() {
    let height = 800, fov = 62;
    try {
      const v = this.viewport?.();
      if (v && v.height > 0) height = v.height;
      if (v && v.fov > 0) fov = v.fov;
    } catch { /* keep the defaults */ }
    return height / (2 * Math.tan((fov * Math.PI) / 360));
  }

  spawn(position, radius) {
    const slot = this.next % this.capacity;
    this.next += 1;
    const plan = blastPlan({ radius, tier: this.tier, seed: (this.time * 1000 + this.next * 977) | 0 });
    // Pre-computed once: the update loop runs every frame and must not allocate.
    const lifetime = Math.max(
      ...plan.fire.map((p) => p.delay + p.life),
      ...plan.smoke.map((p) => p.delay + p.life),
      ...plan.sparks.map((p) => p.delay + p.life),
    );
    const blast = {
      lifetime,
      plan,
      origin: new THREE.Vector3(position.x, position.y, position.z),
      t: 0,
      slot,
    };
    if (this.blasts.length >= this.capacity) this.blasts[slot] = blast;
    else this.blasts.push(blast);
    // flash + ring + scorch are per-slot, so a new blast reuses its own slot's decals
    this.flash.visible = true;
    this.flash.position.copy(blast.origin);
    this.ring.visible = true;
    this.ring.position.set(blast.origin.x, Math.max(0.05, this.groundY(blast.origin)), blast.origin.z);
    const scorch = this.scorchPool[slot];
    if (scorch) {
      scorch.t = 0;
      scorch.size = (Number(radius) || 6) * 0.32;
      scorch.mesh.position.set(blast.origin.x, Math.max(0.03, this.groundY(blast.origin) + 0.02), blast.origin.z);
      scorch.mesh.visible = true;
    }
    return blast;
  }

  // Explosions happen at barrel/muzzle height; the ring and the scorch belong on the floor under them.
  groundY(position) {
    return Math.max(0, position.y - 0.7);
  }

  update(dt) {
    this.time += dt;
    const scale = this.sizeScale();
    for (const kind of KINDS) this.layers[kind].points.material.uniforms.uSizeScale.value = scale;

    const counts = { fire: 0, smoke: 0, sparks: 0 };
    let lightIntensity = 0;
    let lightPos = null;

    for (const blast of this.blasts) {
      if (!blast) continue;
      blast.t += dt;
      const t = blast.t;
      const { plan } = blast;

      if (t <= blast.lifetime) {
        for (const kind of KINDS) {
          const layer = this.layers[kind];
          const list = plan[kind];
          for (let i = 0; i < list.length; i++) {
            const p = list[i];
            const state = particleState(p, t);
            if (!state) continue;
            if (counts[kind] >= layer.capacity) break;
            const k = (t - (p.delay || 0)) / p.life;
            const look = particleLook(kind, p, k);
            const index = counts[kind]++;
            layer.position[index * 3] = blast.origin.x + state.x;
            layer.position[index * 3 + 1] = Math.max(0.04, blast.origin.y + state.y);
            layer.position[index * 3 + 2] = blast.origin.z + state.z;
            layer.size[index] = look.size;
            layer.alpha[index] = look.alpha;
            layer.color[index * 3] = look.color[0];
            layer.color[index * 3 + 1] = look.color[1];
            layer.color[index * 3 + 2] = look.color[2];
          }
        }
        const k = blastLight(t, plan.light.duration) * plan.light.intensity;
        if (k > lightIntensity) {
          lightIntensity = k;
          lightPos = blast.origin;
        }
      }

      // Shared slot props: flash, ring and the scorch that outlives the fire.
      const flashK = plan.flash.duration > 0 ? t / plan.flash.duration : 1;
      const slotBlast = this.freshest(blast.slot);
      if (slotBlast === blast) {
        this.flash.visible = flashK < 1;
        if (flashK < 1) {
          this.flash.scale.setScalar(plan.flash.size * (0.35 + 0.9 * flashK));
          this.flash.material.opacity = 0.85 * (1 - flashK) * (1 - flashK);
        }
        const ringK = t / plan.ring.duration;
        this.ring.visible = ringK < 1;
        if (ringK < 1) {
          const r = Math.max(0.001, ringRadius(t, plan.ring.radius, plan.ring.duration));
          this.ring.scale.setScalar(r);
          this.ring.material.opacity = 0.5 * Math.pow(1 - ringK, 1.6);
        }
      }
    }

    // Keep only live blasts.
    if (this.blasts.some((b) => b && b.t > 12)) this.blasts = this.blasts.filter((b) => b && b.t <= 12);

    for (const kind of KINDS) {
      const layer = this.layers[kind];
      layer.geometry.setDrawRange(0, counts[kind]);
      layer.points.visible = counts[kind] > 0;
      if (counts[kind] === 0) continue;
      layer.geometry.attributes.position.needsUpdate = true;
      layer.geometry.attributes.aSize.needsUpdate = true;
      layer.geometry.attributes.aAlpha.needsUpdate = true;
      layer.geometry.attributes.aColor.needsUpdate = true;
    }

    this.light.intensity = lightIntensity;
    if (lightPos) this.light.position.set(lightPos.x, lightPos.y + 0.9, lightPos.z);

    for (const scorch of this.scorchPool) {
      if (!Number.isFinite(scorch.t)) continue;
      scorch.t += dt;
      scorch.mesh.scale.setScalar(scorch.size);
      scorch.mesh.material.opacity = 0.55 * Math.max(0, 1 - Math.max(0, scorch.t - 6) / 4);
      if (scorch.t > 10) {
        scorch.t = Infinity;
        scorch.mesh.visible = false;
      }
    }
  }

  freshest(slot) {
    let best = null;
    for (const b of this.blasts) if (b && b.slot === slot && (!best || b.t < best.t)) best = b;
    return best;
  }

  clear() {
    this.light.intensity = 0;
    this.blasts = [];
    this.flash.visible = false;
    this.ring.visible = false;
    for (const kind of KINDS) {
      const layer = this.layers[kind];
      layer.geometry.setDrawRange(0, 0);
      layer.points.visible = false;
    }
    for (const scorch of this.scorchPool) {
      scorch.t = Infinity;
      scorch.mesh.visible = false;
    }
  }
}
