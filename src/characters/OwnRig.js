// v1.8 — operators that keep their OWN skeleton (catalogue `rig: "own"`), e.g. the Immortal.
//
// Re-skinning a character onto the UAL soldier stretches its limbs to the soldier's proportions
// and loses deformation quality. Instead the body keeps its skeleton, its exact skin weights and
// its own animation packs (tools/character-bake.mjs + tools/character-clips.mjs). It rides as a
// "puppet" inside a RiggedActor: the actor's UAL skeleton still exists (hidden) for the gun socket
// fallback and hit boxes, and every actor state (idle, move, sprint, slide…) maps to a puppet clip.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkeleton } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { ClipPoseLayer } from './RifleRig.js';
import { buildLods, LOD_TABLE } from './CharacterOptimizer.js';
import { MeshoptSimplifier } from 'meshoptimizer/simplifier';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { applyCameraDitherToRoot } from '../render/CameraDither.js';

// Evaluate in the hips parent's space, independent of world translation, scale
// or camera tilt. Only visit the short leg chains, not the whole skeleton.
const footPoint = new THREE.Vector3();
const groundedStates = new Set(['idle','aim','shoot','reload','walk','move','sprint','runBack','strafe','crouchIdle','crouchMove']);
function ankleY(foot, parent) {
  footPoint.set(0,0,0);
  for (let bone=foot; bone && bone!==parent; bone=bone.parent) {
    footPoint.multiply(bone.scale).applyQuaternion(bone.quaternion).add(bone.position);
  }
  return footPoint.y;
}

// Actor/PlayerBody state → clip id in the operator's packs (catalogue `body_clips` overrides).
export const OWN_BODY_CLIPS = {
  idle: 'idle', aim: 'idle', shoot: 'idle', reload: 'idle',
  walk: 'walk', move: 'jog', sprint: 'sprint', runBack: 'runBack', strafe: 'strafe',
  crouchIdle: 'crouchWalk', crouchMove: 'crouchWalk', jump: 'jump', runJump: 'runJump', slide: 'slide', roll: 'roll',
  hit: 'hit', hitHead: 'hitHead', hitBig: 'hitBig', death: 'death',
};
// States whose clip is held on one frame instead of looping (no dedicated clip in the pack).
export const OWN_HOLD = { crouchIdle: .25 };
// One-shot clips (never loop). `jump` loops smoothly while airborne so long drops never freeze.
export const OWN_ONCE = new Set(['slide', 'roll', 'hit', 'hitHead', 'hitBig', 'land', 'throw', 'melee', 'death', 'death2', 'death3', 'death4', 'attack']);

const _zwModelW = new THREE.Quaternion();
const _zwParentW = new THREE.Quaternion();
const _zwToLocal = new THREE.Quaternion();
const _zwToLocalInv = new THREE.Quaternion();
const _zwDelta = new THREE.Quaternion();
const _zwLocalDelta = new THREE.Quaternion();
const _zwEuler = new THREE.Euler(0, 0, 0, 'YXZ');

const ZOMBIE_POSE_PROFILES = Object.freeze({
  zombie_walker: { hunch: 0.24, spine1: 0.15, headTilt: 0.24, headNod: 0.14, armPitch: -1.24, forePitch: -0.38, sway: 0.14, freq: 3.1 },
  zombie_screamer: { hunch: 0.34, spine1: 0.20, headTilt: -0.28, headNod: 0.22, armPitch: -1.36, forePitch: -0.28, sway: 0.22, freq: 5.4 },
  zombie_mutant: { hunch: 0.28, spine1: 0.18, headTilt: 0.18, headNod: 0.18, armPitch: -0.96, forePitch: -0.48, sway: 0.18, freq: 2.6 },
  zombie_spitter: { hunch: 0.28, spine1: 0.16, headTilt: 0.36, headNod: -0.10, armPitch: -1.08, forePitch: -0.68, sway: 0.12, freq: 3.6 },
  zombie_tank: { hunch: 0.22, spine1: 0.15, headTilt: -0.15, headNod: 0.16, armPitch: -0.86, forePitch: -0.45, sway: 0.16, freq: 2.2 },
});

