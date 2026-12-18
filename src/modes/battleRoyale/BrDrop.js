import { inputHint } from '../../ui/InputHint.js';
// Roadmap 1.6: Battle Royale Transport Plane, Drop Selection, and Parachute Descent.
// Pure flight/descent simulation plus lightweight procedural 3D plane & canopy meshes.
import * as THREE from 'three';
import { clamp, landingSurfaceAt, resolveCircleBoxes } from '../../core/collision.js';

export const BR_DROP = Object.freeze({
  minAlt: 38,
  maxAlt: 68,
  altFrac: 0.45,
  entryFrac: 0.86,
  laneJitter: 0.24,
  speedFrac: 0.14,
  minSpeed: 10,
  maxSpeed: 22,
  freefallSink: 16.5,
  freefallHoriz: 12.5,
  diveHorizBonus: 11.0,
  diveSinkBonus: 3.5,
  glideSink: 5.0,
  glideHoriz: 16.5,
  jetpackHorizBonus: 10.5,
  jetpackLift: 11.5,
  jetpackBurnRate: 0.42,
  jetpackRegenRate: 0.12,
  autoChuteHeight: 18,
  minChuteDelay: 0.25,
  landTolerance: 0.15,
});

const _fwd = new THREE.Vector3();
const _right = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);

const SQUAD_DROP_OFFSETS = [
  { x: -6, z: 5 },
  { x: 6, z: 5 },
  { x: 0, z: -7 },
];

export function cruiseAltitude(bounds = 120) {
  const b = Math.max(16, Number(bounds) || 120);
  return clamp(b * BR_DROP.altFrac, BR_DROP.minAlt, BR_DROP.maxAlt);
}

/** Plan a straight across-map flight path across playable bounds. */
export function planFlightPath(bounds = 120, random = Math.random) {
  const b = Math.max(16, Number(bounds) || 120);
  const rng = typeof random === 'function' ? random : Math.random;
  const theta = rng() * Math.PI * 2;
  const offset = (rng() * 2 - 1) * b * BR_DROP.laneJitter;
  const span = Math.max(12, b * BR_DROP.entryFrac);
  const dir = { x: Math.cos(theta), z: Math.sin(theta) };
  const perp = { x: -dir.z, z: dir.x };
  const start = { x: perp.x * offset - dir.x * span, z: perp.z * offset - dir.z * span };
  const end = { x: perp.x * offset + dir.x * span, z: perp.z * offset + dir.z * span };
  return {
    bounds: b,
    start,
    end,
    dir,
    heading: Math.atan2(dir.x, dir.z),
    length: Math.max(1, Math.hypot(end.x - start.x, end.z - start.z)),
    speed: clamp(b * BR_DROP.speedFrac, BR_DROP.minSpeed, BR_DROP.maxSpeed),
    altitude: cruiseAltitude(b),
  };
}

export function planePositionAt(path, progress = 0) {
  if (!path) return { x: 0, y: BR_DROP.minAlt, z: 0, heading: 0, progress: 0 };
  const t = clamp(progress, 0, 1);
  return {
    x: path.start.x + (path.end.x - path.start.x) * t,
    y: path.altitude,
    z: path.start.z + (path.end.z - path.start.z) * t,
    heading: path.heading,
    progress: t,
  };
}

export function projectProgressOnPath(path, target) {
  if (!path || !target) return 0.5;
  const dx = path.end.x - path.start.x;
  const dz = path.end.z - path.start.z;
  const len2 = dx * dx + dz * dz;
  if (len2 < 1e-6) return 0.5;
  const t = ((target.x - path.start.x) * dx + (target.z - path.start.z) * dz) / len2;
  return clamp(t, 0.08, 0.88);
}

