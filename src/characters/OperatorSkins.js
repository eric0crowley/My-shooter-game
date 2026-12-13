import * as THREE from 'three';
import { OPERATOR_PARTS } from './CharacterOptimizer.js';
import { skinFxState } from '../progression/WeaponSkins.js';
import { hasCatalog, getCatalog, getItem, lookOf, migrateId, isVisible, isShowable } from './CharacterCatalog.js';

// v1.1 — operator skins with rarity tiers (roadmap §6.3).
//
// The UAL soldier is merged into 3 draw calls at load time (CharacterOptimizer);
// every vertex keeps a `partId` (1-based index into OPERATOR_PARTS). A skin is
// only a set of uniforms on one shared shader program:
//   * a per-part palette (common / rare: recolour),
//   * a procedural camo on selected parts, evaluated in bind-pose space so it
//     sticks to the cloth while animating (rare+),
//   * extra gear (plate carrier, respirator, backpack, pads, visor) as ONE
//     extra skinned mesh bound to the same skeleton (epic+),
//   * per-part emissive glow, a wrist kill counter and a lobby pose (legendary),
//   * animated energy camo + lobby entry effect (mythic).
// Team colour (enemy red / ally blue) goes on the `accent` part (armband).
// Everything is original/procedural: no textures were added.

export const OPERATOR_KEY = 'rof-operator-v1';
export const TEAM_COLORS = { enemy: 0xc8382c, ally: 0x2f7df0 };
// mask = the soldier's own authored camo mask (fabric texture: 3 grey levels) recoloured.
const CAMO = { none: 0, woodland: 1, digital: 2, tiger: 3, splinter: 4, energy: 5, mask: 6 };
const P = Object.fromEntries(OPERATOR_PARTS.map((n, i) => [n, i + 1]));
const CLOTH = ['fabric', 'nylon', 'helmet'];

/**
 * pal: part → hex (sRGB). camo: { type, colors:[a,b,c], scale, parts }.
 * gear: list of GEAR keys. glow: part → [hex, intensity]. pattern/colors: menu swatch (MainMenu.SKIN_SWATCH).
 */
