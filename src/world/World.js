import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { mergeColoured } from '../render/StaticBatcher.js';
import { FLAT_PBR } from '../render/PBR.js';
import { BoxBatch, tint } from '../maps/BoxBatch.js';
import { attachWorldDisposer } from './WorldDispose.js';

// Cover blocks of the training yard: [x, z, w, d, h] (exported for map previews).
export const YARD_COVER = [
  [-10, -10, 4, 4, 4], [10, 10, 4, 4, 4], [12, -8, 3, 3, 3], [-12, 8, 3, 3, 3],
  [0, 0, 6, 2, 3], [-8, 14, 3, 6, 3], [8, -14, 3, 6, 3], [18, 0, 3, 8, 3],
  [-18, 0, 3, 8, 3], [0, 18, 8, 3, 3], [0, -18, 8, 3, 3],
];

function canvas2d(w, h) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  return { canvas, ctx: canvas.getContext('2d', { willReadFrequently: true }) };
}

function floorPaintTexture(size, anisotropy = 2) {
  const S = 512;
  const H = size / 2;
  const k = S / size;
  const { canvas, ctx } = canvas2d(S, S);
  const px = x => (x + H) * k;
  const pz = z => (z + H) * k;
  ctx.clearRect?.(0, 0, S, S);

  // Subtle perimeter safety border
  ctx.strokeStyle = 'rgba(216, 184, 102, 0.36)';
  ctx.lineWidth = 2;
  ctx.strokeRect?.(px(-27.5), pz(-27.5), 55 * k, 55 * k);

  // Center tactical yard axis + 10m / 20m range distance rings/ticks
  ctx.strokeStyle = 'rgba(225, 224, 210, 0.24)';
  ctx.lineWidth = 1.5;
  ctx.beginPath?.();
  ctx.arc?.(px(0), pz(0), 6 * k, 0, Math.PI * 2);
  ctx.stroke?.();

  ctx.textAlign = 'center';
  ctx.font = `bold ${Math.round(1.15 * k)}px sans-serif`;
  for (const [label, z] of [['20 M', -20], ['10 M', -10], ['10 M', 10], ['20 M', 20]]) {
    ctx.fillStyle = 'rgba(224, 222, 210, 0.34)';
    ctx.fillRect(px(-26), pz(z) - 0.06 * k, 3.2 * k, 0.12 * k);
    ctx.fillRect(px(22.8), pz(z) - 0.06 * k, 3.2 * k, 0.12 * k);
    ctx.fillStyle = 'rgba(218, 184, 102, 0.52)';
    ctx.fillText(label, px(-24.4), pz(z) - 0.35 * k);
    ctx.fillText(label, px(24.4), pz(z) - 0.35 * k);
  }

  // Spawn lane safety hatches (north / south)
  ctx.fillStyle = 'rgba(214, 174, 84, 0.32)';
  for (const sz of [1, -1]) {
    for (let i = 0; i < 8; i++) {
      ctx.save?.();
      ctx.translate?.(px(-6.2 + i * 1.65), pz(sz * 27.9));
      ctx.rotate?.(Math.PI / 4);
      ctx.fillRect(-0.12 * k, -1.0 * k, 0.24 * k, 2.0 * k);
      ctx.restore?.();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  return tex;
}

function signTexture(title, sub, { bg = '#1e2724', accent = '#d4a843', fg = '#eceae0', subFg = '#b7bdb0', w = 256, h = 80 } = {}) {
  const { canvas, ctx } = canvas2d(w, h);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = accent;
  ctx.fillRect(0, 0, w, 5);
  ctx.fillRect(0, h - 5, w, 5);
  ctx.fillRect(0, 0, 5, h);
  ctx.fillRect(w - 5, 0, 5, h);
  ctx.strokeStyle = 'rgba(255,255,255,0.14)';
  ctx.lineWidth = 1;
  ctx.strokeRect?.(9, 9, w - 18, h - 18);
  // Corner mounting rivets
  ctx.fillStyle = '#7e8680';
  for (const [rx, ry] of [[13, 13], [w - 13, 13], [13, h - 13], [w - 13, h - 13]]) {
    ctx.beginPath?.();
    ctx.arc?.(rx, ry, 2, 0, Math.PI * 2);
    ctx.fill?.();
  }
  ctx.fillStyle = fg;
  ctx.textAlign = 'center';
  ctx.font = `bold ${Math.round(h * 0.34)}px sans-serif`;
  ctx.fillText(title, w / 2, h * 0.52);
  if (sub) {
    ctx.fillStyle = subFg;
    ctx.font = `bold ${Math.round(h * 0.155)}px sans-serif`;
    ctx.fillText(sub, w / 2, h * 0.78);
  }
  return canvas;
}

// Lightweight training arena backed by the shared KTX2 PBRLibrary (world-projected UVs).
export function buildWorld(scene, options = {}) {
  const beforeChildren = new Set(scene?.children || []);
  const pbr = options.pbr || FLAT_PBR;
  const colliders = [];
  const size = 60;
  const half = size / 2;
  const wallH = 6;
  const wallT = 1;
  const anisotropy = pbr?.cfg?.anisotropy ?? 2;

  // ---- Floor (KTX2 world-projected asphalt + clean painted tactical markings) ----
  const floorMat = pbr.material('asphalt', { color: 0x92938c, metres: 4, macro: 0.18 });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(size, size), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);

  const floorMarkings = new THREE.Mesh(
    new THREE.PlaneGeometry(size, size),
    new THREE.MeshBasicMaterial({
      map: floorPaintTexture(size, anisotropy),
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    }),
  );
  floorMarkings.rotation.x = -Math.PI / 2;
  floorMarkings.position.y = 0.018;
  floorMarkings.renderOrder = 1;
  floorMarkings.raycast = () => {};
  scene.add(floorMarkings);

  // ---- Perimeter walls, coping & subtle interior light strips (batched via BoxBatch) ----
  const wallMat = pbr.material('concrete', { color: 0xffffff, metres: 3, macro: 0.16 });
  const wallTrimMat = new THREE.MeshStandardMaterial({
    color: 0x327578,
    emissive: 0x12484b,
    emissiveIntensity: 0.8,
    roughness: 0.4,
    metalness: 0.35,
  });
  const crateMat = pbr.material('corrugated', { color: 0xffffff, metres: 2, macro: 0.10 });

  const wallBatch = new BoxBatch();
  const trimBatch = new BoxBatch();

  function addWall(cx, cz, w, d) {
    wallBatch.add(tint(wallMat, 0xc2bcb0), cx, wallH / 2, cz, w, wallH, d);
    trimBatch.add(tint(wallMat, 0x999488), cx, wallH + 0.07, cz, w + 0.16, 0.14, d + 0.16);
    colliders.push({ minX: cx - w / 2, maxX: cx + w / 2, minZ: cz - d / 2, maxZ: cz + d / 2, minY: 0, maxY: wallH });

    const horizontal = w > d;
    const innerX = cx - Math.sign(cx || 1) * (horizontal ? 0 : w / 2);
    const innerZ = cz - Math.sign(cz || 1) * (horizontal ? d / 2 : 0);
    trimBatch.add(
      wallTrimMat,
      innerX,
      wallH - 0.85,
      innerZ,
      horizontal ? w - 2 : 0.035,
      0.055,
      horizontal ? 0.035 : d - 2,
    );
  }

  addWall(0, -half, size, wallT);
  addWall(0, half, size, wallT);
  addWall(-half, 0, wallT, size);
  addWall(half, 0, wallT, size);

  // Background structures sit outside the playable boundary; they are
  // cosmetic, do not alter routes and are drawn as a single instanced mesh.
  const skylineDefs = [
    [-26, -39, 9, 9, 14], [-14, -40, 8, 9, 18], [-2, -40, 10, 9, 11], [13, -40, 11, 9, 16], [26, -39, 8, 8, 13],
    [-39, -26, 9, 9, 13], [-40, -13, 9, 9, 19], [-40, 2, 9, 10, 12], [-39, 17, 9, 10, 15],
    [39, -27, 9, 8, 15], [40, -15, 9, 9, 12], [40, 0, 9, 11, 18], [39, 16, 9, 10, 13],
    [-25, 39, 8, 9, 12], [-10, 40, 10, 9, 16], [6, 40, 10, 9, 12], [22, 39, 9, 8, 17],
  ];
  const skyline = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshStandardMaterial({ color: 0x71817c, roughness: 1 }),
    skylineDefs.length,
  );
  const skylineTransform = new THREE.Object3D();
  skylineDefs.forEach(([x, z, w, d, h], i) => {
    skylineTransform.position.set(x, h / 2, z);
    skylineTransform.scale.set(w, h, d);
    skylineTransform.updateMatrix();
    skyline.setMatrixAt(i, skylineTransform.matrix);
  });
  skyline.computeBoundingSphere();
  scene.add(skyline);

  // Painted lane dashes make routes and spacing legible
  // without adding colliders or draw calls (single InstancedMesh).
  const paint = new THREE.MeshBasicMaterial({ color: 0xb99f68, transparent: true, opacity: 0.48, depthWrite: false });
  const dashGeometry = new THREE.PlaneGeometry(0.10, 1.25);
  const dashTransforms = [];
  for (const x of [-22, 22]) for (let z = -25; z <= 25; z += 3.5) dashTransforms.push([x, z]);
  const dashes = new THREE.InstancedMesh(dashGeometry, paint, dashTransforms.length);
  const dashTransform = new THREE.Object3D();
  dashTransforms.forEach(([x, z], i) => {
    dashTransform.position.set(x, 0.03, z);
    dashTransform.rotation.set(-Math.PI / 2, 0, 0);
    dashTransform.updateMatrix();
    dashes.setMatrixAt(i, dashTransform.matrix);
  });
  dashes.computeBoundingSphere();
  scene.add(dashes);

  // Corner floodlight masts outside perimeter walls + center lane range markers (grouped, zero colliders)
  const mastMat = new THREE.MeshStandardMaterial({ color: 0x3b4442, roughness: 0.7, metalness: 0.35 });
  const lampMat = new THREE.MeshStandardMaterial({ color: 0xfff0c8, emissive: 0xffd27d, emissiveIntensity: 1.5, roughness: 0.3 });
  const mastCoords = [[-28.5, -28.5], [28.5, -28.5], [-28.5, 28.5], [28.5, 28.5]];
  const masts = new THREE.InstancedMesh(new THREE.BoxGeometry(0.28, 7.6, 0.28), mastMat, mastCoords.length);
  const lamps = new THREE.InstancedMesh(new THREE.BoxGeometry(0.95, 0.26, 0.42), lampMat, mastCoords.length);
  const rangeMarks = new THREE.InstancedMesh(new THREE.PlaneGeometry(4.2, 0.14), paint, 5);
  const mastObj = new THREE.Object3D();
  mastCoords.forEach(([x, z], i) => {
    mastObj.position.set(x, 3.8, z); mastObj.rotation.set(0, 0, 0); mastObj.scale.set(1, 1, 1); mastObj.updateMatrix();
    masts.setMatrixAt(i, mastObj.matrix);
    mastObj.position.set(x, 7.65, z); mastObj.rotation.set(0, Math.atan2(-x, -z), 0); mastObj.updateMatrix();
    lamps.setMatrixAt(i, mastObj.matrix);
  });
  [-20, -10, 0, 10, 20].forEach((z, i) => {
    mastObj.position.set(0, 0.032, z); mastObj.rotation.set(-Math.PI / 2, 0, 0); mastObj.scale.set(1, 1, 1); mastObj.updateMatrix();
    rangeMarks.setMatrixAt(i, mastObj.matrix);
  });
  masts.computeBoundingSphere(); lamps.computeBoundingSphere(); rangeMarks.computeBoundingSphere();
  const detailGroup = new THREE.Group();
  detailGroup.name = 'yard-details';
  detailGroup.add(masts, lamps, rangeMarks);
  scene.add(detailGroup);

  // Clean framed tactical signage (steel backing + shared 2-sign atlas CanvasTexture face).
  const signDefs = [
    ['SECTOR 01', 'NORTH FIRING BAY  ·  60×60 M', -13, -29.43, 0],
    ['RAGE OF FIGHT', 'TACTICAL PRACTICE  ·  WEST LANE', -29.43, -4, Math.PI / 2],
  ];
  const { canvas: atlasCanvas, ctx: atlasCtx } = canvas2d(256, 352);
  const signGeos = [];
  signDefs.forEach(([title, sub, x, z, angle], idx) => {
    const face = signTexture(title, sub);
    atlasCtx.drawImage?.(face, 0, idx * 80);
    const g = new THREE.PlaneGeometry(4.6, 1.44);
    const uv = g.attributes.uv;
    const vMin = 1 - (idx + 1) * 80 / 352;
    const vMax = 1 - idx * 80 / 352;
    for (let i = 0; i < uv.count; i++) uv.setY(i, vMin + uv.getY(i) * (vMax - vMin));
    g.rotateY(angle);
    g.translate(x, 4.35, z);
    signGeos.push(g);
    const frameX = x - Math.sin(angle) * 0.035;
    const frameZ = z - Math.cos(angle) * 0.035;
    trimBatch.add(tint(crateMat, 0x383e3a), frameX, 4.35, frameZ, 4.78, 1.60, 0.06, angle);
  });
  // Three freight corridors. Pair paint with a number so the route remains
  // identifiable without colour vision. Share the perimeter sign draw.
  const laneFor = x => x < -4 ? 0 : x > 4 ? 2 : 1;
  const paints = [0x528c90, 0xb77950, 0x858d60].map(c => new THREE.Color(c));
  for (let lane = 0; lane < 3; lane++) {
    const top = 160 + lane * 64;
    atlasCtx.fillStyle = '#182323';
    atlasCtx.fillRect(0, top, 256, 64);
    atlasCtx.fillStyle = '#efc35a';
    for (let bar = 0; bar <= lane; bar++) atlasCtx.fillRect(10 + bar * 12, top + 9, 7, 46);
    atlasCtx.fillStyle = '#fff2da';
    atlasCtx.textAlign = 'center';
    atlasCtx.font = 'bold 44px sans-serif';
    atlasCtx.fillText('0' + (lane + 1), 86, top + 48);
    atlasCtx.font = 'bold 26px sans-serif';
    atlasCtx.fillText(['غرب', 'مرکز', 'شرق'][lane], 187, top + 41);
  }
  for (const [x,z,w,d,h] of YARD_COVER) {
    const top = 160 + laneFor(x) * 64;
    for (const side of [-1,1]) {
      const plate = new THREE.PlaneGeometry(1.76,.44);
      const uv = plate.attributes.uv;
      for (let i=0;i<uv.count;i++) uv.setY(i, 1 - (top + 62 - uv.getY(i)*60) / 352);
      if (side < 0) plate.rotateY(Math.PI);
      plate.translate(x - Math.max(0, w/2 - 2), h-.62, z + side*(d/2+.05));
      signGeos.push(plate);
    }
  }
  const signAtlasTex = new THREE.CanvasTexture(atlasCanvas);
  signAtlasTex.colorSpace = THREE.SRGBColorSpace;
  signAtlasTex.anisotropy = anisotropy;
  const signsMesh = new THREE.Mesh(mergeGeometries(signGeos, false), new THREE.MeshLambertMaterial({ map: signAtlasTex }));
  for (const g of signGeos) g.dispose();
  signsMesh.receiveShadow = true;
  scene.add(signsMesh);

  wallBatch.build(scene, { castShadow: true, receiveShadow: true });
  trimBatch.build(scene, { castShadow: false, receiveShadow: true });

  // ---- Cover (shared KTX2 corrugated PBR material tinted per-instance) ----
  const obstacleDefs = YARD_COVER;

  const markerMat = new THREE.MeshBasicMaterial({ color: 0xc2aa68 });
  const boxGeometry = new THREE.BoxGeometry(1, 1, 1);
  const makeInstances = material => new THREE.InstancedMesh(boxGeometry, material, obstacleDefs.length);
  const covers = makeInstances(crateMat), tops = makeInstances(crateMat);
  const caps = makeInstances(crateMat), markers = makeInstances(markerMat);
  covers.castShadow = true; covers.receiveShadow = true;
  const topColor = new THREE.Color(0x677975);
  const trimColor = new THREE.Color(0x383e3a);
  const transform = new THREE.Object3D();
  function place(mesh, i, x, y, z, sx, sy, sz, color = null) {
    transform.position.set(x, y, z); transform.scale.set(sx, sy, sz); transform.updateMatrix();
    mesh.setMatrixAt(i, transform.matrix);
    if (color) mesh.setColorAt(i, color);
  }
  obstacleDefs.forEach(([x, z, w, d, h], i) => {
    place(covers, i, x, h / 2, z, w, h, d, paints[laneFor(x)]);
    place(tops, i, x, h + 0.035, z, Math.max(0.4, w * 0.58), 0.06, Math.max(0.3, d * 0.16), topColor);
    place(caps, i, x, h - 0.12, z, w + 0.04, 0.12, d + 0.04, trimColor);
    place(markers, i, x - w * 0.25, Math.min(1.4, h * 0.52), z + d / 2 + 0.018, Math.min(0.65, w * 0.25), 0.10, 0.025);
    colliders.push({ minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2, minY: 0, maxY: h });
  });
  for (const instances of [covers, tops, caps, markers]) {
    instances.computeBoundingSphere();
    scene.add(instances);
  }

  // Subtle corrugation on the forward faces makes the cover read as industrial
  // cargo rather than blank boxes, using one instanced mesh and no colliders.
  const ribs = new THREE.InstancedMesh(boxGeometry, crateMat, obstacleDefs.length * 5);
  obstacleDefs.forEach(([x, z, w, d, h], i) => {
    for (let j = 0; j < 5; j++) {
      place(ribs, i * 5 + j, x - w * 0.4 + j * w * 0.2, h / 2, z + d / 2 + 0.024, 0.042, h - 0.28, 0.035, trimColor);
    }
  });
  ribs.computeBoundingSphere(); scene.add(ribs);

  // ---- Pickups (placed in open lanes, not inside cover) ----
  const pickupDefs = [
    { x: -5, z: 11, type: 'health' },
    { x: 7, z: 7, type: 'ammo' },
    { x: -5, z: -5, type: 'health' },
    { x: 5, z: -8, type: 'ammo' },
    { x: 13, z: 4, type: 'health' },
    { x: -14, z: -6, type: 'ammo' },
  ];

  const pickups = createPickups(scene, pickupDefs);

  // ---- Lighting ----
  scene.add(new THREE.HemisphereLight(0xe8ecdf, 0x555445, 1.35));
  const sun = new THREE.DirectionalLight(0xffefda, 2.0);
  sun.position.set(20, 40, 10);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.camera.left = -40;
  sun.shadow.camera.right = 40;
  sun.shadow.camera.top = 40;
  sun.shadow.camera.bottom = -40;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.02;
  scene.add(sun);

  const world = {
    colliders,
    bounds: half,
    pickups,
    pbr,
    ready: pbr.ready,
    sky: { zenith: 0x3b6891, horizon: 0xbacbd4, sun: [20, 40, 10] },
    atmosphere: { background: 0x9cb3bd, fog: [0xa9bcc4, 42, 155] },
    // Explosive barrels sit beside cover so they are a tactical choice, not
    // an obstacle in the main lanes (BarrelSystem builds and owns them).
    barrelSpots: [
      { x: -7.4, z: -10.6 }, { x: 14.1, z: -7.4 }, { x: 3.65, z: 0.4 },
      { x: -10.1, z: 15.4 }, { x: 15.9, z: 3.3 }, { x: 2.6, z: -15.85 },
    ],
    playerSpawn: new THREE.Vector3(-5, 1.7, 24),
    enemySpawns: [
      new THREE.Vector3(-20, 0, -20), new THREE.Vector3(20, 0, -20),
      new THREE.Vector3(-22, 0, 0), new THREE.Vector3(22, 0, 0),
      new THREE.Vector3(0, 0, -24), new THREE.Vector3(-14, 0, -14),
      new THREE.Vector3(14, 0, 14),
    ],
  };
  const trackedRoots = (scene?.children || []).filter((child) => !beforeChildren.has(child));
  return attachWorldDisposer(world, scene, trackedRoots);
}