/** Assign jump timing and glide targets for all BR bots. */
export function planBotDrops({ path, bots = [], pois = [], spawns = [], squad = false, random = Math.random }) {
  const rng = typeof random === 'function' ? random : Math.random;
  const b = path?.bounds || 120;
  const lim = Math.max(8, b - 5);
  const clampPt = (pt) => ({
    x: clamp(pt?.x || 0, -lim, lim),
    z: clamp(pt?.z || 0, -lim, lim),
  });

  const candidates = [];
  for (const p of pois || []) candidates.push({ x: p.x, z: p.z });
  for (const s of spawns || []) {
    if (candidates.every((c) => Math.hypot(c.x - s.x, c.z - s.z) > 8)) {
      candidates.push({ x: s.x, z: s.z });
    }
  }
  if (!candidates.length) candidates.push({ x: 0, z: 0 });

  const enemyAnchor = candidates[Math.floor(rng() * candidates.length) % candidates.length] || { x: 18, z: 18 };
  const enemyJumpAt = projectProgressOnPath(path, enemyAnchor);

  const drops = new Map();
  let allyIdx = 0;
  let enemyIdx = 0;
  for (let i = 0; i < bots.length; i++) {
    const bot = bots[i];
    if (!bot) continue;
    if (squad && bot.team === 'ally') {
      const off = SQUAD_DROP_OFFSETS[allyIdx % SQUAD_DROP_OFFSETS.length];
      allyIdx++;
      drops.set(bot, {
        phase: 'aboard',
        followPlayer: true,
        offset: off,
        squadDelay: 0.14 + allyIdx * 0.14,
        jumpAfterPlayerAt: null,
        jumpAt: clamp(0.46 + allyIdx * 0.04, 0.12, 0.88),
        target: clampPt({ x: off.x, z: off.z }),
        airTime: 0,
        pos: { x: path.start.x, y: path.altitude, z: path.start.z },
      });
    } else if (squad) {
      const off = SQUAD_DROP_OFFSETS[enemyIdx % SQUAD_DROP_OFFSETS.length];
      enemyIdx++;
      const target = clampPt({ x: enemyAnchor.x + off.x, z: enemyAnchor.z + off.z });
      drops.set(bot, {
        phase: 'aboard',
        followPlayer: false,
        offset: off,
        squadDelay: 0,
        jumpAfterPlayerAt: null,
        jumpAt: clamp(enemyJumpAt + (enemyIdx - 2) * 0.025, 0.1, 0.88),
        target,
        airTime: 0,
        pos: { x: path.start.x, y: path.altitude, z: path.start.z },
      });
    } else {
      const spot = candidates[(i + Math.floor(rng() * candidates.length)) % candidates.length];
      const jitter = { x: (rng() * 2 - 1) * 8, z: (rng() * 2 - 1) * 8 };
      const target = clampPt({ x: spot.x + jitter.x, z: spot.z + jitter.z });
      drops.set(bot, {
        phase: 'aboard',
        followPlayer: false,
        offset: { x: 0, z: 0 },
        squadDelay: 0,
        jumpAfterPlayerAt: null,
        jumpAt: projectProgressOnPath(path, target),
        target,
        airTime: 0,
        pos: { x: path.start.x, y: path.altitude, z: path.start.z },
      });
    }
  }
  return drops;
}

function buildPlaneMesh() {
  const root = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({ color: 0x455059, roughness: 0.48, metalness: 0.42 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x262d34, roughness: 0.62, metalness: 0.32 });
  const trimMat = new THREE.MeshStandardMaterial({ color: 0xde932e, roughness: 0.42, metalness: 0.28 });
  const glassMat = new THREE.MeshStandardMaterial({ color: 0x16293a, roughness: 0.16, metalness: 0.72, emissive: 0x0b1f33, emissiveIntensity: 0.35 });
  const propMat = new THREE.MeshBasicMaterial({ color: 0xdbe6ec, transparent: true, opacity: 0.62, side: THREE.DoubleSide });
  const rampLightMat = new THREE.MeshBasicMaterial({ color: 0x38e8a8 });
  const portBeaconMat = new THREE.MeshBasicMaterial({ color: 0xff4040 });
  const stbdBeaconMat = new THREE.MeshBasicMaterial({ color: 0x3cf078 });

  // Streamlined cylindrical cargo airlifter fuselage along +Z
  const fuselage = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 0.95, 7.2, 14), bodyMat);
  fuselage.rotation.x = Math.PI * 0.5;
  fuselage.name = 'fuselage';
  root.add(fuselage);

  // Dorsal spine fairing
  const spine = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.38, 6.2), darkMat);
  spine.position.set(0, 0.95, -0.35);
  spine.name = 'spine';
  root.add(spine);

  // Tapered nose cone & armored cockpit canopy
  const nose = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.94, 1.9, 14), trimMat);
  nose.rotation.x = Math.PI * 0.5;
  nose.position.set(0, -0.08, 4.5);
  nose.name = 'nose';
  root.add(nose);
  const cockpit = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.52, 1.25), glassMat);
  cockpit.position.set(0, 0.46, 3.72);
  cockpit.rotation.x = 0.36;
  cockpit.name = 'cockpit';
  root.add(cockpit);

  // Upswept aft tailcone & open rear cargo ramp
  const tailCone = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.92, 2.2, 12), bodyMat);
  tailCone.rotation.x = Math.PI * 0.5;
  tailCone.position.set(0, 0.24, -4.5);
  tailCone.rotation.x += -0.14;
  tailCone.name = 'tailCone';
  root.add(tailCone);

  const cargoRamp = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.14, 2.15), darkMat);
  cargoRamp.position.set(0, -0.78, -4.55);
  cargoRamp.rotation.x = 0.28;
  cargoRamp.name = 'cargoRamp';
  root.add(cargoRamp);
  for (const sx of [-0.66, 0.66]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.26, 2.05), trimMat);
    rail.position.set(sx, -0.58, -4.55);
    rail.rotation.x = 0.28;
    rail.name = 'rampRail';
    root.add(rail);
    const strip = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 1.55), rampLightMat);
    strip.position.set(sx * 0.92, -0.68, -4.45);
    strip.rotation.x = 0.28;
    strip.name = 'rampBeacon';
    root.add(strip);
  }

  // Swept high-mounted main wings + wingtip nav strobes
  const centerWing = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.26, 2.2), bodyMat);
  centerWing.position.set(0, 0.88, 0.25);
  centerWing.name = 'centerWing';
  root.add(centerWing);
  for (const sx of [-1, 1]) {
    const panel = new THREE.Mesh(new THREE.BoxGeometry(5.1, 0.20, 1.75), bodyMat);
    panel.position.set(sx * 3.55, 0.78, -0.08);
    panel.rotation.y = sx * -0.16;
    panel.rotation.z = sx * -0.04;
    panel.name = sx < 0 ? 'wingPort' : 'wingStarboard';
    root.add(panel);
    const tip = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.18, 1.1), trimMat);
    tip.position.set(sx * 6.15, 0.72, -0.52);
    tip.rotation.y = sx * -0.16;
    tip.name = 'wingTip';
    root.add(tip);
    const nav = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 6), sx < 0 ? portBeaconMat : stbdBeaconMat);
    nav.position.set(sx * 6.38, 0.74, -0.56);
    nav.name = 'wingNav';
    root.add(nav);
  }

  // Swept vertical tail stabilizer + high T-tail horizontal stabilizer
  const tailFin = new THREE.Mesh(new THREE.BoxGeometry(0.24, 2.35, 1.65), trimMat);
  tailFin.position.set(0, 1.78, -4.35);
  tailFin.rotation.x = -0.26;
  tailFin.name = 'tailFin';
  root.add(tailFin);
  const tailWing = new THREE.Mesh(new THREE.BoxGeometry(4.6, 0.18, 1.15), bodyMat);
  tailWing.position.set(0, 2.65, -4.65);
  tailWing.name = 'tailWing';
  root.add(tailWing);

  // 4 underwing turboprop engine nacelles + spinning 4-blade props
  const props = [];
  for (const [sx, sz] of [[-4.1, 0.2], [-2.15, 0.6], [2.15, 0.6], [4.1, 0.2]]) {
    const pod = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.30, 1.55, 10), darkMat);
    pod.rotation.x = Math.PI * 0.5;
    pod.position.set(sx, 0.50, sz + 0.35);
    pod.name = 'enginePod';
    root.add(pod);
    const spinner = new THREE.Group();
    spinner.position.set(sx, 0.50, sz + 1.16);
    const hub = new THREE.Mesh(new THREE.ConeGeometry(0.15, 0.28, 8), trimMat);
    hub.rotation.x = Math.PI * 0.5;
    spinner.add(hub);
    const b1 = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.12, 0.05), propMat);
    const b2 = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.45, 0.05), propMat);
    spinner.add(b1, b2);
    spinner.name = 'propSpinner';
    root.add(spinner);
    props.push(spinner);
  }
  root.userData.props = props;
  root.visible = false;
  return root;
}