export const OPERATOR_SKINS = [
  { id: 'op-ranger', name: 'رنجر', rarity: 'common', pal: {}, pattern: 'none', colors: [0x5c6346, 0x3a3f2c, 0x23261b] },
  { id: 'op-desert', name: 'صحرا', rarity: 'common', pal: { fabric: 0x9c8462, nylon: 0x7d6a4c, helmet: 0x8a7656, boot: 0x6b5235, glove: 0x4a3d2c }, pattern: 'fade', colors: [0xb39b74, 0x8a7352, 0x5e4b33] },
  { id: 'op-urban', name: 'شهری', rarity: 'common', pal: { fabric: 0x55585c, nylon: 0x2c2e31, helmet: 0x3b3e42, boot: 0x1d1e20, glove: 0x1a1b1d }, pattern: 'fade', colors: [0x6a6e73, 0x3d4044, 0x1e2022] },
  { id: 'op-forest', name: 'جنگلی', rarity: 'rare', pal: { nylon: 0x4a4f33, boot: 0x3b2f22 },
    camo: { type: 'mask', colors: [0x6b7445, 0x434a2c, 0x2a2419], scale: 3.2, parts: CLOTH }, pattern: 'camo', colors: [0x6b7445, 0x434a2c, 0x2a2419] },
  { id: 'op-arctic', name: 'قطبی', rarity: 'rare', pal: { nylon: 0xb9bec2, glove: 0x6e7378, boot: 0x5b5f63 },
    camo: { type: 'digital', colors: [0xd9dde0, 0xa7adb2, 0x6f767c], scale: 3, parts: CLOTH }, pattern: 'digital', colors: [0xd9dde0, 0xa7adb2, 0x6f767c] },
  { id: 'op-digidesert', name: 'دیجیتال صحرا', rarity: 'rare', pal: { nylon: 0x8f7a58, boot: 0x5e4a33, glove: 0x4f412f },
    camo: { type: 'digital', colors: [0xb7a07a, 0x8a7352, 0x5c4a35], scale: 3.6, parts: CLOTH }, pattern: 'digital', colors: [0xb7a07a, 0x8a7352, 0x5c4a35] },
  { id: 'op-tiger', name: 'ببری', rarity: 'rare', pal: { nylon: 0x2f3524 },
    camo: { type: 'tiger', colors: [0x6b7a46, 0x3f4a2a, 0x15170f], scale: 4, parts: CLOTH }, pattern: 'stripes', colors: [0x6b7a46, 0x3f4a2a, 0x15170f] },
  { id: 'op-navy', name: 'نیروی دریایی', rarity: 'rare', pal: { nylon: 0x1f2b3d, glove: 0x151a22, boot: 0x14171c },
    camo: { type: 'digital', colors: [0x3d5675, 0x26364d, 0x15202e], scale: 3.4, parts: CLOTH }, pattern: 'digital', colors: [0x3d5675, 0x26364d, 0x15202e] },
  { id: 'op-ghost', name: 'شبح', rarity: 'epic', pal: { fabric: 0x2a2c2f, nylon: 0x1c1d1f, helmet: 0x232527, mask: 0x111213, glove: 0x121314, boot: 0x141516 },
    camo: { type: 'splinter', colors: [0x3a3d41, 0x25272a, 0x151617], scale: 2.6, parts: ['fabric', 'helmet'] },
    gear: ['plates', 'respirator', 'pads', 'kneepads'], pattern: 'splinter', colors: [0x3a3d41, 0x25272a, 0x151617] },
  { id: 'op-raider', name: 'یورشگر', rarity: 'epic', pal: { fabric: 0x5a3a2a, nylon: 0x3d2a20, helmet: 0x4a3226, boot: 0x2a1d16 },
    camo: { type: 'mask', colors: [0x7a5038, 0x4a3022, 0x221712], scale: 2.8, parts: ['fabric'] },
    gear: ['plates', 'backpack', 'pads'], pattern: 'camo', colors: [0x6e4631, 0x40291d, 0x1e1410] },
  { id: 'op-sandstorm', name: 'طوفان شن', rarity: 'epic', pal: { nylon: 0x8a7656, boot: 0x5a4632, mask: 0x6f5f47 },
    camo: { type: 'splinter', colors: [0xc2a77c, 0x93795a, 0x6a553d], scale: 3, parts: CLOTH },
    gear: ['respirator', 'backpack', 'kneepads'], pattern: 'splinter', colors: [0xc2a77c, 0x93795a, 0x6a553d] },
  { id: 'op-sentinel', name: 'نگهبان', rarity: 'legendary', pal: { fabric: 0x24282d, nylon: 0x171a1e, helmet: 0x1d2024, glove: 0x101214, boot: 0x111316, metal: 0x3a3f46 },
    camo: { type: 'splinter', colors: [0x30353b, 0x1f2328, 0x121417], scale: 2.4, parts: ['fabric'] },
    gear: ['plates', 'visor', 'pads', 'kneepads', 'backpack'], glow: { lens: [0xffa640, 1.4], accent: [0xffa640, .6] },
    killCounter: true, lobbyIdle: 'Idle_FoldArms_Loop', pattern: 'carbon', colors: [0x30353b, 0x1f2328, 0xffa640] },
  { id: 'op-viper', name: 'افعی', rarity: 'legendary', pal: { nylon: 0x1d2416, glove: 0x0f120c, boot: 0x14170f, metal: 0x2b3322 },
    camo: { type: 'tiger', colors: [0x4f6b2a, 0x22301a, 0x0b0d08], scale: 4.4, parts: CLOTH },
    gear: ['respirator', 'plates', 'pads'], glow: { metal: [0x7dff4a, 1.1], lens: [0x7dff4a, 1.4] },
    killCounter: true, lobbyIdle: 'Idle_FoldArms_Loop', pattern: 'scales', colors: [0x4f6b2a, 0x22301a, 0x7dff4a] },
  { id: 'op-phoenix', name: 'ققنوس', rarity: 'mythic', pal: { fabric: 0x1a1412, nylon: 0x120e0c, helmet: 0x2a1f12, glove: 0x0e0b0a, boot: 0x100c0a, metal: 0xc89a3a, accent: 0xd8a53e },
    camo: { type: 'energy', colors: [0x1d1512, 0x120d0b, 0xff6a1a], scale: 3, parts: ['fabric', 'nylon'] },
    gear: ['plates', 'visor', 'pads', 'kneepads'], glow: { lens: [0xff7a1a, 1.8], accent: [0xff8a2a, 1.4], metal: [0xffb040, .8] },
    killCounter: true, lobbyIdle: 'Idle_FoldArms_Loop', entryFx: 0xff7a1a, pulse: true, pattern: 'temper', colors: [0x2a1810, 0x120d0b, 0xff6a1a] },
  { id: 'op-nebula', name: 'سحابی', rarity: 'mythic', pal: { fabric: 0x12142a, nylon: 0x0c0d1c, helmet: 0x181a36, glove: 0x0a0b16, boot: 0x0b0c18, metal: 0x5a4aa8 },
    camo: { type: 'energy', colors: [0x161a3a, 0x0b0c1c, 0x38d8ff], scale: 3.4, parts: ['fabric', 'nylon', 'helmet'] },
    gear: ['plates', 'visor', 'pads', 'backpack'], glow: { lens: [0x38d8ff, 1.8], accent: [0xb04aff, 1.2], metal: [0x7a5aff, .7] },
    killCounter: true, lobbyIdle: 'Idle_FoldArms_Loop', entryFx: 0x38d8ff, pulse: true, pattern: 'nebula', colors: [0x161a3a, 0x0b0c1c, 0x38d8ff] },
  // v1.6.1: full character models from Sketchfab (CC BY 4.0) — see OperatorModels.js / CREDITS.md.
  // The model itself is the outfit (no procedural gear on top).
  { id: 'op-commando', name: 'کماندو', rarity: 'epic', body: 'ksk', pal: {}, pattern: 'fade', colors: [0x5a5f3a, 0x3b3d26, 0x2a2618] },
  { id: 'op-jungle', name: 'جنگل‌بان', rarity: 'epic', body: 'jungle', pal: {}, pattern: 'fade', colors: [0x6b6a42, 0x46482c, 0x2d2c1c] },
];
export const DEFAULT_OPERATOR = 'op-ranger';
const procSkin = (id) => OPERATOR_SKINS.find(s => s.id === id) || null;
const descCache = new Map();
/**
 * v1.8: ids are catalogue items (operators.json). The returned descriptor carries the
 * procedural placeholder's look fields (palette, camo, gear, glow, lobby pose) under the
 * item's own id/name/rarity, plus `body` (GLB path) / `bodyMap` for real team models.
 * Legacy op-* ids still resolve (to their catalogue item when one lists them).
 */
