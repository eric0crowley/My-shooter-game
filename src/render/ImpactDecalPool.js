import * as THREE from 'three';

/**
 * Zero-allocation InstancedMesh decal & spark pool.
 * Adapted from Hollow Wake Cleanroom (MIT):
 * - 48 persistent surface decals (0: crimson bio-splat, 1: arc/bullet scorch) with wet-to-dry shader aging.
 * - 64 short-lived velocity-integrated impact sparks with ground bounce and zero per-frame allocations.
 */
function createDecalAtlas(size = 256) {
  const canvas = typeof document !== 'undefined' ? document.createElement('canvas') : null;
  const ctx = canvas?.getContext?.('2d');
  if (!ctx || typeof ctx.createRadialGradient !== 'function' || typeof ctx.ellipse !== 'function') {
    const fallback = new Uint8Array(4 * 4 * 4);
    for (let i = 0; i < 16; i++) {
      fallback[i * 4] = i % 4 < 2 ? 120 : 28;
      fallback[i * 4 + 1] = 16;
      fallback[i * 4 + 2] = 18;
      fallback[i * 4 + 3] = 220;
    }
    const tex = new THREE.DataTexture(fallback, 4, 4, THREE.RGBAFormat);
    tex.needsUpdate = true;
    return tex;
  }

  canvas.width = size;
  canvas.height = size;
  ctx.clearRect(0, 0, size, size);

  let seed = 70713;
  const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);

  const centers = [
    { cx: size * 0.25, cy: size * 0.5, mode: 'splat' },
    { cx: size * 0.75, cy: size * 0.5, mode: 'scorch' },
  ];

  for (const { cx, cy, mode } of centers) {
    const grad = ctx.createRadialGradient(cx, cy, 4, cx, cy, size * 0.22);
    if (grad?.addColorStop) {
      if (mode === 'splat') {
        grad.addColorStop(0, 'rgba(135, 10, 12, 0.98)');
        grad.addColorStop(0.55, 'rgba(92, 6, 8, 0.86)');
        grad.addColorStop(1, 'rgba(40, 4, 6, 0.0)');
      } else {
        grad.addColorStop(0, 'rgba(12, 16, 20, 0.96)');
        grad.addColorStop(0.45, 'rgba(42, 68, 76, 0.65)');
        grad.addColorStop(1, 'rgba(0, 0, 0, 0.0)');
      }
      ctx.fillStyle = grad;
    } else {
      ctx.fillStyle = mode === 'splat' ? 'rgba(110, 10, 12, 0.9)' : 'rgba(18, 22, 26, 0.9)';
    }
    ctx.beginPath();
    ctx.arc(cx, cy, size * 0.22, 0, Math.PI * 2);
    ctx.fill();

    for (let i = 0; i < 24; i++) {
      const ang = rnd() * Math.PI * 2;
      const dist = (0.04 + Math.pow(rnd(), 1.4) * 0.17) * size;
      const rad = (0.008 + rnd() * 0.022) * size;
      ctx.fillStyle = mode === 'splat'
        ? `rgba(${90 + ((rnd() * 45) | 0)}, 8, 10, ${(0.55 + rnd() * 0.4).toFixed(2)})`
        : `rgba(18, 22, 26, ${(0.45 + rnd() * 0.4).toFixed(2)})`;
      ctx.beginPath();
      ctx.ellipse(
        cx + Math.cos(ang) * dist,
        cy + Math.sin(ang) * dist,
        rad * 1.45,
        rad * 0.75,
        ang,
        0,
        Math.PI * 2
      );
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

export function createDecalAndSparkPool(scene) {
  const MAX_DECALS = 48;
  const MAX_SPARKS = 64;

  const atlas = createDecalAtlas(256);
  const decalGeo = new THREE.PlaneGeometry(0.55, 0.55);
  const metaArray = new Float32Array(MAX_DECALS * 4);
  const metaAttr = new THREE.InstancedBufferAttribute(metaArray, 4);
  metaAttr.setUsage(THREE.DynamicDrawUsage);
  decalGeo.setAttribute('aMeta', metaAttr);

  const decalMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    uniforms: {
      uAtlas: { value: atlas },
      uTime: { value: 0 },
    },
    vertexShader: `
      attribute vec4 aMeta;
      varying vec2 vUv;
      varying vec4 vMeta;
      varying float vDepth;
      void main() {
        vUv = vec2(uv.x * 0.5 + aMeta.y * 0.5, uv.y);
        vMeta = aMeta;
        vec4 mv = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        vDepth = -mv.z;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      uniform sampler2D uAtlas;
      uniform float uTime;
      varying vec2 vUv;
      varying vec4 vMeta;
      varying float vDepth;
      void main() {
        vec4 c = texture2D(uAtlas, vUv);
        if (c.a < 0.03) discard;
        float age = max(0.0, uTime - vMeta.x);
        float wet = exp(-age * 0.085);
        float fog = exp(-pow(0.025 * vDepth, 2.0));
        vec3 base = mix(c.rgb * 0.34, c.rgb * 0.65 + vec3(0.05, 0.015, 0.01) * wet, wet);
        vec3 col = mix(vec3(0.04, 0.05, 0.06), base, fog);
        gl_FragColor = vec4(col, c.a * vMeta.z);
      }
    `,
  });

  const decalMesh = new THREE.InstancedMesh(decalGeo, decalMat, MAX_DECALS);
  decalMesh.name = 'impact-decal-pool';
  decalMesh.count = 0;
  decalMesh.frustumCulled = false;
  decalMesh.raycast = () => {};

  const sparkGeo = new THREE.BoxGeometry(0.022, 0.022, 0.14);
  const sparkMat = new THREE.MeshBasicMaterial({
    color: 0xffc878,
    transparent: true,
    opacity: 0.9,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const sparkMesh = new THREE.InstancedMesh(sparkGeo, sparkMat, MAX_SPARKS);
  sparkMesh.name = 'impact-spark-pool';
  sparkMesh.count = 0;
  sparkMesh.frustumCulled = false;
  sparkMesh.raycast = () => {};

  scene?.add?.(decalMesh, sparkMesh);

  let decalHead = 0;
  let decalTotal = 0;
  const _pos = new THREE.Vector3();
  const _norm = new THREE.Vector3();
  const _up = new THREE.Vector3(0, 0, 1);
  const _quat = new THREE.Quaternion();
  const _scale = new THREE.Vector3();
  const _mat = new THREE.Matrix4();
  const _look = new THREE.Vector3();

  const sparks = Array.from({ length: MAX_SPARKS }, () => ({
    alive: false,
    x: 0,
    y: 0,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    age: 0,
    life: 0.4,
    floorY: 0.02,
  }));
  let sparkCursor = 0;

  function stampDecal(hitPos, hitNormal, time, kind = 1, scaleMul = 1) {
    if (!hitPos || !hitNormal) return -1;
    const slot = decalHead;
    decalHead = (decalHead + 1) % MAX_DECALS;
    decalTotal = Math.min(MAX_DECALS, decalTotal + 1);

    _norm.set(hitNormal.x || 0, hitNormal.y ?? 1, hitNormal.z || 0);
    if (_norm.lengthSq() < 1e-6) _norm.set(0, 1, 0);
    _norm.normalize();
    _pos.set(hitPos.x || 0, hitPos.y || 0, hitPos.z || 0).addScaledVector(_norm, 0.01);
    _quat.setFromUnitVectors(_up, _norm);
    const s = (0.72 + ((slot * 17) % 10) * 0.055) * scaleMul;
    _scale.set(s, s, 1);
    _mat.compose(_pos, _quat, _scale);
    decalMesh.setMatrixAt(slot, _mat);
    decalMesh.instanceMatrix.needsUpdate = true;

    metaArray[slot * 4] = time;
    metaArray[slot * 4 + 1] = kind ? 1 : 0;
    metaArray[slot * 4 + 2] = 0.92;
    metaArray[slot * 4 + 3] = 0;
    metaAttr.needsUpdate = true;
    decalMesh.count = decalTotal;
    return slot;
  }

  function spawnSparks(origin, normal, count = 8, floorY = 0.02) {
    if (!origin) return;
    const nx = normal?.x || 0;
    const ny = normal?.y ?? 1;
    const nz = normal?.z || 0;
    for (let i = 0; i < count; i++) {
      const sp = sparks[sparkCursor];
      sparkCursor = (sparkCursor + 1) % MAX_SPARKS;
      sp.alive = true;
      sp.age = 0;
      sp.life = 0.22 + (i % 5) * 0.05;
      sp.floorY = floorY;
      sp.x = origin.x + nx * 0.03;
      sp.y = origin.y + ny * 0.03;
      sp.z = origin.z + nz * 0.03;
      const spreadA = ((sparkCursor * 73) % 360) * (Math.PI / 180);
      const spreadR = 1.4 + (i % 4) * 0.85;
      sp.vx = nx * 2.8 + Math.cos(spreadA) * spreadR;
      sp.vy = ny * 2.8 + 1.1 + (i % 3) * 0.7;
      sp.vz = nz * 2.8 + Math.sin(spreadA) * spreadR;
    }
  }

  function update(dt, time) {
    decalMat.uniforms.uTime.value = time;

    let activeCount = 0;
    for (let i = 0; i < MAX_SPARKS; i++) {
      const sp = sparks[i];
      if (!sp.alive) continue;
      sp.age += dt;
      if (sp.age >= sp.life) {
        sp.alive = false;
        continue;
      }
      sp.vy -= 9.8 * dt;
      sp.x += sp.vx * dt;
      sp.y += sp.vy * dt;
      sp.z += sp.vz * dt;
      if (sp.y < sp.floorY) {
        sp.y = sp.floorY;
        sp.vy = Math.abs(sp.vy) * 0.45;
      }
      _pos.set(sp.x, sp.y, sp.z);
      _look.set(sp.x + sp.vx, sp.y + sp.vy, sp.z + sp.vz);
      _mat.lookAt(_pos, _look, THREE.Object3D.DEFAULT_UP);
      const fade = 1 - sp.age / sp.life;
      _scale.set(fade, fade, 0.5 + fade);
      _mat.scale(_scale);
      _mat.setPosition(_pos);
      sparkMesh.setMatrixAt(activeCount++, _mat);
    }
    sparkMesh.count = activeCount;
    if (activeCount > 0) sparkMesh.instanceMatrix.needsUpdate = true;
  }

  function clear() {
    decalHead = 0;
    decalTotal = 0;
    decalMesh.count = 0;
    for (let i = 0; i < MAX_SPARKS; i++) sparks[i].alive = false;
    sparkMesh.count = 0;
  }

  function dispose() {
    atlas.dispose();
    decalGeo.dispose();
    decalMat.dispose();
    sparkGeo.dispose();
    sparkMat.dispose();
    scene?.remove?.(decalMesh, sparkMesh);
  }

  return {
    MAX_DECALS,
    MAX_SPARKS,
    decalMesh,
    sparkMesh,
    stampDecal,
    spawnSparks,
    update,
    clear,
    dispose,
  };
}
