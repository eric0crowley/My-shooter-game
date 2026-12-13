// v1.2+ Gunsmith FPP visuals: distinct attachment meshes for muzzle, barrel,
// underbarrel, laser, magazine, stock, rear grip and collimator optics with
// true GLSL reticle parallax, merged to stay within ≤6 meshes per gun.
import * as THREE from 'three';

const _v = new THREE.Vector3();
let mats = null;
const reticleTextures = new Map();

function materials() {
  if (mats) return mats;
  mats = {
    body: new THREE.MeshStandardMaterial({ color: 0x1b1d20, roughness: 0.55, metalness: 0.6 }),
    accent: new THREE.MeshStandardMaterial({ color: 0x52575e, roughness: 0.38, metalness: 0.78 }),
    lens: new THREE.MeshBasicMaterial({ color: 0x3a6a8a, transparent: true, opacity: 0.34, depthWrite: false }),
    laser: new THREE.MeshBasicMaterial({ color: 0xff2a2a, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false }),
  };
  return mats;
}

function makeReticleTexture(kind = 'dot') {
  if (reticleTextures.has(kind)) return reticleTextures.get(kind);
  const c = typeof document !== 'undefined' ? document.createElement('canvas') : null;
  const g = c?.getContext?.('2d', { willReadFrequently: true });
  if (!g) {
    const data = new Uint8Array([255, 255, 255, 255]);
    const fallback = new THREE.DataTexture(data, 1, 1);
    fallback.needsUpdate = true;
    reticleTextures.set(kind, fallback);
    return fallback;
  }
  c.width = c.height = 64;
  g.clearRect(0, 0, 64, 64);
  g.strokeStyle = 'rgba(255,255,255,0.95)';
  g.fillStyle = 'rgba(255,255,255,0.98)';
  g.lineWidth = 2.5;
  const cx = 32;
  const cy = 32;
  if (kind === 'holo') {
    g.beginPath();
    g.arc(cx, cy, 15, 0, Math.PI * 2);
    g.stroke();
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      g.beginPath();
      g.moveTo(cx + dx * 12, cy + dy * 12);
      g.lineTo(cx + dx * 20, cy + dy * 20);
      g.stroke();
    }
    g.beginPath();
    g.arc(cx, cy, 2.8, 0, Math.PI * 2);
    g.fill();
  } else if (kind === 'acog') {
    g.beginPath();
    g.moveTo(cx, cy - 6);
    g.lineTo(cx - 8, cy + 5);
    g.moveTo(cx, cy - 6);
    g.lineTo(cx + 8, cy + 5);
    g.stroke();
    g.lineWidth = 1.6;
    g.beginPath();
    g.moveTo(cx, cy + 7);
    g.lineTo(cx, cy + 23);
    g.moveTo(cx - 6, cy + 12);
    g.lineTo(cx + 6, cy + 12);
    g.moveTo(cx - 4, cy + 18);
    g.lineTo(cx + 4, cy + 18);
    g.stroke();
  } else {
    const gr = g.createRadialGradient?.(cx, cy, 0, cx, cy, 7);
    if (gr?.addColorStop) {
      gr.addColorStop(0, 'rgba(255,255,255,1)');
      gr.addColorStop(0.45, 'rgba(255,255,255,0.7)');
      gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr;
    }
    g.beginPath();
    g.arc(cx, cy, 7, 0, Math.PI * 2);
    g.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  reticleTextures.set(kind, tex);
  return tex;
}