function buildCanopyMesh(color = 0x4cc4ff, scale = 1) {
  const g = new THREE.Group();
  const mainMat = new THREE.MeshStandardMaterial({
    color,
    roughness: 0.52,
    metalness: 0.12,
    side: THREE.DoubleSide,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: 0xf4a436,
    roughness: 0.45,
    metalness: 0.15,
    side: THREE.DoubleSide,
  });
  const ribMat = new THREE.MeshStandardMaterial({ color: 0x1e2833, roughness: 0.65 });
  const cordMat = new THREE.MeshBasicMaterial({ color: 0xd8e4ea });

  // 7-cell arched ram-air sport parachute canopy
  const cells = 7;
  const span = 3.55 * scale;
  const cellW = span / cells;
  for (let i = 0; i < cells; i++) {
    const u = (i / (cells - 1)) * 2 - 1; // -1..+1
    const archY = (1 - u * u * 0.72) * 0.48 * scale;
    const bankZ = -u * 0.42;
    const isOuter = i === 0 || i === cells - 1;
    const cell = new THREE.Mesh(
      new THREE.BoxGeometry(cellW * 0.96, 0.16 * scale, 1.38 * scale),
      isOuter ? accentMat : mainMat,
    );
    cell.position.set(u * (span * 0.46), archY, 0);
    cell.rotation.z = bankZ;
    g.add(cell);
    if (i < cells - 1) {
      const seamU = ((i + 0.5) / (cells - 1)) * 2 - 1;
      const seam = new THREE.Mesh(new THREE.BoxGeometry(0.03 * scale, 0.18 * scale, 1.40 * scale), ribMat);
      seam.position.set(seamU * (span * 0.46), (1 - seamU * seamU * 0.72) * 0.48 * scale, 0);
      seam.rotation.z = -seamU * 0.42;
      g.add(seam);
    }
  }

  // Angled suspension cords converging cleanly to left/right risers
  for (const sx of [-1, 1]) {
    const riserX = sx * 0.24 * scale;
    const riserY = -1.75 * scale;
    for (const [cx, cz] of [[sx * 0.55 * scale, -0.45 * scale], [sx * 0.55 * scale, 0.45 * scale], [sx * 1.38 * scale, -0.35 * scale], [sx * 1.38 * scale, 0.35 * scale]]) {
      const topY = (1 - Math.min(1, Math.abs(cx) / (span * 0.48)) * 0.65) * 0.42 * scale;
      const dx = cx - riserX;
      const dy = topY - riserY;
      const dz = cz;
      const len = Math.hypot(dx, dy, dz);
      const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.012 * scale, 0.012 * scale, len, 5), cordMat);
      cord.position.set((cx + riserX) * 0.5, (topY + riserY) * 0.5, cz * 0.5);
      cord.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(dx / len, dy / len, dz / len));
      g.add(cord);
    }
  }
  g.visible = false;
  return g;
}