export function getOperatorSkin(id) {
  if (hasCatalog()) {
    // catalogue item → its descriptor; a raw procedural look id (op-*) → that look as is
    // (saved v1.7 choices are migrated in loadOperator, not here); anything else → default
    let itemId = getItem(id) ? id : (id && procSkin(id) ? null : defaultOperatorId());
    if (itemId && !(isVisible(getItem(itemId)) && lookOf(itemId))) itemId = defaultOperatorId();
    if (itemId) {
      const item = getItem(itemId), look = lookOf(itemId);
      if (item && look && isVisible(item)) {
        const key = `${itemId}|${look.look}|${look.body}|${look.map}`;
        if (!descCache.has(key)) {
          const base = procSkin(look.look) || OPERATOR_SKINS[0];
          descCache.set(key, { ...base, id: item.id, name: item.name, rarity: item.rarity, body: look.body || undefined, bodyMap: look.map || undefined,
            bodyShading: look.shading, placeholder: !look.real, look: base.id, item });
        }
        return descCache.get(key);
      }
    }
  }
  return procSkin(id) || OPERATOR_SKINS[0];
}
/** The free starting operator ("soldier") or the legacy default. */
export function defaultOperatorId() {
  if (!hasCatalog()) return DEFAULT_OPERATOR;
  const c = getCatalog();
  const free = c.operators.find(o => o.unlock === 'default' && isShowable(o));
  return free ? free.id : (c.operators.find(isShowable)?.id || DEFAULT_OPERATOR);
}

export function loadOperator(storage) {
  try { const d = JSON.parse(storage?.getItem(OPERATOR_KEY) || '{}'); const skin = getOperatorSkin(hasCatalog() ? migrateId(d.skin) || d.skin : d.skin); return { skin: hasCatalog() && getCatalog().testVisualsOnly && skin.item?.status === 'pending' ? defaultOperatorId() : skin.id }; }
  catch { return { skin: getOperatorSkin(defaultOperatorId()).id }; }
}
export function saveOperator(storage, data) {
  try { storage?.setItem(OPERATOR_KEY, JSON.stringify({ skin: getOperatorSkin(hasCatalog() ? migrateId(data?.skin) || data?.skin : data?.skin).id })); return true; } catch { return false; }
}

// A fixed stride of seven gets stuck on a seven-item pool. Keep the old
// ordering when possible, but choose a coprime stride for any catalogue size.
export function botPoolIndex(index, length) {
  if (!Number.isInteger(length) || length <= 0) return -1;
  const gcd = (a, b) => b ? gcd(b, a % b) : a;
  let stride = 7; while (gcd(stride, length) !== 1) stride++;
  return ((((index | 0) * stride + 3) % length) + length) % length;
}