export function createParallaxReticleMaterial(optic = { reticle: 'dot', color: '#ff3b3b' }) {
  const tex = makeReticleTexture(optic?.reticle || 'dot');
  return new THREE.ShaderMaterial({
    uniforms: {
      uMap: { value: tex },
      uColor: { value: new THREE.Color(optic?.color || '#ff3b3b') },
      uParallax: { value: 0.45 },
      uOpacity: { value: 0.94 },
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec2 vParallax;
      uniform float uParallax;
      void main() {
        vUv = uv;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vec3 viewDir = normalize(mvPos.xyz);
        vec3 rightV = normalize((modelViewMatrix * vec4(1.0, 0.0, 0.0, 0.0)).xyz);
        vec3 upV = normalize((modelViewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
        vParallax = vec2(dot(viewDir, rightV), dot(viewDir, upV)) * uParallax;
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform sampler2D uMap;
      uniform vec3 uColor;
      uniform float uOpacity;
      varying vec2 vUv;
      varying vec2 vParallax;
      void main() {
        vec2 centered = vUv - 0.5;
        float dist = length(centered);
        float rim = 1.0 - smoothstep(0.36, 0.48, dist);
        float rimVignette = smoothstep(0.28, 0.47, dist);
        vec2 uv = vUv - vParallax;
        float inBounds = step(0.0, uv.x) * step(uv.x, 1.0) * step(0.0, uv.y) * step(uv.y, 1.0);
        vec4 tex = texture2D(uMap, clamp(uv, 0.0, 1.0));
        float retAlpha = tex.a * rim * inBounds * uOpacity;
        float glassAlpha = rimVignette * 0.24 * (1.0 - step(0.49, dist));
        float alpha = max(retAlpha, glassAlpha);
        if (alpha < 0.01) discard;
        vec3 col = mix(vec3(0.02, 0.04, 0.06), uColor * (1.28 + tex.r * 0.42), clamp(retAlpha / max(alpha, 0.001), 0.0, 1.0));
        gl_FragColor = vec4(col, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
  });
}

/** Binds Weapon loadout + gunsmith builds onto `weapon.view.userData` without editing Weapon.js. */
export function bindWeaponGunsmithContext(weapon) {
  if (!weapon?.view) return weapon;
  weapon.view.userData.gsBuildContext = () => {
    if (weapon.gunGameTier) return null;
    const slotId = weapon.current?.id;
    const modelId = slotId ? weapon.loadout?.[slotId]?.model : null;
    return (modelId && weapon.builds?.[modelId]) ? weapon.builds[modelId] : null;
  };
  return weapon;
}

/** Gun-mesh bounds in the template's parent space (arms excluded); cached. */
export function gunBounds(template) {
  if (template.userData.gsBox) return template.userData.gsBox;
  template.updateMatrixWorld(true);
  const inv = new THREE.Matrix4();
  if (template.parent) inv.copy(template.parent.matrixWorld).invert();
  const box = new THREE.Box3();
  template.traverse((o) => {
    if (!o.isMesh || /arm|hand|glove|sleeve/i.test(o.name || '')) return;
    const pos = o.geometry.attributes.position;
    const step = Math.max(1, Math.floor(pos.count / 3000));
    for (let i = 0; i < pos.count; i += step) {
      box.expandByPoint(_v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld).applyMatrix4(inv));
    }
  });
  template.userData.gsBox = box.isEmpty() ? null : box;
  return template.userData.gsBox;
}

function addPart(list, geo) {
  list.push(geo);
  return geo;
}

/**
 * Adds the attachment group for weapon stats `w` (buildStats output) to `view`.
 * Returns { group, optic, muzzleShift }.
 */
export function buildAttachmentView(view, template, muzzle, w) {
  const out = { group: null, optic: null, muzzleShift: 0 };
  if (!w || !muzzle) return out;
  const ctx = view?.userData?.gsBuildContext?.() || null;
  const muzzleDev = w.muzzleDevice || ctx?.muzzle || null;
  const underDev = w.underbarrel || ctx?.underbarrel || null;
  const barrelDev = w.barrelDevice || ctx?.barrel || null;
  const ammoDev = w.ammoDevice || ctx?.ammo || null;
  const stockDev = w.stockDevice || ctx?.stock || null;
  const gripDev = w.reargripDevice || ctx?.reargrip || null;
  const hasAny = !!(w.optic || w.laser || muzzleDev || underDev || barrelDev || ammoDev || stockDev || gripDev);
  if (!hasAny) return out;

  const m = materials();
  const g = new THREE.Group();
  g.name = 'gunsmith';
  const box = template ? gunBounds(template) : null;
  const len = box ? Math.max(0.12, box.max.z - box.min.z) : 0.5;
  const top = box ? box.max.y : muzzle.y + 0.04;
  const bot = box ? box.min.y : muzzle.y - 0.1;
  const scale = THREE.MathUtils.clamp(len / 0.75, 0.45, 1.2);
  const bodyParts = [];
  const accentParts = [];

  // 1) Barrel length / shroud
  let barrelShift = 0;
  if (barrelDev === 'longbarrel') {
    const bl = 0.08 * scale;
    const br = 0.011 * scale;
    const ext = new THREE.CylinderGeometry(br, br, bl, 8, 1, false);
    ext.rotateX(Math.PI / 2);
    ext.translate(muzzle.x, muzzle.y, muzzle.z - bl / 2 + 0.01);
    addPart(bodyParts, ext);
    const collar = new THREE.BoxGeometry(0.028 * scale, 0.028 * scale, 0.026 * scale);
    collar.translate(muzzle.x, muzzle.y, muzzle.z + 0.018 * scale);
    addPart(accentParts, collar);
    barrelShift = bl - 0.01;
  } else if (barrelDev === 'shortbarrel') {
    const shroud = new THREE.BoxGeometry(0.032 * scale, 0.03 * scale, 0.055 * scale);
    shroud.translate(muzzle.x, muzzle.y - 0.002, muzzle.z + 0.06 * scale);
    addPart(accentParts, shroud);
  }

  const muzZ = muzzle.z - barrelShift;
  out.muzzleShift = barrelShift;

  // 2) Muzzle device (suppressor / compensator / flashhider)
  if (muzzleDev === 'suppressor') {
    const l = 0.15 * scale;
    const r = 0.019 * scale;
    const body = new THREE.CylinderGeometry(r, r, l, 12, 1, false);
    body.rotateX(Math.PI / 2);
    body.translate(muzzle.x, muzzle.y, muzZ - l / 2 + 0.004);
    addPart(bodyParts, body);
    const collar = new THREE.CylinderGeometry(r * 1.12, r * 1.12, 0.018 * scale, 12, 1, false);
    collar.rotateX(Math.PI / 2);
    collar.translate(muzzle.x, muzzle.y, muzZ - 0.005);
    addPart(accentParts, collar);
    out.muzzleShift += l - 0.004;
  } else if (muzzleDev === 'compensator') {
    const l = 0.056 * scale;
    const blk = new THREE.BoxGeometry(0.028 * scale, 0.026 * scale, l);
    blk.translate(muzzle.x, muzzle.y, muzZ - l / 2 + 0.004);
    addPart(bodyParts, blk);
    const baffle = new THREE.BoxGeometry(0.032 * scale, 0.014 * scale, 0.012 * scale);
    baffle.translate(muzzle.x, muzzle.y, muzZ - l * 0.55);
    addPart(accentParts, baffle);
    out.muzzleShift += l - 0.004;
  } else if (muzzleDev === 'flashhider') {
    const l = 0.048 * scale;
    const cone = new THREE.CylinderGeometry(0.013 * scale, 0.016 * scale, l, 8, 1, false);
    cone.rotateX(Math.PI / 2);
    cone.translate(muzzle.x, muzzle.y, muzZ - l / 2 + 0.004);
    addPart(bodyParts, cone);
    for (const ang of [0, 2.09, 4.18]) {
      const prong = new THREE.BoxGeometry(0.005 * scale, 0.005 * scale, 0.022 * scale);
      prong.translate(
        muzzle.x + Math.cos(ang) * 0.011 * scale,
        muzzle.y + Math.sin(ang) * 0.011 * scale,
        muzZ - l + 0.006 * scale,
      );
      addPart(accentParts, prong);
    }
    out.muzzleShift += l - 0.004;
  }

  // 3) Underbarrel grip (vertical vs angled)
  if (underDev && box) {
    const railY = bot + (muzzle.y - bot) * 0.35;
    const zPos = muzzle.z + len * 0.28;
    const rail = new THREE.BoxGeometry(0.026 * scale, 0.012 * scale, 0.044 * scale);
    rail.translate(muzzle.x, railY + 0.008 * scale, zPos);
    addPart(bodyParts, rail);
    if (underDev === 'agrip') {
      const angled = new THREE.BoxGeometry(0.022 * scale, 0.062 * scale, 0.028 * scale);
      angled.rotateX(0.62);
      angled.translate(muzzle.x, railY - 0.016 * scale, zPos - 0.01 * scale);
      addPart(bodyParts, angled);
    } else {
      const vert = new THREE.CylinderGeometry(0.012 * scale, 0.011 * scale, 0.072 * scale, 8, 1, false);
      vert.translate(muzzle.x, railY - 0.022 * scale, zPos);
      addPart(bodyParts, vert);
      const ring = new THREE.CylinderGeometry(0.0135 * scale, 0.0135 * scale, 0.012 * scale, 8, 1, false);
      ring.translate(muzzle.x, railY - 0.042 * scale, zPos);
      addPart(accentParts, ring);
    }
  }

  // 4) Magazine visual (extended / fastmag)
  if (ammoDev && box) {
    const magZ = muzzle.z + len * 0.56;
    const magY = bot - 0.015 * scale;
    if (ammoDev === 'extmag') {
      const ext = new THREE.BoxGeometry(0.024 * scale, 0.065 * scale, 0.042 * scale);
      ext.rotateX(0.14);
      ext.translate(muzzle.x, magY - 0.024 * scale, magZ);
      addPart(bodyParts, ext);
    } else if (ammoDev === 'fastmag') {
      const sleeve = new THREE.BoxGeometry(0.027 * scale, 0.022 * scale, 0.046 * scale);
      sleeve.translate(muzzle.x, magY - 0.004 * scale, magZ);
      addPart(accentParts, sleeve);
      const loop = new THREE.TorusGeometry(0.014 * scale, 0.0035 * scale, 6, 10);
      loop.rotateY(Math.PI / 2);
      loop.translate(muzzle.x, magY - 0.022 * scale, magZ);
      addPart(accentParts, loop);
    }
  }

  // 5) Stock & Rear Grip
  if (stockDev && box) {
    const rearZ = box.max.z - 0.02 * scale;
    if (stockDev === 'heavystock') {
      const pad = new THREE.BoxGeometry(0.036 * scale, 0.088 * scale, 0.055 * scale);
      pad.translate(muzzle.x, muzzle.y - 0.018 * scale, rearZ + 0.02 * scale);
      addPart(bodyParts, pad);
    } else if (stockDev === 'lightstock') {
      const strut = new THREE.BoxGeometry(0.018 * scale, 0.018 * scale, 0.07 * scale);
      strut.translate(muzzle.x, muzzle.y - 0.01 * scale, rearZ + 0.015 * scale);
      addPart(accentParts, strut);
    } else if (stockDev === 'nostock') {
      const cap = new THREE.CylinderGeometry(0.016 * scale, 0.016 * scale, 0.02 * scale, 8);
      cap.rotateX(Math.PI / 2);
      cap.translate(muzzle.x, muzzle.y - 0.008 * scale, rearZ);
      addPart(accentParts, cap);
    }
  }

  if (gripDev && box) {
    const gripZ = muzzle.z + len * 0.72;
    const gripBand = new THREE.BoxGeometry(0.028 * scale, 0.045 * scale, 0.03 * scale);
    gripBand.rotateX(-0.3);
    gripBand.translate(muzzle.x, bot + 0.012 * scale, gripZ);
    addPart(gripDev === 'quickgrip' ? accentParts : bodyParts, gripBand);
  }

  // 6) Laser box + beam
  if (w.laser) {
    const peq = new THREE.BoxGeometry(0.02 * scale, 0.017 * scale, 0.052 * scale);
    peq.translate(muzzle.x + 0.022 * scale, muzzle.y - 0.012, muzzle.z + len * 0.12);
    addPart(bodyParts, peq);
    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0012, 0.0012, 1.6, 4, 1, true).rotateX(Math.PI / 2),
      m.laser.clone(),
    );
    beam.material.color.set(w.laser);
    beam.position.set(muzzle.x + 0.022 * scale, muzzle.y - 0.012, muzzle.z + len * 0.12 - 0.025 - 0.8);
    beam.name = 'gs-laser';
    beam.raycast = () => {};
    g.add(beam);
  }

  if (bodyParts.length) {
    const mesh = new THREE.Mesh(bodyParts.length === 1 ? bodyParts[0] : mergeSimple(bodyParts), m.body);
    mesh.name = 'gs-body';
    mesh.raycast = () => {};
    g.add(mesh);
  }
  if (accentParts.length) {
    const mesh = new THREE.Mesh(accentParts.length === 1 ? accentParts[0] : mergeSimple(accentParts), m.accent);
    mesh.name = 'gs-accent';
    mesh.raycast = () => {};
    g.add(mesh);
  }

  // 7) Optic housing + glass lens + parallax collimator reticle (3 meshes total)
  if (w.optic) {
    const o = new THREE.Group();
    o.name = 'gs-optic';
    const kind = w.optic.reticle || 'dot';
    const big = kind === 'acog';
    const holo = kind === 'holo';
    const l = (big ? 0.13 : holo ? 0.082 : 0.068) * scale;
    const h = (big ? 0.044 : holo ? 0.04 : 0.036) * scale;
    const wd = (big ? 0.04 : holo ? 0.038 : 0.032) * scale;
    const z = muzzle.z + len * (big ? 0.62 : 0.66);
    const housingParts = [];

    const base = new THREE.BoxGeometry(wd, 0.012 * scale, l);
    base.translate(muzzle.x, top + 0.006 * scale, z);
    housingParts.push(base);

    const centerY = top + 0.012 * scale + h * 0.5;
    if (big) {
      const tube = new THREE.CylinderGeometry(h * 0.5, h * 0.46, l, 12, 1, true);
      tube.rotateX(Math.PI / 2);
      tube.translate(muzzle.x, centerY, z);
      housingParts.push(tube);
    } else if (holo) {
      const wallL = new THREE.BoxGeometry(0.005 * scale, h, l * 0.78);
      wallL.translate(muzzle.x - wd * 0.46, centerY, z);
      const wallR = new THREE.BoxGeometry(0.005 * scale, h, l * 0.78);
      wallR.translate(muzzle.x + wd * 0.46, centerY, z);
      const hoodTop = new THREE.BoxGeometry(wd * 0.98, 0.005 * scale, l * 0.78);
      hoodTop.translate(muzzle.x, centerY + h * 0.5, z);
      housingParts.push(wallL, wallR, hoodTop);
    } else {
      const ring = new THREE.TorusGeometry(h * 0.5, 0.004 * scale, 6, 14);
      ring.translate(muzzle.x, centerY, z - l * 0.28);
      housingParts.push(ring);
    }

    const opticBody = new THREE.Mesh(
      housingParts.length === 1 ? housingParts[0] : mergeSimple(housingParts),
      m.body,
    );
    opticBody.name = 'gs-optic-body';

    const lensZ = z - (big ? l * 0.48 : holo ? l * 0.3 : l * 0.28);
    const lens = new THREE.Mesh(new THREE.CircleGeometry(h * 0.46, 14), m.lens);
    lens.name = 'gs-optic-lens';
    lens.position.set(muzzle.x, centerY, lensZ);

    const ret = new THREE.Mesh(
      new THREE.PlaneGeometry(h * 0.88, h * 0.88),
      createParallaxReticleMaterial(w.optic),
    );
    ret.name = 'gs-optic-reticle';
    ret.position.set(muzzle.x, centerY, lensZ + 0.0015);
    ret.renderOrder = 2;

    o.add(opticBody, lens, ret);
    o.traverse((x) => { x.raycast = () => {}; });
    g.add(o);
    out.optic = o;
  }

  view.add(g);
  out.group = g;
  return out;
}

function mergeSimple(geos) {
  const list = geos.map((x) => (x.index ? x.toNonIndexed() : x));
  let n = 0;
  for (const x of list) n += x.attributes.position.count;
  const pos = new Float32Array(n * 3);
  const nor = new Float32Array(n * 3);
  let o = 0;
  for (const x of list) {
    pos.set(x.attributes.position.array, o * 3);
    nor.set(x.attributes.normal.array, o * 3);
    o += x.attributes.position.count;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  return g;
}

export function disposeAttachmentView(av) {
  av?.group?.traverse((o) => {
    if (o.isMesh) {
      o.geometry.dispose();
      if (o.name === 'gs-laser' || o.name === 'gs-optic-reticle') o.material.dispose();
    }
  });
  av?.group?.parent?.remove(av.group);
}