function buildGliderJetpackMesh() {
  const g = new THREE.Group();
  const packMat = new THREE.MeshStandardMaterial({ color: 0x2a343d, roughness: 0.45, metalness: 0.55 });
  const wingMat = new THREE.MeshStandardMaterial({ color: 0x1b7fa8, roughness: 0.42, metalness: 0.28, side: THREE.DoubleSide });
  const trimMat = new THREE.MeshStandardMaterial({ color: 0x5ae6ff, emissive: 0x1c99c8, emissiveIntensity: 0.65, roughness: 0.35 });
  const flameMat = new THREE.MeshBasicMaterial({ color: 0x6ef3ff, transparent: true, opacity: 0.9 });

  // Mounted at +Z (behind the player's back; camera looks along -Z) so it never blocks FPP sightlines.
  const pack = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.56, 0.24), packMat);
  pack.position.set(0, 0, 0.36);
  g.add(pack);

  const wings = new THREE.Group();
  const wingSpan = new THREE.Mesh(new THREE.BoxGeometry(2.45, 0.05, 0.68), wingMat);
  wingSpan.position.set(0, 0.12, 0.42);
  wings.add(wingSpan);
  for (const sx of [-1.2, 1.2]) {
    const tip = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.22, 0.56), trimMat);
    tip.position.set(sx, 0.18, 0.48);
    tip.rotation.z = sx * -0.28;
    wings.add(tip);
  }
  g.add(wings);

  const flames = [];
  for (const sx of [-0.14, 0.14]) {
    const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.075, 0.18, 8), packMat);
    nozzle.position.set(sx, -0.28, 0.38);
    g.add(nozzle);
    const flame = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.68, 8), flameMat);
    flame.rotation.x = Math.PI;
    flame.position.set(sx, -0.66, 0.38);
    flame.visible = false;
    g.add(flame);
    flames.push(flame);
  }

  g.userData.pack = pack;
  g.userData.wings = wings;
  g.userData.flames = flames;
  g.visible = false;
  return g;
}

export class BrDrop {
  constructor() {
    this.active = false;
    this.path = null;
    this.progress = 0;
    this.clock = 0;
    this.playerPhase = 'landed';
    this.playerAirTime = 0;
    this.glideSpeed = 0;
    this.jetpackFuel = 1;
    this.jetpackActive = false;
    this.prevJetpackActive = false;
    this.currentSpeed = 0;
    this.bankRoll = 0;
    this.prevJumpInput = false;
    this.prevActionInput = false;
    this.pendingActionPhase = null;
    this.squad = false;
    this.botDrops = new Map();
    this.planeMesh = null;
    this.playerChute = null;
    this.playerGlider = null;
  }

  isPlayerAirborne() {
    return this.active && this.playerPhase !== 'landed';
  }

  ensureVisuals(scene) {
    if (!scene) return;
    if (!this.planeMesh) {
      this.planeMesh = buildPlaneMesh();
      scene.add(this.planeMesh);
    }
    if (!this.playerChute) {
      this.playerChute = buildCanopyMesh(0x3ad1ff, 1.05);
      scene.add(this.playerChute);
    }
    if (!this.playerGlider) {
      this.playerGlider = buildGliderJetpackMesh();
      scene.add(this.playerGlider);
    }
  }

  attachBotChute(bot, team) {
    if (!bot?.group || bot.brChute) return;
    if (typeof THREE.Mesh !== 'function') return;
    const col = team === 'ally' ? 0x5fc8ff : 0xff6e54;
    const chute = buildCanopyMesh(col, 0.85);
    chute.position.set(0, 2.7, 0);
    bot.group.add(chute);
    bot.brChute = chute;
  }

  clear() {
    this.active = false;
    this.path = null;
    this.progress = 0;
    this.clock = 0;
    this.playerPhase = 'landed';
    this.playerAirTime = 0;
    this.glideSpeed = 0;
    this.jetpackFuel = 1;
    this.jetpackActive = false;
    this.prevJetpackActive = false;
    this.currentSpeed = 0;
    this.bankRoll = 0;
    this.prevJumpInput = false;
    this.prevActionInput = false;
    this.pendingActionPhase = null;
    for (const bot of this.botDrops.keys()) {
      if (bot) {
        bot.brAirborne = false;
        bot.brDropPhase = 'landed';
        if (bot.brChute) bot.brChute.visible = false;
        if (bot.group) bot.group.visible = true;
      }
    }
    this.botDrops.clear();
    if (this.planeMesh) this.planeMesh.visible = false;
    if (this.playerChute) this.playerChute.visible = false;
    if (this.playerGlider) this.playerGlider.visible = false;
  }