const PICKUP_GEOS = {};
let pickupMat = null;
function pickupMaterial() {
  // Unlit: pickups read as glowing beacons and need no lighting maths.
  return pickupMat || (pickupMat = new THREE.MeshBasicMaterial({ color: 0xffffff, vertexColors: true }));
}
export function pickupGeometry(type) {
  if (PICKUP_GEOS[type]) return PICKUP_GEOS[type];
  const isHealth = type === 'health';
  const color = isHealth ? 0x9deb78 : 0xffc85c, ink = 0x17211d;
  const at = (x, y, z) => new THREE.Matrix4().makeTranslation(x, y, z);
  const parts = [[isHealth ? new THREE.OctahedronGeometry(0.34, 0) : new THREE.BoxGeometry(0.52, 0.34, 0.42), color, null]];
  if (isHealth) parts.push([new THREE.BoxGeometry(0.09, 0.32, 0.055), ink, at(0, 0, 0.3)], [new THREE.BoxGeometry(0.32, 0.09, 0.055), ink, at(0, 0, 0.3)]);
  else for (let i = -1; i <= 1; i++) parts.push([new THREE.BoxGeometry(0.055, 0.22, 0.04), ink, at(i * 0.13, 0, 0.22)]);
  return (PICKUP_GEOS[type] = mergeColoured(parts, new THREE.MeshBasicMaterial()).geometry);
}

/** Health / ammo pickups shared by every map. defs: [{x, z, type}] */
export function createPickups(scene, defs) {
  const pickups = [];
  for (const def of defs) {
    // Arena layouts may still contain legacy health markers. Never spawn them.
    // Ammo is preserved for now; Battle Royale requires a separate loot system.
    if (def.type === 'health') continue;
    const group = new THREE.Group();
    // v0.9: core + icon baked into one vertex-coloured mesh (4–5 → 1 draw);
    // geometry/material are shared by every pickup of a type.
    const core = new THREE.Mesh(pickupGeometry(def.type), pickupMaterial());
    core.userData.sharedAsset = true;
    core.castShadow = false;
    group.add(core);

    const baseY = (def.y || 0) + 0.95; // v1.5: pickups on a raised floor
    group.position.set(def.x, baseY, def.z);
    group.visible = false;
    scene.add(group);
    pickups.push({
      mesh: group,
      type: def.type,
      baseY,
      phase: Math.random() * Math.PI * 2,
      active: false,
      respawnRemaining: 0,
      bobTime: 0,
    });
  }
  return pickups;
}
