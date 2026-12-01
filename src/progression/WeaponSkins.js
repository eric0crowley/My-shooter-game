import * as THREE from 'three';
import { getSkin, getWear } from './Loadout.js';
import { bakeEdgeWear } from '../player/WeaponFeel.js';

// Procedural weapon skins (v0.6). The pattern is evaluated in object space
// with a triplanar blend, so it works on every weapon model regardless of its
// UVs. On top of the pattern:
//  * edge wear — paint chips off convex edges to bare steel (per-vertex
//    convexity `aWear`, baked once per geometry; idea from Claude-of-Duty's
//    masks.js and counter-strike-in-browser's addEdgeWear, both MIT),
//  * cavity grime and low-frequency dirt that grow with the wear level,
//  * flat-face scuffs / scratches for the worn grades,
//  * a pattern seed (0–999) that shifts the pattern, like a paint index,
//  * a fresnel sheen for epic / legendary finishes.
//  v0.7: six rarity tiers (common → mythic), six more patterns (circuit,
//  nebula, temper, splinter, flake, scales), animated patterns driven by a
//  shared time uniform, and "reactive" mythic finishes whose glow grows with
//  the player's kill streak (idea from CoD reactive / dynamic mastery camos —
//  re-created from scratch, no game textures).
const PATTERN_IDS = { none: 0, camo: 1, stripes: 2, web: 3, grid: 4, metal: 5, digital: 6, carbon: 7, damascus: 8, fade: 9,
  circuit: 10, nebula: 11, temper: 12, splinter: 13, flake: 14, scales: 15 };
const RARITY_SHEEN = { common: 0, rare: .08, epic: .35, legendary: .8, mythic: 1 };
// Shared by every skin material: one write per frame updates them all.
const SKIN_TIME = { value: 0 };
const SKIN_REACT = { value: 0 };
/** Advance animated skins; `react` 0..1 (kill streak) powers reactive finishes. */
export function updateSkinFx(dt, react = 0, reduceMotion = false) {
  SKIN_TIME.value = (SKIN_TIME.value + dt * (reduceMotion ? .25 : 1)) % 1000;
  SKIN_REACT.value += (Math.max(0, Math.min(1, react)) - SKIN_REACT.value) * (1 - Math.exp(-3 * dt));
}
export function skinFxState() { return { time: SKIN_TIME.value, react: SKIN_REACT.value }; }
const cache = new Map();