  start({ bounds = 120, pois = [], spawns = [], squad = false, bots = [], player = null, random = Math.random } = {}) {
    this.clear();
    this.squad = !!squad;
    this.path = planFlightPath(bounds, random);
    this.progress = 0;
    this.clock = 0;
    this.active = true;
    this.playerPhase = 'aboard';
    this.playerAirTime = 0;

    const p0 = planePositionAt(this.path, 0);
    if (player?.camera) {
      const lookYaw = this.path.heading + Math.PI;
      player.camera.position.set(
        p0.x - this.path.dir.x * 13.5,
        p0.y + 4.2,
        p0.z - this.path.dir.z * 13.5,
      );
      player.camera.rotation.order = 'YXZ';
      player.camera.rotation.y = lookYaw;
      player.camera.rotation.x = -0.24;
      player.onGround = false;
      player.floorY = p0.y - 2.9;
      player.vel?.set?.(0, 0, 0);
    }

    this.botDrops = planBotDrops({ path: this.path, bots, pois, spawns, squad: this.squad, random });
    for (const [bot, drop] of this.botDrops) {
      bot.brAirborne = true;
      bot.brDropPhase = 'aboard';
      bot.group.position.set(p0.x, p0.y, p0.z);
      bot.group.visible = false;
      this.attachBotChute(bot, bot.team);
      if (bot.brChute) bot.brChute.visible = false;
      drop.pos = { x: p0.x, y: p0.y, z: p0.z };
    }

    if (this.planeMesh) {
      this.planeMesh.visible = true;
      this.planeMesh.position.set(p0.x, p0.y, p0.z);
      this.planeMesh.rotation.y = this.path.heading;
    }
    return this.snapshot();
  }

  jumpPlayer({ player, camera, waypoint = null, soundEffects = null, combatFeed = null } = {}) {
    if (!this.active || this.playerPhase !== 'aboard' || !this.path) return false;
    const p = planePositionAt(this.path, this.progress);
    this.playerPhase = 'freefall';
    this.playerAirTime = 0;
    this.glideSpeed = 0;
    this.jetpackFuel = 1;
    this.jetpackActive = false;
    this.prevJetpackActive = false;
    this.currentSpeed = BR_DROP.freefallHoriz;
    this.bankRoll = 0;
    const cam = camera || player?.camera;
    if (cam) {
      cam.position.set(
        p.x - this.path.dir.x * 5.0,
        Math.max(8, p.y - 2.2),
        p.z - this.path.dir.z * 5.0,
      );
      cam.getWorldDirection(_fwd);
    }
    if (player) {
      player.onGround = false;
      player.vel?.set?.(this.path.dir.x * 5, -BR_DROP.freefallSink, this.path.dir.z * 5);
    }
    if (this.squad) {
      const lim = Math.max(8, this.path.bounds - 5);
      const aimTarget = waypoint && Number.isFinite(waypoint.x) && Number.isFinite(waypoint.z)
        ? waypoint
        : {
          x: clamp(p.x + (_fwd.x || this.path.dir.x) * 24, -lim, lim),
          z: clamp(p.z + (_fwd.z || this.path.dir.z) * 24, -lim, lim),
        };
      for (const [, drop] of this.botDrops) {
        if (drop.followPlayer && drop.phase === 'aboard') {
          drop.jumpAfterPlayerAt = this.clock + drop.squadDelay;
          drop.target = {
            x: clamp(aimTarget.x + drop.offset.x, -lim, lim),
            z: clamp(aimTarget.z + drop.offset.z, -lim, lim),
          };
        }
      }
    }
    soundEffects?.tone?.(220, 0.22, 'sine', 0.04, 140);
    combatFeed?.showBanner?.('پرش با گلایدر و جت‌پک!', inputHint('Shift بوست جت‌پک · شیرجه به پایین سرعت را زیاد می‌کند · Space چتر', 'برای باز کردن چتر دکمهٔ چتر را لمس کن'), 'wave');
    return true;
  }

  openParachute({ soundEffects = null, combatFeed = null } = {}) {
    if (!this.active || this.playerPhase !== 'freefall') return false;
    this.playerPhase = 'parachute';
    if (this.playerChute) this.playerChute.visible = true;
    soundEffects?.tone?.(360, 0.25, 'triangle', 0.05, 520);
    combatFeed?.showBanner?.('چتر باز شد', inputHint('Shift بوست جت‌پک · S ترمز هوایی برای فرود دقیق', 'برای ترمز هوایی جوی‌استیک را عقب بکش'), 'clear');
    return true;
  }