/** The visual-review build cannot use the legacy lightweight bot appearance. */
export function useDetailedBotModels(lightweight) {
  return (hasCatalog() && getCatalog().testVisualsOnly) || !lightweight;
}

const ENEMY_OPERATOR_MIX = [
  'trooper', 'heavy', 'trooper', 'trooper', 'trooper',
  'sniper', 'trooper', 'trooper', 'trooper', 'trooper',
];

/** Deterministic bot look: variety without randomness per frame. Harder bots wear higher tiers. */
export function botOperatorSkin(index, difficulty = 'normal') {
  if (hasCatalog() && getCatalog().testVisualsOnly) {
    if (getItem('trooper')?.status === 'ready' && getItem('heavy')?.status === 'ready' && getItem('sniper')?.status === 'ready') {
      const slot = (((index | 0) % ENEMY_OPERATOR_MIX.length) + ENEMY_OPERATOR_MIX.length) % ENEMY_OPERATOR_MIX.length;
      return ENEMY_OPERATOR_MIX[slot];
    }
    if (getItem('soldier')?.status === 'ready') return 'soldier';
  }
  const tiers = difficulty === 'hard' ? ['epic', 'legendary'] : difficulty === 'easy' ? ['common', 'rare'] : ['common', 'rare', 'epic'];
  if (hasCatalog()) {
    // bots never wear mythic, review or GLB-body looks (draw-call budget on phones)
    const pool = getCatalog().items.filter(it => isShowable(it) && tiers.includes(it.rarity)).filter(it => { const l = lookOf(it.id); return l && !l.body; });
    if (pool.length) return pool[botPoolIndex(index, pool.length)].id;
  }
  const pool = OPERATOR_SKINS.filter(s => !s.body).filter(s => difficulty === 'hard' ? ['rare', 'epic'].includes(s.rarity)
    : difficulty === 'easy' ? ['common', 'rare'].includes(s.rarity) : ['common', 'rare'].includes(s.rarity));
  return pool[botPoolIndex(index, pool.length)].id;
}

// ---- shader ---------------------------------------------------------------
const N = OPERATOR_PARTS.length + 1; // slot 0 = "no part" (keep baked colour)
const GLSL_COMMON = /* glsl */`
varying float vOpPart; varying vec3 vOpPos;
uniform vec4 opPal[${N}]; uniform vec4 opGlow[${N}]; uniform float opMask[${N}];
uniform vec3 opCamoA; uniform vec3 opCamoB; uniform vec3 opCamoC; uniform float opCamoType; uniform float opCamoScale;
uniform float opTime; uniform float opPulse;
float opH(vec3 p){ return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
float opN(vec3 p){ vec3 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(mix(opH(i),opH(i+vec3(1,0,0)),f.x), mix(opH(i+vec3(0,1,0)),opH(i+vec3(1,1,0)),f.x), f.y),
             mix(mix(opH(i+vec3(0,0,1)),opH(i+vec3(1,0,1)),f.x), mix(opH(i+vec3(0,1,1)),opH(i+vec3(1,1,1)),f.x), f.y), f.z); }
float opF(vec3 p){ return opN(p)*.55 + opN(p*2.07+3.1)*.3 + opN(p*4.3+7.7)*.15; }
// returns colour; em = emissive amount (energy camo only)
vec3 opCamo(vec3 p, out float em){
  em = 0.;
  vec3 q = p * opCamoScale;
  if (opCamoType < 1.5) { // woodland: soft-edged blobs
    float n = opF(q + opF(q*.7)*.8), m = opF(q*1.3 + 17.3);
    vec3 c = mix(opCamoA, opCamoB, smoothstep(.47, .51, n));
    return mix(c, opCamoC, smoothstep(.55, .59, m));
  }
  if (opCamoType < 2.5) { // digital: same blobs, quantised to 2.5 cm pixels
    vec3 d = floor(q * 4.) / 4.;
    float n = opF(d), m = opF(d*1.4 + 9.1);
    vec3 c = mix(opCamoA, opCamoB, step(.5, n));
    return mix(c, opCamoC, step(.58, m));
  }
  if (opCamoType < 3.5) { // tiger: horizontal broken stripes
    float w = sin(q.y * 5. + opF(q*1.1) * 5.5 + q.x * .8);
    float n = opF(q*2.3);
    vec3 c = mix(opCamoA, opCamoB, smoothstep(.1, .3, w * (.6 + n)));
    return mix(c, opCamoC, smoothstep(.62, .7, w * .5 + n * .6));
  }
  if (opCamoType > 5.5) { // mask fallback on untextured parts (helmet): woodland
    float n = opF(q + opF(q*.7)*.8), m = opF(q*1.3 + 17.3);
    vec3 c = mix(opCamoA, opCamoB, smoothstep(.47, .51, n));
    return mix(c, opCamoC, smoothstep(.55, .59, m));
  }
  if (opCamoType < 4.5) { // splinter: angular shards on a sheared lattice
    vec3 s = floor(vec3(q.x + q.y * .6, q.y * 1.4 - q.z * .5, q.z + q.x * .4) * 1.6);
    float n = opH(s), m = opH(s + 13.7);
    vec3 c = mix(opCamoA, opCamoB, step(.45, n));
    return mix(c, opCamoC, step(.72, m));
  }
  // energy (mythic): dark base with flowing veins that glow
  float t = opTime * .35;
  float n = opF(q * .9 + vec3(0., t, 0.));
  float vein = 1. - smoothstep(.0, .05, abs(n - .5));
  float spark = smoothstep(.82, .9, opF(q * 2.6 - vec3(0., t * 2., 0.)));
  vec3 c = mix(opCamoA, opCamoB, smoothstep(.35, .65, opF(q*.6 + 5.)));
  em = vein * (.7 + .3 * sin(opTime * 2.4)) + spark * .5;
  return mix(c, opCamoC, clamp(vein, 0., 1.));
}
`;

