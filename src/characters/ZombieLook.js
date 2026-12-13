import * as THREE from 'three';

// Procedural zombie surface (original shader). The source asset's colour maps
// are low quality, so albedo is generated from bind-pose object space while
// the source normal maps keep the cloth folds. Character faces +Z, Y up, ~1.8 m.
export const ZOMBIE_LOOKS = {
  walker: { skin: [0x9aa58c, 0x6f7a63], shirt: 0x6d7f8f, pants: 0x3e4a5a, blood: .55, eyes: 0xffb347 },
  screamer: { skin: [0xcbc6c2, 0x8e8682], shirt: 0x705a5c, pants: 0x352c2d, blood: .85, eyes: 0xff3b5c },
  mutant: { skin: [0x6e7b6a, 0x454f43], shirt: 0x3f586e, pants: 0x2b3640, blood: .75, eyes: 0x5eff72 },
  stalker: { skin: [0xa9a8a0, 0x77736c], shirt: 0x5a5550, pants: 0x2d2b29, blood: .7, eyes: 0xff4030 },
  breaker: { skin: [0x8c8f78, 0x5a5c48], shirt: 0x5f5444, pants: 0x3b3326, blood: .9, eyes: 0x9dff4a },
};

const COMMON = /* glsl */`
varying vec3 vZPos;
uniform vec3 zSkinA; uniform vec3 zSkinB; uniform vec3 zShirt; uniform vec3 zPants; uniform float zBlood;
float zHash(vec3 p){ p=fract(p*.3183099+.1); p*=17.; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
float zNoise(vec3 x){ vec3 i=floor(x), f=fract(x); f=f*f*(3.-2.*f);
  return mix(mix(mix(zHash(i),zHash(i+vec3(1,0,0)),f.x), mix(zHash(i+vec3(0,1,0)),zHash(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(zHash(i+vec3(0,0,1)),zHash(i+vec3(1,0,1)),f.x), mix(zHash(i+vec3(0,1,1)),zHash(i+vec3(1,1,1)),f.x),f.y), f.z); }
float zFbm(vec3 p){ float v=0., a=.5; for(int i=0;i<4;i++){ v+=a*zNoise(p); p*=2.07; a*=.5; } return v; }
vec3 zBloodCol(vec3 p){ return mix(vec3(.32,.02,.02), vec3(.14,.01,.01), zNoise(p*40.)); }
`;

const SKIN = /* glsl */`
{ vec3 p = vZPos;
  float n = zFbm(p * 7.);
  vec3 c = mix(zSkinB, zSkinA, smoothstep(.25, .75, n));
  float bruise = smoothstep(.55, .78, zFbm(p * 2.6 + 5.3));
  c = mix(c, vec3(.36, .3, .38), bruise * .55);
  float vein = 1. - smoothstep(.0, .018, abs(zFbm(p * 11. + 2.) - .5));
  c *= 1. - vein * .28;
  float mouth = exp(-pow((p.y - 1.57) / .07, 2.)) * smoothstep(.0, .08, p.z) * step(abs(p.x), .12);
  float hands = smoothstep(.62, .8, abs(p.x));
  float wounds = smoothstep(.66, .74, zFbm(p * 4. + 11.)) * zBlood;
  float b = clamp(max(max(mouth * 1.4, hands * .8) * smoothstep(.35, .6, zFbm(p * 9.)), wounds), 0., 1.);
  c = mix(c, zBloodCol(p), b);
  diffuseColor.rgb = c; }
`;

const OUTFIT = /* glsl */`
{ vec3 p = vZPos;
  float shirtMask = smoothstep(.93, 1.0, p.y);
  vec3 c = mix(zPants, zShirt, shirtMask);
  c *= .93 + .14 * zNoise(p * 120.);
  float dirt = zFbm(p * 2.2);
  c = mix(c, vec3(.24, .2, .15), smoothstep(.5, .85, dirt) * .45 + (1. - smoothstep(.0, .55, p.y)) * .4);
  float stain = smoothstep(.6, .7, zFbm(p * 3.2 + 7.)) * zBlood;
  float drip = smoothstep(.7, .78, zFbm(vec3(p.x * 6., p.y * 1.6, p.z * 6.) + 3.)) * shirtMask * zBlood;
  c = mix(c, zBloodCol(p), clamp(stain + drip, 0., 1.));
  diffuseColor.rgb = c; }
`;

const cache = new Map();

export function zombieMaterial(base, role = 'walker') {
  if (!base) return base;
  const kind = /eye/i.test(base.name) ? 'eyes' : /skin/i.test(base.name) ? 'skin' : /outfit/i.test(base.name) ? 'outfit' : null;
  if (!kind) return base;
  const look = ZOMBIE_LOOKS[role] || ZOMBIE_LOOKS.walker;
  const key = base.uuid + ':' + role;
  if (cache.has(key)) return cache.get(key);
  const m = base.clone();
  m.map = null;
  m.metalness = 0;
  if (kind === 'eyes') {
    m.color = new THREE.Color(look.eyes);
    m.emissive = new THREE.Color(look.eyes);
    m.emissiveIntensity = 2.2;
    m.emissiveMap = null;
    cache.set(key, m);
    return m;
  }
  m.color = new THREE.Color(0xffffff);
  m.roughness = kind === 'skin' ? .68 : .92;
  if (m.normalScale) m.normalScale.setScalar(kind === 'skin' ? .35 : .45);
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      zSkinA: { value: new THREE.Color(look.skin[0]) }, zSkinB: { value: new THREE.Color(look.skin[1]) },
      zShirt: { value: new THREE.Color(look.shirt) }, zPants: { value: new THREE.Color(look.pants) },
      zBlood: { value: look.blood },
    });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vZPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvZPos = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + COMMON)
      .replace('#include <map_fragment>', '#include <map_fragment>\n' + (kind === 'skin' ? SKIN : OUTFIT));
  };
  m.customProgramCacheKey = () => `zombie-${kind}-${role}`;
  m.needsUpdate = true;
  cache.set(key, m);
  return m;
}