  stepPlayer(dt, input, { camera, player, colliders = [], bounds = 120, waypoint = null, soundEffects = null, combatFeed = null, onLanded = null } = {}) {
    if (!this.active || this.playerPhase === 'landed' || !this.path) return;
    const cam = camera || player?.camera;
    if (!cam) return;

    const jumpHeld = !!input?.jump;
    const jumpPressed = !!input?.jumpPressed || (jumpHeld && !this.prevJumpInput);
    this.prevJumpInput = jumpHeld;

    if (this.playerPhase === 'aboard') {
      const p = planePositionAt(this.path, this.progress);
      cam.position.set(p.x - this.path.dir.x * 13.5, p.y + 4.2, p.z - this.path.dir.z * 13.5);
      if (player) {
        player.onGround = false;
        player.floorY = p.y - 2.9;
        player.vel?.set?.(0, 0, 0);
      }
      if (jumpPressed || this.progress >= 0.96) {
        this.jumpPlayer({ player, camera: cam, waypoint, soundEffects, combatFeed });
      }
      return;
    }

    if (!Number.isFinite(dt) || dt <= 0) return;

    cam.getWorldDirection(_fwd);
    const pitch = _fwd.y;
    _fwd.y = 0;
    if (_fwd.lengthSq() < 1e-6) _fwd.set(this.path.dir.x, 0, this.path.dir.z);
    _fwd.normalize();
    _right.crossVectors(_fwd, _up).normalize();

    const ix = (input?.right ? 1 : 0) - (input?.left ? 1 : 0) + (input?.moveX || 0);
    const iz = (input?.forward ? 1 : 0) - (input?.back ? 1 : 0) + (input?.moveY || 0);
    const wantsJetpack = !!(input?.jetpack || input?.sprint);
    const lim = Math.max(4, (bounds || this.path.bounds) - 2);
    const eye = typeof player?.eyeNow === 'function' ? player.eyeNow() : (player?.eyeHeight || 1.7);
    const radius = player?.radius || 0.5;
    // Substep so direct coarse-dt calls cannot tunnel horizontally through thin walls.
    const steps = Math.max(1, Math.ceil(dt / 0.025));
    const subDt = dt / steps;

    for (let s = 0; s < steps; s++) {
      this.playerAirTime += subDt;
      let wx = _fwd.x * iz + _right.x * ix;
      let wz = _fwd.z * iz + _right.z * ix;
      const wLen = Math.hypot(wx, wz);

      const isChute = this.playerPhase === 'parachute';
      const diveFactor = !isChute && iz > 0.15 && pitch < -0.15
        ? clamp((-pitch - 0.15) / 0.6, 0, 1)
        : 0;
      if (!isChute && diveFactor > 0) {
        this.glideSpeed = Math.min(BR_DROP.diveHorizBonus, this.glideSpeed + diveFactor * 16 * subDt);
      } else {
        this.glideSpeed = Math.max(0, this.glideSpeed - (isChute ? 3.2 : 5.5) * subDt);
      }

      const canJetpack = wantsJetpack && this.jetpackFuel > 0.02;
      if (canJetpack) {
        this.jetpackFuel = Math.max(0, this.jetpackFuel - BR_DROP.jetpackBurnRate * subDt);
        this.jetpackActive = true;
      } else {
        this.jetpackFuel = Math.min(1, this.jetpackFuel + BR_DROP.jetpackRegenRate * subDt);
        this.jetpackActive = false;
      }
      if (this.jetpackActive && !this.prevJetpackActive) {
        soundEffects?.tone?.(135, 0.18, 'sawtooth', 0.035, 240);
      }
      this.prevJetpackActive = this.jetpackActive;

      let horizSpeed = (isChute ? BR_DROP.glideHoriz : BR_DROP.freefallHoriz) + this.glideSpeed;
      if (isChute && iz < -0.25 && wLen > 1e-4) {
        horizSpeed *= 0.55; // Airbrake for precision rooftop landings
      }
      if (this.jetpackActive) {
        horizSpeed += BR_DROP.jetpackHorizBonus * (isChute ? 0.8 : 1.0);
        if (wLen <= 1e-4) {
          wx = _fwd.x;
          wz = _fwd.z;
        }
      }

      if (wLen > 1e-4) {
        wx /= wLen;
        wz /= wLen;
        if (!this.jetpackActive) horizSpeed *= Math.min(1, wLen);
      } else if (this.jetpackActive) {
        wx = _fwd.x;
        wz = _fwd.z;
      } else if (isChute && waypoint && Number.isFinite(waypoint.x) && Number.isFinite(waypoint.z)) {
        const tx = waypoint.x - cam.position.x;
        const tz = waypoint.z - cam.position.z;
        const td = Math.hypot(tx, tz);
        if (td > 3) {
          wx = tx / td;
          wz = tz / td;
          horizSpeed *= 0.55;
        }
      }
      this.currentSpeed = horizSpeed;
      this.bankRoll += (clamp(-ix * 0.28, -0.35, 0.35) - this.bankRoll) * Math.min(1, subDt * 9);

      const prevFeetY = cam.position.y - eye;
      let sink = (isChute ? BR_DROP.glideSink : BR_DROP.freefallSink) + diveFactor * BR_DROP.diveSinkBonus;
      if (this.jetpackActive) {
        sink = isChute ? 2.1 : Math.max(3.5, sink - BR_DROP.jetpackLift);
      }
      const ny = cam.position.y - sink * subDt;
      const rawFeetY = ny - eye;

      let nx = clamp(cam.position.x + wx * horizSpeed * subDt, -lim, lim);
      let nz = clamp(cam.position.z + wz * horizSpeed * subDt, -lim, lim);
      let groundY = landingSurfaceAt(nx, nz, prevFeetY, colliders);

      if (rawFeetY > groundY + BR_DROP.landTolerance) {
        [nx, nz] = resolveCircleBoxes(nx, nz, radius, colliders, Math.max(0, rawFeetY), 0.1, eye + 0.25);
        nx = clamp(nx, -lim, lim);
        nz = clamp(nz, -lim, lim);
        groundY = landingSurfaceAt(nx, nz, prevFeetY, colliders);
      }

      if (this.playerPhase === 'freefall' && (
        rawFeetY - groundY <= BR_DROP.autoChuteHeight
        || (s === 0 && jumpPressed && this.playerAirTime >= BR_DROP.minChuteDelay)
      )) {
        this.openParachute({ soundEffects, combatFeed });
      }

      if (rawFeetY <= groundY + BR_DROP.landTolerance) {
        if (groundY === 0) {
          [nx, nz] = resolveCircleBoxes(nx, nz, radius, colliders, 0, 0.1, eye + 0.25);
          nx = clamp(nx, -lim, lim);
          nz = clamp(nz, -lim, lim);
          groundY = landingSurfaceAt(nx, nz, prevFeetY, colliders);
        }
        this.playerPhase = 'landed';
        this.jetpackActive = false;
        this.prevJetpackActive = false;
        this.bankRoll = 0;
        cam.position.set(nx, groundY + eye, nz);
        if (player) {
          player.floorY = groundY;
          player.launchFloor = groundY;
          player.onGround = true;
          player.vel?.set?.(0, 0, 0);
          player.airborneUpdate = null;
        }
        if (this.playerChute) this.playerChute.visible = false;
        if (this.playerGlider) this.playerGlider.visible = false;
        onLanded?.();
        return;
      }

      cam.position.set(nx, ny, nz);
      if (player) {
        player.floorY = groundY;
        player.onGround = false;
        player.vel?.set?.(wx * horizSpeed, -sink, wz * horizSpeed);
      }
      if (this.playerChute) {
        this.playerChute.visible = this.playerPhase === 'parachute';
        if (this.playerChute.visible) {
          this.playerChute.position.set(nx, ny + 2.85, nz);
          this.playerChute.rotation.y = cam.rotation.y;
          this.playerChute.rotation.z = this.bankRoll * 0.45;
        }
      }
      if (this.playerGlider) {
        const thirdPersonVisible = this.fppThirdPerson !== false;
        this.playerGlider.visible = thirdPersonVisible;
        this.playerGlider.position.set(nx, ny - 0.55, nz);
        this.playerGlider.rotation.set(diveFactor * 0.32, cam.rotation.y, this.bankRoll);
        if (this.playerGlider.userData.pack) {
          this.playerGlider.userData.pack.visible = thirdPersonVisible;
        }
        if (this.playerGlider.userData.wings) {
          this.playerGlider.userData.wings.visible = thirdPersonVisible;
          this.playerGlider.userData.wings.scale.x = this.playerPhase === 'parachute' ? 0.34 : 1;
        }
        for (const flame of this.playerGlider.userData.flames || []) {
          flame.visible = thirdPersonVisible && this.jetpackActive;
          if (flame.visible) flame.scale.y = 0.85 + Math.sin(this.clock * 42) * 0.22;
        }
      }
    }
  }