const cache = new Map();
const lin = (hex) => new THREE.Color().setHex(hex & 0xffffff, THREE.SRGBColorSpace); // → working (linear)

export function skinUniformValues(skin, { team = null, quality = 'medium' } = {}) {
  const pal = Array.from({ length: N }, () => new THREE.Vector4(1, 1, 1, 0));
  const glow = Array.from({ length: N }, () => new THREE.Vector4(0, 0, 0, 0));
  const mask = new Array(N).fill(0);
  for (const [part, hex] of Object.entries(skin.pal || {})) if (P[part]) { const c = lin(hex); pal[P[part]].set(c.r, c.g, c.b, 1); }
  const camo = skin.camo;
  const camoOn = !!camo && quality !== 'low';
  if (camo) for (const part of camo.parts || []) if (P[part]) {
    if (camoOn) mask[P[part]] = 1;
    else { // low tier: flat average of the camo colours (no per-pixel noise)
      const [a, b, c] = camo.colors.map(lin); const avg = a.clone().multiplyScalar(.5).add(b.clone().multiplyScalar(.35)).add(c.clone().multiplyScalar(.15));
      pal[P[part]].set(avg.r, avg.g, avg.b, 1);
    }
  }
  for (const [part, [hex, k]] of Object.entries(skin.glow || {})) if (P[part]) { const c = lin(hex); glow[P[part]].set(c.r, c.g, c.b, k); }
  if (team && TEAM_COLORS[team] !== undefined) { const c = lin(TEAM_COLORS[team]); pal[P.accent].set(c.r, c.g, c.b, 1); glow[P.accent].w = Math.max(glow[P.accent].w, .25); glow[P.accent].set(c.r, c.g, c.b, glow[P.accent].w); }
  const [ca, cb, cc] = (camo?.colors || [0, 0, 0]).map(lin);
  return { pal, glow, mask, camoOn, camoType: CAMO[camo?.type] || 0, camoScale: camo?.scale || 3, ca, cb, cc };
}