const cache = new Map();
const createGltfLoader = () => new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
// The soldier's many texture skins use the same body. Parse its base GLB once,
// then clone skeleton nodes while sharing immutable geometry/embedded images.
// Other operators keep their existing loading path unchanged.
const soldierModelCache = new Map();
function loadSoldierBase(loader, file) {
  if (!soldierModelCache.has(file)) {
    const p = loader.loadAsync(file);
    p.catch(() => soldierModelCache.delete(file));
    soldierModelCache.set(file, p);
  }
  return soldierModelCache.get(file);
}
/**
 * Load (once) an own-rig operator: { scene, clips: Map(id → AnimationClip), item }.
 * item: catalogue operator/skin item (model, modelHi, clips{pack: path}, shading).
 * detail 'hi' uses the lobby model when there is one.
 */
export function loadOwnRig(item, url = (p) => p, { detail = 'game', packs = ['core'] } = {}) {
  const file = (detail === 'hi' && item.modelHi) || item.model;
  const packFiles = packs.map(p => item.clips?.[p]).filter(Boolean);
  const texturePaths = item.type === 'texture' ? item.textures || {} : {};
  const key = JSON.stringify([item.id, file, packFiles, item.shading, Object.entries(texturePaths).sort()]);
  if (!cache.has(key)) {
    const loader = createGltfLoader();
    const isSoldier = item.operatorId === 'soldier';
    const model = isSoldier ? loadSoldierBase(loader, url(file)) : loader.loadAsync(url(file));
    const p = Promise.all([model, loadOwnRigTextures(texturePaths, url), ...packFiles.map(f => loadPack(loader, url(f)))]).then(async ([gltf, textures, ...pcks]) => {
      const clips = new Map();
      for (const pk of pcks) for (const c of pk) clips.set(c.name, c);
      const scene = isSoldier ? cloneSkeleton(gltf.scene) : gltf.scene;
      const lodMeshes = [];
      if (['trooper', 'heavy', 'sniper', 'walker', 'screamer', 'mutant', 'spitter', 'tank', 'kaveh'].includes(item.operatorId || item.id)) {
        scene.traverse((o) => { if (o.isSkinnedMesh && o.geometry?.index && o.geometry.index.count > 30000) lodMeshes.push(o.geometry); });
      }
      if (lodMeshes.length) {
        await MeshoptSimplifier.ready;
        for (const geometry of new Set(lodMeshes)) if (!LOD_TABLE.has(geometry)) buildLods(geometry);
      }
      scene.traverse((o) => {
        if (!o.isMesh) return;
        const material = m => applyOwnRigTextureMaps(bodyMaterial(m, item.shading), textures, item.shading);
        o.material = Array.isArray(o.material) ? o.material.map(material) : material(o.material);
        o.castShadow = true; o.frustumCulled = false; o.raycast = () => {};
        o.userData.sharedOperatorAsset = true;
      });
      return { scene, clips, item };
    });
    p.catch(() => cache.delete(key));
    cache.set(key, p);
  }
  return cache.get(key);
}
const packCache = new Map();
function loadPack(loader, file) {
  if (!packCache.has(file)) {
    const p = loader.loadAsync(file).then(g => g.animations);
    p.catch(() => packCache.delete(file));
    packCache.set(file, p);
  }
  return packCache.get(file);
}
/** Extra clip pack (e.g. 'lobby' emotes) for an already-loaded own-rig operator. */
export function loadOwnRigPack(item, pack, url = (p) => p) {
  const f = item.clips?.[pack];
  return f ? loadPack(createGltfLoader(), url(f)) : Promise.resolve([]);
}

// Texture skins reuse the operator's own rig and UVs. glTF textures are not
// flipped; color/emissive maps are sRGB, material-data maps remain linear.
export async function loadOwnRigTextures(paths = {}, url = p => p, loader = new THREE.TextureLoader()) {
  const keys = ['map', 'normalMap', 'roughnessMap', 'emissiveMap'];
  const entries = await Promise.all(keys.filter(k => paths[k]).map(async k => {
    const texture = await loader.loadAsync(url(paths[k]));
    texture.flipY = false;
    texture.colorSpace = (k === 'map' || k === 'emissiveMap') ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    texture.needsUpdate = true;
    return [k, texture];
  }));
  return Object.fromEntries(entries);
}