  stepBots(dt, { colliders = [], bounds = 120, waypoint = null } = {}) {
    if (!this.active || !this.path || !Number.isFinite(dt) || dt <= 0) return;
    const plane = planePositionAt(this.path, this.progress);
    const lim = Math.max(4, (bounds || this.path.bounds) - 2);
    const steps = Math.max(1, Math.ceil(dt / 0.025));
    const subDt = dt / steps;
    let anyAirborne = false;

    for (const [bot, drop] of this.botDrops) {
      if (!bot || !bot.alive) {
        if (bot?.brChute) bot.brChute.visible = false;
        continue;
      }
      if (drop.phase === 'landed') continue;
      anyAirborne = true;

      if (drop.phase === 'aboard') {
        drop.pos.x = plane.x;
        drop.pos.y = plane.y;
        drop.pos.z = plane.z;
        bot.group.position.set(plane.x, plane.y, plane.z);
        bot.group.visible = false;
        const playerJumpedReady = drop.jumpAfterPlayerAt !== null && this.clock >= drop.jumpAfterPlayerAt;
        const shouldJump = this.progress >= 1 || playerJumpedReady || (this.progress >= drop.jumpAt && (!drop.followPlayer || this.playerPhase !== 'aboard'));
        if (shouldJump) {
          drop.phase = 'freefall';
          drop.airTime = 0;
          bot.brDropPhase = 'freefall';
          bot.group.visible = true;
          if (drop.followPlayer && waypoint && Number.isFinite(waypoint.x) && Number.isFinite(waypoint.z)) {
            drop.target = {
              x: clamp(waypoint.x + drop.offset.x, -lim, lim),
              z: clamp(waypoint.z + drop.offset.z, -lim, lim),
            };
          }
        }
        continue;
      }

      const radius = bot.radius || 0.45;
      for (let s = 0; s < steps && drop.phase !== 'landed'; s++) {
        drop.airTime += subDt;
        const dx = drop.target.x - drop.pos.x;
        const dz = drop.target.z - drop.pos.z;
        const dist = Math.hypot(dx, dz);
        const isChute = drop.phase === 'parachute';
        const maxH = isChute ? BR_DROP.glideHoriz : BR_DROP.freefallHoriz;
        const stepH = dist > 0.2 ? Math.min(dist, maxH * subDt) : 0;
        const prevFeetY = drop.pos.y;
        const sink = isChute ? BR_DROP.glideSink : BR_DROP.freefallSink;
        const rawFeetY = prevFeetY - sink * subDt;

        let nx = drop.pos.x;
        let nz = drop.pos.z;
        if (stepH > 0) {
          nx = clamp(nx + (dx / dist) * stepH, -lim, lim);
          nz = clamp(nz + (dz / dist) * stepH, -lim, lim);
          bot.group.rotation.y = Math.atan2(dx, dz);
        }

        let groundY = landingSurfaceAt(nx, nz, prevFeetY, colliders);
        if (rawFeetY > groundY + BR_DROP.landTolerance) {
          [nx, nz] = resolveCircleBoxes(nx, nz, radius, colliders, Math.max(0, rawFeetY), 0.1, 2.0);
          nx = clamp(nx, -lim, lim);
          nz = clamp(nz, -lim, lim);
          groundY = landingSurfaceAt(nx, nz, prevFeetY, colliders);
        }

        drop.pos.x = nx;
        drop.pos.z = nz;
        drop.pos.y = rawFeetY;

        if (drop.phase === 'freefall' && drop.pos.y - groundY <= BR_DROP.autoChuteHeight) {
          drop.phase = 'parachute';
          bot.brDropPhase = 'parachute';
          if (bot.brChute) bot.brChute.visible = true;
        }

        if (drop.pos.y <= groundY + BR_DROP.landTolerance) {
          if (groundY === 0) {
            [nx, nz] = resolveCircleBoxes(nx, nz, radius, colliders, 0, 0.1, 2.0);
            nx = clamp(nx, -lim, lim);
            nz = clamp(nz, -lim, lim);
            groundY = landingSurfaceAt(nx, nz, prevFeetY, colliders);
          }
          drop.pos.x = nx;
          drop.pos.z = nz;
          drop.pos.y = groundY;
          drop.phase = 'landed';
          bot.brDropPhase = 'landed';
          bot.brAirborne = false;
          bot.floorY = groundY;
          bot.goal = null;
          bot.group.position.set(nx, groundY, nz);
          bot.group.visible = true;
          if (bot.brChute) bot.brChute.visible = false;
          break;
        }

        bot.group.position.set(drop.pos.x, drop.pos.y, drop.pos.z);
      }
    }

    if (!anyAirborne && this.playerPhase === 'landed' && this.progress >= 1) {
      this.active = false;
      if (this.planeMesh) this.planeMesh.visible = false;
    }
  }