/** Skin variant of a (merged) soldier material. Cached per base material + skin + team + quality. */
export function operatorMaterial(base, skinId, { team = null, quality = 'medium' } = {}) {
  const skin = getOperatorSkin(skinId);
  const key = `${base.uuid}|${skin.id}|${team || '-'}|${quality === 'low' ? 'low' : 'hi'}`;
  if (cache.has(key)) return cache.get(key);
  const v = skinUniformValues(skin, { team, quality });
  const m = base.clone();
  m.name = `${base.name}|op:${skin.id}`;
  m.userData.operatorSkin = skin.id;
  const fx = skinFxState;
  const uniforms = {
    opPal: { value: v.pal }, opGlow: { value: v.glow }, opMask: { value: v.mask },
    opCamoA: { value: v.ca }, opCamoB: { value: v.cb }, opCamoC: { value: v.cc },
    opCamoType: { value: v.camoType }, opCamoScale: { value: v.camoScale },
    opTime: { get value() { return fx().time; } }, opPulse: { value: skin.pulse ? 1 : 0 },
  };
  Object.defineProperty(m, 'opUniforms', { value: uniforms });
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float partId;\nvarying float vOpPart; varying vec3 vOpPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvOpPart = partId; vOpPos = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + GLSL_COMMON)
      .replace('#include <color_fragment>', /* glsl */`
        int opI = int(vOpPart + .5);
        float opEm = 0.;
        vec3 opC = vec3(1.);
        #if defined( USE_COLOR ) || defined( USE_COLOR_ALPHA )
          opC = vColor.rgb;
        #endif
        if (opI > 0 && opI < ${N}) {
          vec4 pal = opPal[opI];
          opC = mix(opC, pal.rgb, pal.a);
          #ifdef OP_CAMO
          if (opMask[opI] > .5) {
            float lv = diffuseColor.g; // authored mask levels (linear): .41 / .66 / .97; 1.0 = untextured
            if (opCamoType > 5.5 && lv < .99) {
              opC = mix(opCamoC, opCamoB, smoothstep(.5, .56, lv));
              opC = mix(opC, opCamoA, smoothstep(.78, .86, lv));
            } else opC = opCamo(vOpPos, opEm);
            diffuseColor.rgb = vec3(1.); // the camo replaces the texture (no double pattern)
          }
          #endif
        }
        diffuseColor.rgb *= opC;`)
      .replace('#include <emissivemap_fragment>', /* glsl */`#include <emissivemap_fragment>
        if (opI > 0 && opI < ${N}) {
          vec4 g = opGlow[opI];
          float beat = opPulse > .5 ? .7 + .3 * sin(opTime * 3.1) : 1.;
          totalEmissiveRadiance += g.rgb * g.w * beat;
          #ifdef OP_CAMO
          if (opMask[opI] > .5) totalEmissiveRadiance += opCamoC * opEm * 1.6;
          #endif
        }`);
  };
  if (v.camoOn) m.defines = { ...(m.defines || {}), OP_CAMO: '' };
  m.customProgramCacheKey = () => `rof-operator${v.camoOn ? '-camo' : ''}`;
  m.needsUpdate = true;
  cache.set(key, m);
  return m;
}

// ---- gear -------------------------------------------------------------------
const _m = new THREE.Matrix4();
/** Bind-pose position (mesh space) of every bone, by name. */
export function bindBonePositions(mesh) {
  const out = {};
  const inv = mesh.bindMatrixInverse;
  mesh.skeleton.bones.forEach((b, i) => {
    _m.copy(mesh.skeleton.boneInverses[i]).invert().premultiply(inv);
    out[b.name] = { index: i, pos: new THREE.Vector3().setFromMatrixPosition(_m) };
  });
  return out;
}

/** Body frame from bone positions: up (pelvis→head), right (l→r shoulder), fwd (facing). */
export function bodyFrame(bones) {
  const g = (n) => bones[n]?.pos;
  const up = g('Head').clone().sub(g('pelvis')).normalize();
  const right = g('upperarm_r').clone().sub(g('upperarm_l'));
  right.addScaledVector(up, -right.dot(up)).normalize();
  const fwd = new THREE.Vector3().crossVectors(up, right).normalize();
  return { up, right, fwd };
}

/** Furthest body-surface extent along `dir` from a point, using vertices in a slab around it. */
function surface(geometry, origin, dir, frame, { slab = .06, lateral = .09 } = {}) {
  const pos = geometry.attributes.position; const v = new THREE.Vector3(); let best = null;
  for (let i = 0; i < pos.count; i += 2) {
    v.fromBufferAttribute(pos, i).sub(origin);
    if (Math.abs(v.dot(frame.up)) > slab) continue;
    const side = v.dot(frame.right), along = v.dot(dir);
    if (Math.abs(side) > lateral && dir !== frame.right) continue;
    if (best === null || along > best) best = along;
  }
  return best ?? .12;
}