/** Apply overrides without changing a material shared with another appearance. */
export function applyOwnRigTextureMaps(material, textures = {}, shading = 'baked') {
  if (!material || !Object.keys(textures).length) return material;
  const m = material.clone();
  for (const k of ['map', 'normalMap', 'roughnessMap', 'emissiveMap']) if (textures[k] && k in m) m[k] = textures[k];
  // The baked shader emits the same atlas; leaving the original there mixes two skins.
  if (textures.map && !textures.emissiveMap && shading !== 'standard' && shading !== 'unlit' && 'emissiveMap' in m) m.emissiveMap = textures.map;
  if (textures.emissiveMap && m.emissive?.getHex() === 0) m.emissive.set(0xffffff);
  m.needsUpdate = true;
  return m;
}

/** Scans/AI models carry baked lighting: keep some of it as emission so the game light doesn't double-darken. */
export function bodyMaterial(m, shading = 'baked') {
  if (!m) return m;
  if (shading === 'unlit') return Object.assign(new THREE.MeshBasicMaterial({ map: m.map }), { name: m.name });
  const s = new THREE.MeshStandardMaterial({ map: m.map, roughness: .78, metalness: 0, envMapIntensity: .55, name: m.name });
  if (shading !== 'standard' && m.map) { s.emissiveMap = m.map; s.emissive = new THREE.Color(0xffffff); s.emissiveIntensity = .32; s.color.setScalar(.82); }
  else if (m.emissiveMap) { s.emissiveMap = m.emissiveMap; s.emissive = new THREE.Color(0xffffff); s.emissiveIntensity = 1.15; }
  return s;
}