const NOISE = /* glsl */`
varying vec3 vSkinPos;
varying vec3 vSkinNormal;
varying float vWear;
uniform vec3 skinA; uniform vec3 skinB; uniform vec3 skinC;
uniform float skinPattern; uniform float skinStrength; uniform float skinGlow; uniform float skinScale;
uniform float skinWear; uniform vec2 skinSeed; uniform float skinSheen; uniform float skinTime; uniform float skinReact; uniform float skinAnim;
float skHash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float skNoise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(skHash(i),skHash(i+vec2(1,0)),f.x), mix(skHash(i+vec2(0,1)),skHash(i+vec2(1,1)),f.x), f.y); }
float skFbm(vec2 p){ float v=0., a=.5; for(int i=0;i<4;i++){ v+=a*skNoise(p); p*=2.03; a*=.5; } return v; }
vec3 skCamo(vec2 p){
  // domain-warped blobs with soft (not aliased) edges, plus a few small spots
  vec2 q = p + vec2(skFbm(p*.8+3.1), skFbm(p*.8+7.7))*1.1;
  float n=skFbm(q), m=skFbm(q*1.3+vec2(17.3,4.1)), s=skFbm(q*3.1+9.2);
  vec3 c=mix(skinA, skinB, smoothstep(.46,.5,n));
  c=mix(c, skinC, smoothstep(.56,.6,m));
  return mix(c, skinB*.85, smoothstep(.72,.74,s)*.8);
}
vec2 skHash2(vec2 p){ return vec2(skHash(p), skHash(p+19.19)); }
// nearest feature distance (x), second distance (y), cell id hash (z)
vec3 skVoronoi(vec2 p){
  vec2 i=floor(p), f=fract(p); float d1=8., d2=8., id=0.;
  for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){
    vec2 g=vec2(float(x),float(y)); vec2 o=skHash2(i+g); vec2 r=g+o-f; float d=dot(r,r);
    if(d<d1){ d2=d1; d1=d; id=skHash(i+g+7.7); } else if(d<d2) d2=d;
  }
  return vec3(sqrt(d1), sqrt(d2), id);
}
float skCircuit(vec2 p){
  vec2 g=p*1.7; vec2 c=floor(g); vec2 f=fract(g)-.5; float h=skHash(c);
  float lh=(1.-smoothstep(.035,.075,abs(f.y)))*step(.58,h);
  float lv=(1.-smoothstep(.035,.075,abs(f.x)))*step(h,.3);
  float pad=(1.-smoothstep(.1,.15,length(f)))*step(.8,skHash(c+3.1));
  float ring=(1.-smoothstep(.02,.05,abs(length(f)-.18)))*step(.9,skHash(c+5.3));
  return clamp(max(max(lh,lv),max(pad,ring)),0.,1.);
}
float skPanel(vec2 p){
  vec2 q=p*.42; q.y+=floor(q.x)*.37; vec2 g=abs(fract(q)-.5);
  return 1.-smoothstep(.0,.018,.5-max(g.x,g.y));
}
float skNebula(vec2 p, float t){
  vec2 q=p*.62 + vec2(t*.035, -t*.02);
  return skFbm(q + vec2(skFbm(q*1.7+t*.05), skFbm(q*1.7+4.3-t*.04))*1.6);
}
// emissive part of a pattern (glowing traces, sparkles), 0..1
float skGlowAt(vec2 p){
  p += skinSeed;
  if (skinPattern > 3.5 && skinPattern < 4.5) { vec2 g=abs(fract(p*2.2)-.5); return 1.-smoothstep(.0,.04,min(g.x,g.y)); }
  if (skinPattern > 9.5 && skinPattern < 10.5) {
    float m=skCircuit(p);
    float pulse=pow(.5+.5*sin((p.x+p.y)*1.3 - skinTime*skinAnim*(2.2+3.*skinReact)), 6.);
    return m*(.18+.82*pulse);
  }
  if (skinPattern > 10.5 && skinPattern < 11.5) {
    vec2 c=floor(p*7.); float h=skHash(c); vec2 f=fract(p*7.)-.5-(vec2(skHash(c+1.7),skHash(c+4.1))-.5)*.5;
    float star=step(.9-.04*skinReact,h)*(1.-smoothstep(.03,.13,length(f)));
    return star*(.55+.45*sin(skinTime*skinAnim*3.+h*60.)) + smoothstep(.7,.86,skNebula(p,skinTime*skinAnim))*.45;
  }
  return 0.;
}
vec3 skPattern(vec2 p){
  p += skinSeed;
  if (skinPattern < .5) return vec3(1.);
  if (skinPattern < 1.5) return skCamo(p);
  if (skinPattern < 2.5) { float w=p.x*1.4+skFbm(p*vec2(.6,1.6))*2.6; float s=smoothstep(.55,.6,fract(w))*(1.-smoothstep(.86,.9,fract(w)));
    return mix(mix(skinA, skinC, skNoise(p*3.)), skinB, s); }
  if (skinPattern < 3.5) { float n=abs(skFbm(p*1.4)-.5); float v=1.-smoothstep(.0,.035,n);
    return mix(mix(skinA, skinB, skFbm(p*.7)), skinC, v); }
  if (skinPattern < 4.5) { vec2 g=abs(fract(p*2.2)-.5); float line=1.-smoothstep(.0,.04,min(g.x,g.y));
    return mix(mix(skinA, skinB, skNoise(p*4.)), skinC, line); }
  if (skinPattern < 5.5) { float brushed = skNoise(vec2(p.x*40., p.y*1.5))*.25;
    return mix(skinB, skinA, .75 + brushed) + skinC * .08 * step(.92, skNoise(p*9.)); }
  if (skinPattern < 6.5) { vec2 cell=floor(p*7.)/7.; return skCamo(cell*1.2); }
  if (skinPattern < 7.5) { // 2x2 twill weave
    vec2 g=p*9.; vec2 c=floor(g); vec2 f=fract(g); float dir=mod(c.x+c.y,2.);
    float fib=dir>.5 ? f.x : f.y; float sheen=.5+.5*sin(fib*3.1416);
    return mix(skinB, skinA, sheen) + skinC*.15*step(.5,dir); }
  if (skinPattern < 8.5) { // pattern-welded steel: warped lamination lines
    // contour lines of a warped "folded billet" height field: bright/dark
    // steel layers with a thin polished edge between them (low contrast)
    vec2 q=p*.5 + vec2(skFbm(p*.35+1.7), skFbm(p*.35+8.3))*1.6;
    float h=skFbm(q)*2.4 + skFbm(q*2.3+5.1)*.5 + p.x*.22;
    float b=fract(h*10.);
    float layer=smoothstep(.0,.12,b)*(1.-smoothstep(.62,.8,b));
    vec3 c=mix(skinB, skinA, .6+.4*layer);
    c=mix(c, skinC, (smoothstep(.1,.16,b)-smoothstep(.16,.24,b))*.8);
    return c*(.93+.14*skNoise(p*14.)); }
  if (skinPattern > 9.5 && skinPattern < 10.5) { // circuit board / tech panels
    float seam=skPanel(p); float tr=skCircuit(p);
    vec3 c=mix(skinA, skinA*.78, skNoise(p*2.)*.4);
    c=mix(c, skinB, seam*.9); return mix(c, skinB*.7+skinC*.15, tr*.85); }
  if (skinPattern > 10.5 && skinPattern < 11.5) { // nebula / dark matter
    float n=skNebula(p, skinTime*skinAnim);
    vec3 c=mix(skinB, skinA, smoothstep(.42,.7,n));
    c=mix(c, skinC, smoothstep(.68,.84,n)*.75);
    c=mix(c, skinB*.4, smoothstep(.4,.2,n)*.8);
    float vein=1.-smoothstep(.0,.025,abs(n-.47)); return mix(c, vec3(.02), vein*.85); }
  if (skinPattern > 11.5 && skinPattern < 12.5) { // heat-tempered (case hardened) patina
    float n=skFbm(p*.55)+skFbm(p*1.9+3.3)*.35; float n2=skFbm(p*.8+11.1);
    vec3 c=mix(skinC, skinA, smoothstep(.42,.62,n));
    return mix(c, skinB, smoothstep(.6,.74,n2)*(1.-smoothstep(.62,.8,n)*.6)); }
  if (skinPattern > 12.5 && skinPattern < 13.5) { // splinter shards
    vec3 v=skVoronoi(vec2(p.x*.55+p.y*.35, p.y*1.25)*1.2);
    vec3 c=v.z<.42 ? skinA : (v.z<.78 ? skinB : skinC);
    return mix(c*.6, c, smoothstep(.0,.06,v.y-v.x)); }
  if (skinPattern > 13.5 && skinPattern < 14.5) { // metallic flake
    vec3 c=mix(skinB, skinA, skFbm(p*.8));
    float fl=skHash(floor(p*34.)); return c*(.82+.36*fl) + skinC*.35*step(.93,fl); }
  if (skinPattern > 14.5 && skinPattern < 15.5) { // overlapping scales
    vec2 q=p*vec2(2.2,2.7); float row=floor(q.y); q.x+=mod(row,2.)*.5;
    vec2 f=fract(q)-vec2(.5,0.); float d=length(f*vec2(1.,1.25));
    vec3 c=mix(skinA, skinB, smoothstep(.15,.6,d));
    c=mix(c, skinC, (1.-smoothstep(.0,.06,abs(d-.52)))*.7); return mix(c, skinB*.4, smoothstep(.56,.62,d)); }
  // fade: candy gradient along the barrel axis with a little noise
  float t=clamp(vSkinPos.z*.95+.55 + (skFbm(p*.6)-.5)*.18, 0., 1.);
  vec3 c=mix(skinA, skinB, smoothstep(.0,.55,t)); return mix(c, skinC, smoothstep(.5,1.,t));
}
vec3 skTriplanar(){
  vec3 n=abs(normalize(vSkinNormal)); n=pow(n, vec3(3.)); n/= (n.x+n.y+n.z+1e-4);
  vec3 p=vSkinPos*skinScale;
  return skPattern(p.yz)*n.x + skPattern(p.xz+3.1)*n.y + skPattern(p.xy+7.7)*n.z;
}
float skTri(float s){
  vec3 n=abs(normalize(vSkinNormal)); n/= (n.x+n.y+n.z+1e-4); vec3 p=vSkinPos*s;
  return skFbm(p.yz+skinSeed)*n.x + skFbm(p.xz+skinSeed+3.1)*n.y + skFbm(p.xy+skinSeed+7.7)*n.z;
}
float skGlowMask(){
  if (skinGlow <= 0.) return 0.;
  vec3 n=abs(normalize(vSkinNormal)); n=pow(n, vec3(3.)); n/= (n.x+n.y+n.z+1e-4);
  vec3 p=vSkinPos*skinScale;
  return skGlowAt(p.yz)*n.x + skGlowAt(p.xz+3.1)*n.y + skGlowAt(p.xy+7.7)*n.z;
}
`;