// Each piece: anchor bone, builder(frame, ctx) → [{ geo, part }]
const GEAR = {
  plates: ({ f, b, sf }) => {
    // plates sit flush on the vest (centre = surface + half depth − 1 cm embed) so nothing floats when the spine twists
    const chest = b('spine_03'), front = sf(chest, f.fwd, { lateral: .1 }) + .012, back = sf(chest, f.fwd.clone().negate(), { lateral: .1 }) + .01;
    const out = [
      box(.3, .3, .045, chest.clone().addScaledVector(f.fwd, front).addScaledVector(f.up, -.05), f, 'nylon'),
      box(.3, .32, .04, chest.clone().addScaledVector(f.fwd, -back).addScaledVector(f.up, -.04), f, 'nylon'),
    ];
    for (let k = -1; k <= 1; k++) out.push(box(.08, .09, .04, chest.clone().addScaledVector(f.fwd, front + .035).addScaledVector(f.up, -.14).addScaledVector(f.right, k * .09), f, 'strap'));
    out.push(box(.18, .04, .012, chest.clone().addScaledVector(f.fwd, front + .025).addScaledVector(f.up, .05), f, 'accent'));
    return out.map(o => ({ ...o, bone: 'spine_02', bone2: 'spine_03' }));
  },
  backpack: ({ f, b, sf }) => {
    const chest = b('spine_02'), back = sf(chest, f.fwd.clone().negate(), { lateral: .1 }) + .045;
    const blend = { bone: 'spine_02', bone2: 'spine_03' }; // weights follow height so the pack bends with the back
    return [
      { ...box(.26, .32, .1, chest.clone().addScaledVector(f.fwd, -back).addScaledVector(f.up, .06), f, 'nylon'), ...blend },
      { ...box(.22, .06, .09, chest.clone().addScaledVector(f.fwd, -back).addScaledVector(f.up, .24), f, 'strap'), ...blend },
      { ...cyl(.03, .24, chest.clone().addScaledVector(f.fwd, -back - .005).addScaledVector(f.right, .155).addScaledVector(f.up, .04), f, 'metal'), ...blend },
    ];
  },
  respirator: ({ f, b, sf }) => {
    const head = b('Head').clone().addScaledVector(f.up, .03), face = sf(head, f.fwd, { slab: .03, lateral: .04 }) + .015;
    const c = head.clone().addScaledVector(f.fwd, face).addScaledVector(f.up, -.025);
    return [
      { ...box(.1, .08, .06, c, f, 'mask'), bone: 'Head' },
      { ...cyl(.032, .05, c.clone().addScaledVector(f.right, .065).addScaledVector(f.up, -.02).addScaledVector(f.fwd, .01), f, 'metal', 'fwd'), bone: 'Head' },
      { ...cyl(.032, .05, c.clone().addScaledVector(f.right, -.065).addScaledVector(f.up, -.02).addScaledVector(f.fwd, .01), f, 'metal', 'fwd'), bone: 'Head' },
    ];
  },
  visor: ({ f, b, sf }) => {
    const head = b('Head').clone().addScaledVector(f.up, .09), face = sf(head.clone().addScaledVector(f.up, -.05), f.fwd, { slab: .025, lateral: .05 }) + .004;
    return [{ ...box(.15, .035, .016, head.clone().addScaledVector(f.fwd, face), f, 'lens'), bone: 'Head' }];
  },
  pads: ({ f, b }) => ['l', 'r'].map(s => ({
    ...box(.13, .05, .15, b(`upperarm_${s}`).clone().addScaledVector(f.up, .05).addScaledVector(f.right, s === 'r' ? .05 : -.05), f, 'hard'), bone: `upperarm_${s}` })),
  kneepads: ({ f, b, sf }) => ['l', 'r'].map(s => {
    const knee = b(`calf_${s}`); const front = sf(knee, f.fwd, { slab: .04, lateral: .06 }) + .006;
    return { ...box(.09, .1, .03, knee.clone().addScaledVector(f.fwd, front), f, 'hard'), bone: `calf_${s}` };
  }),
};

function orient(geo, center, f, axis = 'up') {
  // primitives are built along +Y (cylinders) / axis-aligned (boxes): map to body frame
  const basis = new THREE.Matrix4();
  if (axis === 'fwd') basis.makeBasis(f.right, f.fwd, f.up.clone().negate());
  else basis.makeBasis(f.right, f.up, f.fwd);
  geo.applyMatrix4(basis); geo.translate(center.x, center.y, center.z);
  return geo;
}
function box(w, h, d, c, f, part) { return { geo: orient(new THREE.BoxGeometry(w, h, d), c, f), part }; }
function cyl(r, h, c, f, part, axis = 'up') { return { geo: orient(new THREE.CylinderGeometry(r, r, h, 10, 1), c, f, axis), part }; }

