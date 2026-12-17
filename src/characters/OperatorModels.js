import * as THREE from 'three';
import { createGltfLoader } from '../core/GltfLoader.js';
import { applyCameraDitherToRoot } from '../render/CameraDither.js';

// v1.6.1 — operator bodies from Sketchfab (CC BY 4.0, credited in CREDITS.md and
// public/third-party/sketchfab/NOTICE.md). tools/sketchfab-retarget.mjs moved each
// character onto the UAL soldier's skeleton offline, so a body is just a set of meshes
// whose vertices live in the soldier's bind space and whose joints index the UAL skin.
// At runtime they are bound to the actor's existing skeleton: every animation, the gun
// socket (hand_r) and the hit boxes stay exactly as they are.
export const OPERATOR_BODIES = {
  ksk: { file: 'third-party/sketchfab/operators/ksk.glb', credit: 'German KSK operator - rigged — 42manako (CC BY 4.0)' },
  jungle: { file: 'third-party/sketchfab/operators/jungle.glb', credit: 'German Bundeswehr soldier - rigged — 42manako (CC BY 4.0)' },
};

const cache = new Map();
const texLoader = () => (texLoader.l ||= new THREE.TextureLoader());
/**
 * Load (once) and return the body's mesh templates: [{ geometry, material }].
 * `id` is a key of OPERATOR_BODIES or (v1.8 catalogue) a GLB path already bound to the
 * game skeleton. opts.map = basecolor override (texture skins swap maps, never the GLB);
 * opts.shading = 'unlit' for scans with baked lighting.
 */
export function loadOperatorBody(id, url = (p) => p, opts = {}) {
  const file = OPERATOR_BODIES[id]?.file || (typeof id === 'string' && id.includes('/') ? id : null);
  if (!file) return Promise.resolve(null);
  const key = `${file}|${opts.map || ''}|${opts.shading || ''}`;
  if (!cache.has(key)) {
    const mapP = opts.map ? texLoader().loadAsync(url(opts.map)).then((t) => { t.colorSpace = THREE.SRGBColorSpace; t.flipY = false; return t; }) : Promise.resolve(null);
    const p = Promise.all([createGltfLoader().loadAsync(url(file)), mapP]).then(([gltf, map]) => {
      const parts = [];
      gltf.scene.traverse((o) => {
        if (!o.isMesh || !o.geometry.attributes.skinIndex) return;
        let mats = Array.isArray(o.material) ? o.material : [o.material];
        mats = mats.map((m) => {
          if (!m) return m;
          if (opts.shading === 'unlit') { const u = new THREE.MeshBasicMaterial({ map: map || m.map, color: m.color }); u.name = m.name; return u; }
          if (map) { m = m.clone(); m.map = map; m.needsUpdate = true; }
          m.roughness = Math.max(m.roughness ?? .8, .55); m.envMapIntensity = .6;
          return m;
        });
        parts.push({ geometry: o.geometry, material: Array.isArray(o.material) ? mats : mats[0] });
      });
      return parts;
    });
    p.catch(() => cache.delete(key));
    cache.set(key, p);
  }
  return cache.get(key);
}

/** The soldier's own body mesh (merged, carries `partId`). */
function soldierMesh(model) {
  let main = null;
  model.traverse((o) => { if (!main && o.isSkinnedMesh && o.geometry.attributes.partId && o.name !== 'operator-gear' && !o.userData.operatorBody) main = o; });
  return main;
}

/** Remove any attached body and show the soldier again. */
export function detachOperatorBody(model) {
  const old = [];
  // body meshes only — the model root carries userData.operatorBody too and must stay put
  model.traverse((o) => { if (o !== model && o.isMesh && o.userData.operatorBody) old.push(o); });
  for (const o of old) o.parent?.remove(o);
  model.traverse((o) => { if (o.isSkinnedMesh && o.userData.hiddenByBody) { o.visible = true; delete o.userData.hiddenByBody; } });
  delete model.userData.operatorBody;
}

/**
 * Dress `model` (a cloned UAL soldier) in a body's parts. Returns the new meshes.
 * The soldier mesh and its procedural gear are hidden, not removed (detach restores them).
 */
export function attachOperatorBody(model, parts, id = 'body') {
  detachOperatorBody(model);
  const main = soldierMesh(model);
  if (!main || !parts?.length) return [];
  const meshes = [];
  for (const { geometry, material } of parts) {
    const mesh = new THREE.SkinnedMesh(geometry, material);
    mesh.name = 'operator-body';
    mesh.userData.operatorBody = id;
    mesh.userData.sharedOperatorAsset = true;
    mesh.position.copy(main.position); mesh.quaternion.copy(main.quaternion); mesh.scale.copy(main.scale);
    mesh.castShadow = true; mesh.frustumCulled = false; mesh.raycast = () => {};
    main.parent.add(mesh);
    mesh.bind(main.skeleton, main.bindMatrix);
    applyCameraDitherToRoot(mesh);
    meshes.push(mesh);
  }
  // hide the soldier's own skinned parts (same skeleton) — never the gun or anything else under the hand
  model.traverse((o) => { if (o.isSkinnedMesh && o.skeleton === main.skeleton && !o.userData.operatorBody && o.visible) { o.visible = false; o.userData.hiddenByBody = true; } });
  model.userData.operatorBody = id;
  return meshes;
}