export function skinMaterial(base, skinId, opts = {}) {
  const skin = getSkin(skinId);
  const wear = getWear(opts.wear).value;
  const seed = Number.isInteger(opts.seed) ? opts.seed : 0;
  if (!base || !base.isMeshStandardMaterial) return base;
  const key = `${base.uuid}:${skin.id}:${wear}:${seed}`;
  if (cache.has(key)) return cache.get(key);
  const m = base.clone();
  const hasPattern = skin.pattern !== 'none';
  const [a, b, c] = hasPattern ? skin.colors.map(hex => new THREE.Color(hex)) : [new THREE.Color(), new THREE.Color(), new THREE.Color()];
  if (skin.metalness !== undefined) m.metalness = skin.metalness;
  if (skin.roughness !== undefined) m.roughness = skin.roughness;
  if (['metal', 'damascus', 'temper', 'flake'].includes(skin.pattern)) m.metalnessMap = null;
  m.userData.skinId = skin.id; m.userData.wear = wear; m.userData.seed = seed;
  const seedVec = new THREE.Vector2((seed * 0.6180339) % 1 * 37.0, (seed * 0.7548776) % 1 * 23.0);
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      skinA: { value: a }, skinB: { value: b }, skinC: { value: c },
      skinPattern: { value: PATTERN_IDS[skin.pattern] ?? 0 },
      skinStrength: { value: hasPattern ? (skin.strength ?? .85) : 0 }, skinGlow: { value: skin.glow ?? 0 }, skinScale: { value: 9 },
      skinWear: { value: wear }, skinSeed: { value: seedVec }, skinSheen: { value: RARITY_SHEEN[skin.rarity] || 0 },
      skinTime: SKIN_TIME, skinReact: skin.reactive ? SKIN_REACT : { value: 0 }, skinAnim: { value: skin.animated ? 1 : 0 },
    });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aWear;\nvarying vec3 vSkinPos;\nvarying vec3 vSkinNormal;\nvarying float vWear;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSkinPos = position;\nvSkinNormal = normal;\nvWear = aWear;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + NOISE)
      .replace('#include <map_fragment>', `#include <map_fragment>
        float skChip = 0.; float skGrime = 0.; float skDetail = skTri(38.);
        {
          if (skinStrength > 0.) {
            vec3 pat = skTriplanar(); float lum = dot(diffuseColor.rgb, vec3(.299,.587,.114));
            vec3 shaded = pat * (.55 + .9 * lum);
            diffuseColor.rgb = mix(diffuseColor.rgb, shaded, skinStrength);
          }
          // edge wear: convex edges (vWear > 0) chip to bare steel, broken up by noise
          float chipN = skTri(22.);
          float edge = smoothstep(.12, .8, vWear);
          #ifdef USE_NORMALMAP
            // baked bevels: where the high-poly normal leans away from the
            // surface the texel sits on an edge — far more precise than the
            // low-poly vertex mask, which then only contributes a little
            vec3 skMapN = texture2D(normalMap, vNormalMapUv).xyz * 2. - 1.;
            float bevel = smoothstep(.06, .32, 1. - clamp(skMapN.z, 0., 1.));
            edge = max(bevel, edge * .3);
          #endif
          float scuff = smoothstep(.82, .93, skTri(13.)) * smoothstep(.35, .9, skinWear);
          float scratch = (1. - smoothstep(.0, .02, abs(fract(vSkinPos.z * 31. + skFbm(vSkinPos.xy * 14. + skinSeed) * 2.5) - .5))) * step(.62, skTri(3.)) * smoothstep(.4, .9, skinWear);
          float paintLoss = edge * skinWear * (.35 + 1.55 * chipN) + scuff * chipN + scratch * .9;
          skChip = smoothstep(.5, .9, paintLoss) * step(.001, skinWear);
          // cavity grime and dust, growing with wear
          skGrime = smoothstep(.05, .55, -vWear) * (.25 + .9 * skinWear) + (skTri(1.6) - .45) * .5 * skinWear;
          skGrime = clamp(skGrime, 0., 1.);
          vec3 bare = vec3(.52, .53, .54) * (.85 + .3 * skDetail);
          diffuseColor.rgb = mix(diffuseColor.rgb, bare, skChip);
          vec3 grimeTint = diffuseColor.rgb * vec3(.55, .5, .44);
          diffuseColor.rgb = mix(diffuseColor.rgb, grimeTint, skGrime * (1. - skChip));
        }`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = clamp(mix(roughnessFactor + (skDetail - .5) * .16 + skGrime * .22, .26, skChip), .04, 1.);`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
        metalnessFactor = mix(metalnessFactor, 1., skChip);`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += skinC * skGlowMask() * skinGlow * (1. + 1.2 * skinReact) * (1. - skChip);
        if (skinSheen > 0.) {
          float fr = pow(1. - abs(dot(normalize(normal), normalize(vViewPosition))), 3.);
          totalEmissiveRadiance += mix(skinA, skinC, fr) * fr * skinSheen * .22 * (1. - skChip);
        }`);
  };
  m.customProgramCacheKey = () => 'weapon-skin-v7';
  m.needsUpdate = true;
  cache.set(key, m);
  return m;
}

// Meshes whose names mark them as hands/arms keep their original material.
export function isArmMesh(object, root = null) {
  for (let o = object; o; o = o.parent) {
    if (/arm|hand|glove|sleeve/i.test(o.name || '')) return true;
    if (o === root) break;
  }
  return false;
}

/** opts: { wear: 'fn'|'mw'|'ft'|'ww'|'bs', seed: 0..999 } (a loadout entry works). */
export function applySkin(root, skinId, opts = {}) {
  root.traverse((o) => {
    if (!o.isMesh || isArmMesh(o, root)) return;
    if (!o.userData.baseMaterial) o.userData.baseMaterial = o.material;
    // shared geometry: the convexity mask is baked once per geometry
    if (o.geometry && !o.geometry.attributes.aWear && o.geometry.attributes.position.count < 120000) bakeEdgeWear(o.geometry);
    const base = o.userData.baseMaterial;
    o.material = Array.isArray(base) ? base.map(m => skinMaterial(m, skinId, opts)) : skinMaterial(base, skinId, opts);
  });
  return root;
}