/** One skinned gear mesh for `keys`, rigidly bound to anchor bones of `mesh`'s skeleton. */
export function buildGear(mesh, keys) {
  const bones = bindBonePositions(mesh);
  for (const n of ['Head', 'pelvis', 'upperarm_r', 'upperarm_l', 'spine_02', 'spine_03', 'calf_l', 'calf_r']) if (!bones[n]) return null;
  const f = bodyFrame(bones);
  const b = (n) => bones[n].pos;
  const sf = (o, dir, opts) => surface(mesh.geometry, o, dir, f, opts);
  const pieces = keys.flatMap(k => GEAR[k] ? GEAR[k]({ f, b, sf }) : []);
  if (!pieces.length) return null;
  const geos = pieces.map(({ geo, part, bone, bone2 }) => {
    const g = geo.index ? geo.toNonIndexed() : geo; const n = g.attributes.position.count;
    const si = new Uint16Array(n * 4), sw = new Float32Array(n * 4), pid = new Float32Array(n), col = new Float32Array(n * 3);
    const lo = bones[bone], hi = bone2 && bones[bone2], q = new THREE.Vector3();
    const span = hi ? hi.pos.clone().sub(lo.pos).dot(f.up) : 0;
    for (let i = 0; i < n; i++) {
      si[i * 4] = lo.index; sw[i * 4] = 1;
      if (hi && span > 1e-3) { // linear blend lo→hi along the body's up axis (rigid outside the span)
        const t = THREE.MathUtils.clamp(q.fromBufferAttribute(g.attributes.position, i).sub(lo.pos).dot(f.up) / span, 0, 1);
        sw[i * 4] = 1 - t; si[i * 4 + 1] = hi.index; sw[i * 4 + 1] = t;
      }
      pid[i] = P[part] || 0; col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = .08;
    }
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
    g.setAttribute('partId', new THREE.Float32BufferAttribute(pid, 1));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    return g;
  });
  const merged = mergeSimple(geos);
  const gear = new THREE.SkinnedMesh(merged, GEAR_BASE);
  gear.name = 'operator-gear';
  gear.castShadow = false; gear.frustumCulled = false; gear.raycast = () => {};
  gear.userData.sharedOperatorAsset = false;
  gear.position.copy(mesh.position); gear.quaternion.copy(mesh.quaternion); gear.scale.copy(mesh.scale);
  gear.bindMode = mesh.bindMode;
  gear.bind(mesh.skeleton, mesh.bindMatrix);
  return gear;
}
const GEAR_BASE = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .72, metalness: .15, name: 'operator-gear' });

function mergeSimple(geos) {
  const names = ['position', 'normal', 'uv', 'skinIndex', 'skinWeight', 'partId', 'color'];
  const total = geos.reduce((s, g) => s + g.attributes.position.count, 0);
  const out = new THREE.BufferGeometry();
  for (const name of names) {
    const first = geos[0].attributes[name]; const size = first.itemSize;
    const arr = new first.array.constructor(total * size); let o = 0;
    for (const g of geos) { arr.set(g.attributes[name].array, o); o += g.attributes[name].array.length; }
    out.setAttribute(name, new THREE.BufferAttribute(arr, size));
  }
  out.computeBoundingSphere();
  return out;
}

/**
 * Dress a cloned soldier model. opts: { team, quality: 'low'|'medium'|'high', gear: bool }.
 * Returns { skin, gear } (gear mesh or null). Safe to call again with another skin.
 */
export function applyOperatorSkin(model, skinId, { team = null, quality = 'medium', gear = true } = {}) {
  const skin = getOperatorSkin(skinId);
  let main = null;
  model.traverse((o) => {
    if (!o.isSkinnedMesh || o.name === 'operator-gear' || !o.geometry.attributes.partId) return;
    if (!o.userData.opBase) o.userData.opBase = o.material;
    const base = o.userData.opBase;
    o.material = Array.isArray(base) ? base.map(m => operatorMaterial(m, skin.id, { team, quality })) : operatorMaterial(base, skin.id, { team, quality });
    if (!main) main = o;
  });
  const old = model.getObjectByName('operator-gear');
  if (old) { old.parent.remove(old); old.geometry.dispose(); }
  let gearMesh = null;
  if (main && gear && skin.gear?.length) {
    gearMesh = buildGear(main, skin.gear);
    if (gearMesh) { gearMesh.material = operatorMaterial(GEAR_BASE, skin.id, { team, quality }); main.parent.add(gearMesh); }
  }
  model.userData.operatorSkin = skin.id;
  return { skin, gear: gearMesh, ok: !!main };
}

/** First-person arm tint (sleeve/glove) for a skin: a soft multiply toward the cloth colour. */
export function armTint(skinId) {
  const s = getOperatorSkin(skinId);
  const hex = s.camo?.colors?.[0] ?? s.pal?.fabric;
  if (hex === undefined) return null;
  const c = new THREE.Color().setHex(hex, THREE.SRGBColorSpace);
  const l = Math.max(c.r, c.g, c.b, 1e-3);
  return new THREE.Color(1, 1, 1).lerp(c.multiplyScalar(.85 / l), .55);
}