  queueAirAction() {
    if (this.active && (this.playerPhase === 'aboard' || this.playerPhase === 'freefall')) {
      this.pendingActionPhase = this.playerPhase;
    }
  }

  update(dt, opts = {}) {
    if (!this.active || !this.path || !Number.isFinite(dt) || dt <= 0) return;
    this.clock += dt;
    this.progress = clamp(this.progress + (this.path.speed * dt) / this.path.length, 0, 1);

    const actionHeld = !!opts.actionHeld;
    const actionPressed = (actionHeld && !this.prevActionInput) || this.pendingActionPhase === this.playerPhase;
    this.pendingActionPhase = null;
    this.prevActionInput = actionHeld;
    if (actionPressed) {
      if (this.playerPhase === 'aboard') {
        this.jumpPlayer(opts);
      } else if (this.playerPhase === 'freefall' && this.playerAirTime >= BR_DROP.minChuteDelay) {
        this.openParachute(opts);
      }
    }

    if (this.playerPhase === 'aboard' && this.progress >= 0.96) {
      this.jumpPlayer(opts);
    }

    if (this.planeMesh) {
      const p = planePositionAt(this.path, this.progress);
      this.planeMesh.visible = this.progress < 1 || this.playerPhase === 'aboard';
      this.planeMesh.position.set(p.x, p.y, p.z);
      this.planeMesh.rotation.y = p.heading;
      for (const prop of this.planeMesh.userData.props || []) {
        prop.rotation.z += dt * 36;
      }
    }

    this.stepBots(dt, opts);
  }

  snapshot(camera = null, colliders = []) {
    if (!this.active || !this.path) return null;
    const plane = planePositionAt(this.path, this.progress);
    let altitudeLeft = 0;
    if (camera?.position && this.playerPhase !== 'landed') {
      const feetY = camera.position.y - 1.7;
      const g = landingSurfaceAt(camera.position.x, camera.position.z, feetY, colliders);
      altitudeLeft = Math.max(0, Math.round(feetY - g));
    }
    return {
      active: this.active,
      progress: this.progress,
      plane,
      start: this.path.start,
      end: this.path.end,
      heading: this.path.heading,
      phase: this.playerPhase,
      playerPhase: this.playerPhase,
      altitude: altitudeLeft,
      planeAltitude: Math.round(this.path.altitude),
      altitudeLeft,
      jetpackFuel: Math.round(this.jetpackFuel * 100),
      jetpackActive: this.jetpackActive,
      glideKmh: Math.round(this.currentSpeed * 3.6),
    };
  }
}