/** A live instance: own skeleton clone + mixer + state machine mirroring the actor's. */
export class OwnRigPuppet {
  constructor(asset, { bodyClips = null, speeds = null } = {}) {
    this.asset = asset; this.item = asset.item;
    this.model = cloneSkeleton(asset.scene);
    this.model.name = 'own-rig-body';
    this.model.traverse(o => { if (o.isMesh) { o.frustumCulled = false; o.raycast = () => {}; } });
    applyCameraDitherToRoot(this.model);
    this.mixer = new THREE.AnimationMixer(this.model);
    this.map = { ...OWN_BODY_CLIPS, ...(bodyClips || this.item.bodyClips || {}) };
    this.speeds = speeds || this.item.clipSpeeds || {};
    this.actions = new Map();
    this.current = null; this.currentKey = null;
    // Rifle hold (third person): the upper body of the operator's rifle clips over its own leg clips —
    // `rifleIdle` standing/walking, `rifleRun` jogging (mocap, retargeted by tools/retarget-clip.mjs).
    this.holds = {};
    for (const [k, id] of Object.entries({ idle: 'rifleIdle', run: 'rifleRun', ...(this.item.holdClips || {}) })) {
      const c = asset.clips.get(id); if (c) this.holds[k] = new ClipPoseLayer(c, this.model);
    }
    this.hold = this.holds.idle || null; // the default layer (tests / callers that only need one)
    this.holdKey = 'idle'; this.holdTarget = 0; this.holdRate = 1; this.holdWeight = 0;
    this.zombieProfile = ZOMBIE_POSE_PROFILES[this.item?.id] || null;
    this.zombieTime = Math.random() * 6.28;
    this.zombieAttackTimer = 0;
    this.zombieAttackDur = 0.60;
    this.zombieAttackHand = 1;
    this.zombiePoseWeight = this.zombieProfile ? 1 : 0;
    this.zombieBones = this.zombieProfile ? {
      Spine: this.model.getObjectByName('Spine'),
      Spine1: this.model.getObjectByName('Spine1'),
      Spine2: this.model.getObjectByName('Spine2'),
      Neck: this.model.getObjectByName('Neck'),
      Head: this.model.getObjectByName('Head'),
      LeftArm: this.model.getObjectByName('LeftArm'),
      LeftForeArm: this.model.getObjectByName('LeftForeArm'),
      RightArm: this.model.getObjectByName('RightArm'),
      RightForeArm: this.model.getObjectByName('RightForeArm'),
    } : null;

    // Ground-contact & root-travel calibration when a shared clip pack (immortal/soldier)
    // drives an OwnRig skeleton with different bind-pose pelvis/foot proportions.
    this.hipsBone = this.model.getObjectByName('Hips') || null;
    this.bindHipsPos = this.hipsBone ? this.hipsBone.position.clone() : null;
    this.clipRefHipsPos = null;
    this.hipsYAdjust = 0;
    const idleClip = asset.clips.get(this.map.idle || 'idle');
    if (this.hipsBone && idleClip) {
      const posTrack = idleClip.tracks?.find((t) => t.name === 'Hips.position');
      if (posTrack && posTrack.values?.length >= 3) {
        this.clipRefHipsPos = new THREE.Vector3(posTrack.values[0], posTrack.values[1], posTrack.values[2]);
      }
      const lFoot = this.model.getObjectByName('LeftFoot');
      const rFoot = this.model.getObjectByName('RightFoot');
      if (lFoot && rFoot) {
        this.model.updateMatrixWorld(true);
        const _lf = new THREE.Vector3();
        const _rf = new THREE.Vector3();
        lFoot.getWorldPosition(_lf);
        rFoot.getWorldPosition(_rf);
        const bindFootY = Math.min(_lf.y, _rf.y);
        const parent = this.hipsBone.parent;
        this.contact = {lFoot,rFoot,parent, floor:Math.min(ankleY(lFoot,parent),ankleY(rFoot,parent))};
        const savedBones = [];
        this.model.traverse((o) => {
          if (o.isBone) savedBones.push([o, o.position.clone(), o.quaternion.clone()]);
        });
        const tmpMixer = new THREE.AnimationMixer(this.model);
        const tmpAction = tmpMixer.clipAction(idleClip);
        tmpAction.play();
        tmpMixer.update(0.05);
        this.model.updateMatrixWorld(true);
        lFoot.getWorldPosition(_lf);
        rFoot.getWorldPosition(_rf);
        const idleFootY = Math.min(_lf.y, _rf.y);
        const rawAdjust = bindFootY - idleFootY;
        this.hipsYAdjust = Math.abs(rawAdjust) > 0.008 ? THREE.MathUtils.clamp(rawAdjust, -0.14, 0.14) : 0;
        tmpAction.stop();
        tmpMixer.stopAllAction();
        tmpMixer.uncacheRoot(this.model);
        for (const [b, p, q] of savedBones) {
          b.position.copy(p);
          b.quaternion.copy(q);
        }
        this.model.updateMatrixWorld(true);
      }
    }
  }
  action(id) {
    if (!this.actions.get(id)) { const c = this.asset.clips.get(id); if (!c) return null; this.actions.set(id, this.mixer.clipAction(c)); }
    return this.actions.get(id);
  }
  addClips(clips) { for (const c of clips) if (!this.asset.clips.has(c.name)) this.asset.clips.set(c.name, c); }
  has(key) { return !!this.action(this.map[key] || key); }
  /** Play the clip for an actor state (or a raw clip id, e.g. an emote). */
  play(key, loop = true, fade = .18) {
    if (this.zombieProfile && key === 'attack') {
      this.zombieAttackTimer = this.zombieAttackDur;
      this.zombieAttackHand *= -1;
      const baseId = this.map[this.restKey || 'move'] || this.map.move || 'walk';
      const baseAction = this.action(baseId);
      if (baseAction && this.current !== baseAction) {
        if (this.current) this.current.fadeOut(fade);
        baseAction.reset(); baseAction.enabled = true;
        baseAction.setLoop(THREE.LoopRepeat, Infinity);
        baseAction.timeScale = 1;
        baseAction.fadeIn(fade).play();
        this.current = baseAction;
      }
      this.currentKey = 'attack';
      return true;
    }
    let id = this.map[key] || key;
    if (key === 'death') {
      const deaths = ['death', 'death2', 'death3', 'death4'].filter((c) => this.asset.clips.has(c));
      if (deaths.length) id = deaths[Math.floor(Math.random() * deaths.length)];
    }
    const a = this.action(id);
    if (!a) return false;
    if (a === this.current && this.currentKey === key) return true;
    if (this.current && this.current !== a) this.current.fadeOut(fade);
    a.reset(); a.enabled = true;
    const once = !loop || OWN_ONCE.has(key);
    a.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, once ? 1 : Infinity);
    a.clampWhenFinished = once;
    a.timeScale = 1;
    if (OWN_HOLD[key] != null) { a.time = OWN_HOLD[key] * a.getClip().duration; a.timeScale = 0; }
    a.fadeIn(fade).play();
    this.current = a; this.currentKey = key;
    return true;
  }
  /** Ground speed (m/s) → playback rate, from the clip's measured root speed. */
  setRate(key, groundSpeed, fallback = 1) {
    if (!this.current || this.currentKey !== key || OWN_HOLD[key] != null) return;
    if (key === 'jump' || key === 'runJump' || key === 'slide') { this.current.timeScale = 1; return; }
    const ref = this.speeds[this.map[key] || key];
    this.current.timeScale = ref && groundSpeed != null ? THREE.MathUtils.clamp(groundSpeed / ref, .35, 2.2) * Math.sign(fallback || 1) : fallback;
  }
  /** Emote/dance: plays a clip id and ignores mirrored actor states until it ends (or release()). Returns its length. */
  emote(id, { loop = false, fade = .3 } = {}) {
    const a = this.action(id);
    if (!a) return 0;
    this.locked = false;
    this.play(id, loop, fade);
    this.locked = true; this.emoteId = id;
    this.emoteLeft = loop ? Infinity : Math.max(.1, a.getClip().duration - fade);
    return a.getClip().duration;
  }
  release(fade = .3) {
    if (!this.locked) return;
    this.locked = false; this.emoteId = null;
    this.play(this.restKey || 'idle', true, fade);
  }
  duration(key) { const a = this.action(this.map[key] || key); return a ? a.getClip().duration : 0; }
  update(dt) {
    if (this.locked && (this.emoteLeft -= dt) <= 0) this.release(.35);
    // PropertyMixer skips unchanged tracks. Restore its raw pose before
    // sampling so additive corrections never become the next frame's input.
    if (!this.layerBones) {
      const bones = new Set(Object.values(this.zombieBones || {}).filter(Boolean));
      for (const hold of Object.values(this.holds)) {
        for (const {bone} of hold.tracks) bones.add(bone);
      }
      this.layerBones = Array.from(bones, bone => ({bone, raw: bone.quaternion.clone()}));
      this.rawHips = this.hipsBone?.position.clone();
    } else {
      if (this.rawHips) this.hipsBone.position.copy(this.rawHips);
      for (const {bone,raw} of this.layerBones) bone.quaternion.copy(raw);
    }
    this.mixer.update(dt);
    if (this.rawHips) this.rawHips.copy(this.hipsBone.position);
    for (const {bone,raw} of this.layerBones) raw.copy(bone.quaternion);
    this.normalizeHipsGrounding();
    if (this.contact && !this.locked && groundedStates.has(this.currentKey)) {
      const {lFoot,rFoot,parent,floor} = this.contact;
      const low = Math.min(ankleY(lFoot,parent),ankleY(rFoot,parent));
      // Allow ankle roll; only lift a penetrating stance. Never clamp airtime.
      this.hipsBone.position.y += THREE.MathUtils.clamp(floor - low - .018, 0, .10);
    }
    if (this.zombieProfile && this.zombieBones) {
      this.applyZombiePose(dt);
    }
    const k = 1 - Math.exp(-8 * dt);
    let total = 0;
    for (const [key, layer] of Object.entries(this.holds)) {
      const active = key === this.holdKey || (key === 'idle' && !this.holds[this.holdKey]);
      const target = this.locked || !active ? 0 : this.holdTarget;
      const w = layer.weight + (target - layer.weight) * k;
      layer.apply(dt, w, key === 'idle' ? 1 : this.holdRate); // the idle breathes in real time; the run follows the feet
      total = Math.max(total, w);
    }
    this.holdWeight = total;
  }
  normalizeHipsGrounding() {
    if (!this.hipsBone || !this.bindHipsPos) return;
    if (this.hipsYAdjust !== 0) {
      this.hipsBone.position.y += this.hipsYAdjust;
    }
    if (this.clipRefHipsPos) {
      const isDead = this.currentKey === 'death' || this.currentKey === 'death2' || this.currentKey === 'death3' || this.currentKey === 'death4';
      const dx = this.hipsBone.position.x - this.clipRefHipsPos.x;
      const dz = this.hipsBone.position.z - this.clipRefHipsPos.z;
      if (isDead) {
        const horiz = Math.hypot(dx, dz);
        if (horiz > 0.42) {
          const s = 0.42 / horiz;
          this.hipsBone.position.x = this.clipRefHipsPos.x + dx * s;
          this.hipsBone.position.z = this.clipRefHipsPos.z + dz * s;
        }
      } else if (!this.locked && this.currentKey !== 'roll' && this.currentKey !== 'slide') {
        // Keep shared-pack locomotion & crouchWalk centered over the collider capsule.
        this.hipsBone.position.x = this.clipRefHipsPos.x + THREE.MathUtils.clamp(dx, -0.07, 0.07);
        this.hipsBone.position.z = this.clipRefHipsPos.z + THREE.MathUtils.clamp(dz, -0.09, 0.09);
      }
    }
  }
  rotateZombieBone(bone, rx, ry, rz) {
    if (!bone || !bone.parent) return;
    this.model.getWorldQuaternion(_zwModelW);
    bone.parent.getWorldQuaternion(_zwParentW);
    _zwEuler.set(rx, ry, rz, 'YXZ');
    _zwDelta.setFromEuler(_zwEuler);
    _zwToLocal.copy(_zwParentW).invert().multiply(_zwModelW);
    _zwToLocalInv.copy(_zwToLocal).invert();
    _zwLocalDelta.copy(_zwToLocal).multiply(_zwDelta).multiply(_zwToLocalInv);
    bone.quaternion.premultiply(_zwLocalDelta);
    bone.updateMatrixWorld(true);
  }
  applyZombiePose(dt) {
    const p = this.zombieProfile;
    const isDead = this.currentKey === 'death' || this.currentKey === 'death2' || this.currentKey === 'death3' || this.currentKey === 'death4';
    const targetWeight = isDead ? 0 : 1;
    const step = Math.min(1, Math.max(0, dt) * 10);
    this.zombiePoseWeight += (targetWeight - this.zombiePoseWeight) * step;
    if (this.zombiePoseWeight < 0.01) return;

    this.zombieTime += Math.max(0, dt) * p.freq;
    if (this.zombieAttackTimer > 0) {
      this.zombieAttackTimer = Math.max(0, this.zombieAttackTimer - Math.max(0, dt));
    }
    const atkT = this.zombieAttackTimer > 0 ? 1 - this.zombieAttackTimer / this.zombieAttackDur : 0;
    const slash = atkT > 0 ? Math.sin(atkT * Math.PI) : 0;
    const windup = atkT > 0 && atkT < 0.35 ? Math.sin((atkT / 0.35) * Math.PI * 0.5) : 0;
    const w = this.zombiePoseWeight;
    const t = this.zombieTime;
    const lurch = Math.sin(t);
    const twitch = Math.sin(t * 2.3) * 0.5 + Math.cos(t * 1.1) * 0.5;
    const moving = this.currentKey === 'move' || this.currentKey === 'sprint' || this.currentKey === 'attack';
    const moveMul = moving ? 1 : 0.42;
    const isSprint = this.currentKey === 'sprint';
    const hunchMul = isSprint ? 0.36 : 1.0;

    this.model.updateMatrixWorld(true);
    const b = this.zombieBones;
    this.rotateZombieBone(b.Spine, (p.hunch * hunchMul + slash * 0.22) * w, lurch * 0.06 * moveMul * w, lurch * p.sway * 0.55 * moveMul * w);
    this.rotateZombieBone(b.Spine1, (p.spine1 * hunchMul + slash * 0.14) * w, 0, Math.cos(t) * p.sway * 0.45 * moveMul * w);
    this.rotateZombieBone(b.Head, (p.headNod * hunchMul - slash * 0.16) * w, twitch * 0.16 * w, (p.headTilt + twitch * 0.12) * w);

    const hand = this.zombieAttackHand;
    const rSlash = hand > 0 ? (-0.75 * slash + 0.55 * windup) : (-0.35 * slash);
    const lSlash = hand < 0 ? (-0.75 * slash + 0.55 * windup) : (-0.35 * slash);
    const armScale = isSprint ? 0.72 : 1.0;
    this.rotateZombieBone(
      b.LeftArm,
      (p.armPitch * armScale + Math.sin(t + 0.4) * 0.16 * moveMul + lSlash) * w,
      (0.14 + Math.cos(t) * 0.10) * w,
      (-0.10 - slash * 0.14 * hand) * w,
    );
    this.rotateZombieBone(b.LeftForeArm, (p.forePitch - slash * 0.32) * w, -0.24 * w, 0);
    this.rotateZombieBone(
      b.RightArm,
      (p.armPitch * armScale * 0.94 - Math.sin(t) * 0.16 * moveMul + rSlash) * w,
      (-0.14 - Math.cos(t) * 0.10) * w,
      (0.10 + slash * 0.14 * hand) * w,
    );
    this.rotateZombieBone(b.RightForeArm, (p.forePitch * 1.05 - slash * 0.32) * w, 0.24 * w, 0);
  }
  dispose() { this.mixer.stopAllAction(); this.mixer.uncacheRoot(this.model); this.model.parent?.remove(this.model); }
}
