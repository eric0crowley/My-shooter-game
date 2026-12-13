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

// Actor/PlayerBody state → clip id in the operator's packs (catalogue `body_clips` overrides).
export const OWN_BODY_CLIPS = {
  idle: 'idle', aim: 'idle', shoot: 'idle', reload: 'idle',
  walk: 'walk', move: 'jog', sprint: 'sprint', runBack: 'runBack', strafe: 'strafe',
  crouchIdle: 'crouchWalk', crouchMove: 'crouchWalk', jump: 'jump', runJump: 'runJump', slide: 'slide', roll: 'roll',
  hit: 'hit', hitHead: 'hitHead', death: 'death',
};
// States whose clip is held on one frame instead of looping (no dedicated clip in the pack).
export const OWN_HOLD = { crouchIdle: .25 };
// One-shot clips (never loop). `jump` loops smoothly while airborne so long drops never freeze.
export const OWN_ONCE = new Set(['slide', 'roll', 'hit', 'hitHead', 'death', 'attack']);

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
  }
  action(id) {
    if (!this.actions.get(id)) { const c = this.asset.clips.get(id); if (!c) return null; this.actions.set(id, this.mixer.clipAction(c)); }
    return this.actions.get(id);
  }
  addClips(clips) { for (const c of clips) if (!this.asset.clips.has(c.name)) this.asset.clips.set(c.name, c); }
  has(key) { return !!this.action(this.map[key] || key); }
  /** Play the clip for an actor state (or a raw clip id, e.g. an emote). */
  play(key, loop = true, fade = .18) {
    const id = this.map[key] || key;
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
    this.mixer.update(dt);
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
  dispose() { this.mixer.stopAllAction(); this.mixer.uncacheRoot(this.model); this.model.parent?.remove(this.model); }
}
