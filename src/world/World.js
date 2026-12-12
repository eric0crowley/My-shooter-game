import * as THREE from 'three';
import { mergeColoured } from '../render/StaticBatcher.js';

// Cover blocks of the training yard: [x, z, w, d, h] (exported for map previews).
export const YARD_COVER = [
  [-10, -10, 4, 4, 4], [10, 10, 4, 4, 4], [12, -8, 3, 3, 3], [-12, 8, 3, 3, 3],
  [0, 0, 6, 2, 3], [-8, 14, 3, 6, 3], [8, -14, 3, 6, 3], [18, 0, 3, 8, 3],
  [-18, 0, 3, 8, 3], [0, 18, 8, 3, 3], [0, -18, 8, 3, 3],
];

// Lightweight training arena. Poly Haven CC0 textures via OpenStrike are
// bundled in public/openstrike and load locally on web and Capacitor.
export function buildWorld(scene) {
  const colliders = [];
  const size = 60;
  const half = size / 2;
  const wallH = 6;
  const wallT = 1;

  // Textures are shared between meshes, not loaded once per cover object.
  const loader = new THREE.TextureLoader();
  function tile(file, x, y) {
    const texture = loader.load(`${import.meta.env?.BASE_URL || '/'}openstrike/textures/${file}.jpg`);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(x, y);
    texture.anisotropy = 2;
    return texture;
  }
  const asphalt = tile('asphalt', 24, 24);
  const concrete = tile('concrete', 2, 1);
  const metal = tile('metal', 2, 1);

  // ---- Floor ----
  const floorMat = new THREE.MeshStandardMaterial({
    color: 0xaaa79a,
    map: asphalt,
    roughness: 0.94,
    metalness: 0.08,
  });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(size, size), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);

  const grid = new THREE.GridHelper(size, 30, 0x426369, 0x30434a);
  grid.position.y = 0.025;
  const gridMaterials = Array.isArray(grid.material) ? grid.material : [grid.material];
  for (const material of gridMaterials) {
    material.transparent = true;
    material.opacity = 0.07;
    material.depthWrite = false;
  }
  scene.add(grid);

  // ---- Perimeter walls and subtle interior light strips ----
  const wallMat = new THREE.MeshStandardMaterial({ color: 0xc3beb0, map: concrete, emissive: 0x292821, roughness: 0.95, metalness: 0.02 });
  const wallTrimMat = new THREE.MeshStandardMaterial({
    color: 0x327578,
    emissive: 0x12484b,
    emissiveIntensity: 0.8,
    roughness: 0.4,
    metalness: 0.35,
  });

  function addWall(cx, cz, w, d) {
    const wall = new THREE.Mesh(new THREE.BoxGeometry(w, wallH, d), wallMat);
    wall.position.set(cx, wallH / 2, cz);
    wall.castShadow = true;
    wall.receiveShadow = true;
    scene.add(wall);
    colliders.push({ minX: cx - w / 2, maxX: cx + w / 2, minZ: cz - d / 2, maxZ: cz + d / 2, minY: 0, maxY: wallH });

    // A narrow emissive stripe sits on the arena-facing wall surface.
    const horizontal = w > d;
    const strip = new THREE.Mesh(
      horizontal
        ? new THREE.BoxGeometry(w - 2, 0.055, 0.035)
        : new THREE.BoxGeometry(0.035, 0.055, d - 2),
      wallTrimMat
    );
    const innerX = cx - Math.sign(cx || 1) * (horizontal ? 0 : w / 2);
    const innerZ = cz - Math.sign(cz || 1) * (horizontal ? d / 2 : 0);
    strip.position.set(innerX, wallH - 0.85, innerZ);
    scene.add(strip);
  }

  addWall(0, -half, size, wallT);
  addWall(0, half, size, wallT);
  addWall(-half, 0, wallT, size);
  addWall(half, 0, wallT, size);

  // Background structures sit outside the playable boundary; they are
  // cosmetic, do not alter routes and are drawn as a single instanced mesh.
  const skylineDefs = [
    [-26,-39,9,9,14],[-14,-40,8,9,18],[-2,-40,10,9,11],[13,-40,11,9,16],[26,-39,8,8,13],
    [-39,-26,9,9,13],[-40,-13,9,9,19],[-40,2,9,10,12],[-39,17,9,10,15],
    [39,-27,9,8,15],[40,-15,9,9,12],[40,0,9,11,18],[39,16,9,10,13],
    [-25,39,8,9,12],[-10,40,10,9,16],[6,40,10,9,12],[22,39,9,8,17],
  ];
  const skyline = new THREE.InstancedMesh(new THREE.BoxGeometry(1,1,1),
    new THREE.MeshStandardMaterial({color:0x71817c, roughness:1}), skylineDefs.length);
  const skylineTransform = new THREE.Object3D();
  skylineDefs.forEach(([x,z,w,d,h],i) => {
    skylineTransform.position.set(x,h/2,z); skylineTransform.scale.set(w,h,d);
    skylineTransform.updateMatrix(); skyline.setMatrixAt(i,skylineTransform.matrix);
  });
  skyline.computeBoundingSphere(); scene.add(skyline);

  // Painted lane dashes make routes and spacing legible
  // without adding colliders or draw calls (single InstancedMesh).
  const paint = new THREE.MeshBasicMaterial({ color: 0xb99f68, transparent: true, opacity: 0.48, depthWrite: false });
  const dashGeometry = new THREE.PlaneGeometry(0.10, 1.25);
  const dashTransforms = [];
  for (const x of [-22, 22]) for (let z = -25; z <= 25; z += 3.5) dashTransforms.push([x, z]);
  const dashes = new THREE.InstancedMesh(dashGeometry, paint, dashTransforms.length);
  const dashTransform = new THREE.Object3D();
  dashTransforms.forEach(([x, z], i) => {
    dashTransform.position.set(x, .03, z);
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

  // Navigation signs are generated offline in the browser; no external fonts,
  // network calls or additional image files are needed.
  function addSign(text, sub, x, z, angle) {
    const canvas = document.createElement('canvas');
    canvas.width = 512; canvas.height = 160;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.fillStyle = '#27332e'; ctx.fillRect(0, 0, 512, 160);
    ctx.fillStyle = '#bfa760'; ctx.fillRect(0, 0, 14, 160);
    ctx.fillStyle = '#e3e1d2'; ctx.font = 'bold 50px sans-serif'; ctx.fillText(text, 34, 68);
    ctx.fillStyle = '#b6b9a5'; ctx.font = '24px sans-serif'; ctx.fillText(sub, 36, 117);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 1.44), new THREE.MeshBasicMaterial({ map: texture }));
    sign.position.set(x, 4.35, z); sign.rotation.y = angle; scene.add(sign);
  }
  addSign('SECTOR 01', 'TRAINING AREA  /  NORTH', -13, -29.45, 0);
  addSign('RAGE OF FIGHT', 'TACTICAL PRACTICE  /  WEST', -29.45, -4, Math.PI / 2);

  // ---- Cover ----
  const crateMat = new THREE.MeshStandardMaterial({ color: 0xa8a99a, map: metal, emissive: 0x252820, roughness: 0.84, metalness: 0.12 });
  const crateTopMat = new THREE.MeshStandardMaterial({
    color: 0x75847f,
    emissive: 0x192c2c,
    emissiveIntensity: 0.36,
    roughness: 0.62,
    metalness: 0.2,
  });
  const obstacleDefs = YARD_COVER;

  const bandMat = new THREE.MeshStandardMaterial({ color: 0x343b36, roughness: 0.8, metalness: 0.16 });
  const markerMat = new THREE.MeshBasicMaterial({ color: 0xbaa568 });
  // The same eleven cover shapes use four instanced meshes. This preserves
  // the original collider dimensions but avoids four draw calls per obstacle.
  const boxGeometry = new THREE.BoxGeometry(1, 1, 1);
  const makeInstances = material => new THREE.InstancedMesh(boxGeometry, material, obstacleDefs.length);
  const covers = makeInstances(crateMat), tops = makeInstances(crateTopMat);
  const caps = makeInstances(bandMat), markers = makeInstances(markerMat);
  covers.castShadow = true; covers.receiveShadow = true;
  const transform = new THREE.Object3D();
  function place(mesh, i, x, y, z, sx, sy, sz) {
    transform.position.set(x,y,z); transform.scale.set(sx,sy,sz); transform.updateMatrix();
    mesh.setMatrixAt(i,transform.matrix);
  }
  obstacleDefs.forEach(([x, z, w, d, h], i) => {
    place(covers,i,x,h/2,z,w,h,d);
    place(tops,i,x,h+.035,z,Math.max(.4,w*.58),.06,Math.max(.3,d*.16));
    place(caps,i,x,h-.12,z,w+.04,.12,d+.04);
    place(markers,i,x-w*.25,Math.min(1.4,h*.52),z+d/2+.018,Math.min(.65,w*.25),.10,.025);
    colliders.push({ minX: x-w/2, maxX: x+w/2, minZ: z-d/2, maxZ: z+d/2, minY: 0, maxY: h });
  });
  for (const instances of [covers,tops,caps,markers]) {
    instances.computeBoundingSphere();
    scene.add(instances);
  }

  // Subtle corrugation on the forward faces makes the cover read as industrial
  // cargo rather than blank boxes, using one instanced mesh and no colliders.
  const ribs = new THREE.InstancedMesh(boxGeometry, bandMat, obstacleDefs.length * 5);
  obstacleDefs.forEach(([x,z,w,d,h], i) => {
    for (let j=0; j<5; j++) {
      place(ribs,i*5+j,x-w*.4+j*w*.2,h/2,z+d/2+.024,.042,h-.28,.035);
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
  scene.add(sun);

  return {
    colliders,
    bounds: half,
    pickups,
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
  if (isHealth) parts.push([new THREE.BoxGeometry(0.09, 0.32, 0.055), ink, at(0, 0, .3)], [new THREE.BoxGeometry(0.32, 0.09, 0.055), ink, at(0, 0, .3)]);
  else for (let i = -1; i <= 1; i++) parts.push([new THREE.BoxGeometry(0.055, 0.22, 0.04), ink, at(i * .13, 0, .22)]);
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
    core.castShadow = true;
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
