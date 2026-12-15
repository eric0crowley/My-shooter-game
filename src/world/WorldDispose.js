const TEXTURE_SLOTS = [
  'map',
  'normalMap',
  'roughnessMap',
  'metalnessMap',
  'aoMap',
  'emissiveMap',
  'alphaMap',
  'bumpMap',
  'displacementMap',
  'envMap',
  'lightMap',
  'specularMap',
  'clearcoatMap',
  'clearcoatNormalMap',
  'clearcoatRoughnessMap',
];

export function disposeMaterialResource(material, seenMaterials = null, seenTextures = null) {
  if (!material) return;
  if (Array.isArray(material)) {
    for (const part of material) disposeMaterialResource(part, seenMaterials, seenTextures);
    return;
  }
  if (material.userData?.sharedAsset) return;
  if (seenMaterials) {
    if (seenMaterials.has(material)) return;
    seenMaterials.add(material);
  }
  for (const slot of TEXTURE_SLOTS) {
    const tex = material[slot];
    if (tex && typeof tex.dispose === 'function') {
      if (!seenTextures || !seenTextures.has(tex)) {
        seenTextures?.add(tex);
        try { tex.dispose(); } catch { /* ignore */ }
      }
    }
  }
  try { material.dispose?.(); } catch { /* ignore */ }
}

export function disposeObjectTree(root, scene = null, context = {}) {
  if (!root) return;
  const seenGeometries = context.geometries || new Set();
  const seenMaterials = context.materials || new Set();
  const seenTextures = context.textures || new Set();
  const skeletons = new Set();

  if (typeof root.traverse === 'function') {
    root.traverse((obj) => {
      if (obj.isSkinnedMesh && obj.skeleton) skeletons.add(obj.skeleton);
      if (obj.userData?.sharedAsset) return;
      if (obj.geometry && typeof obj.geometry.dispose === 'function' && !seenGeometries.has(obj.geometry)) {
        seenGeometries.add(obj.geometry);
        if (obj.geometry.boundsTree) {
          try {
            if (typeof obj.geometry.disposeBoundsTree === 'function') obj.geometry.disposeBoundsTree();
            else obj.geometry.boundsTree = null;
          } catch { /* ignore */ }
        }
        try { obj.geometry.dispose(); } catch { /* ignore */ }
      }
      if (obj.material) disposeMaterialResource(obj.material, seenMaterials, seenTextures);
      if (obj.isLight && obj.shadow?.map && typeof obj.shadow.map.dispose === 'function') {
        try { obj.shadow.map.dispose(); obj.shadow.map = null; } catch { /* ignore */ }
      }
    });
  }
  for (const skel of skeletons) {
    try { skel.dispose?.(); } catch { /* ignore */ }
  }
  if (root.parent && typeof root.parent.remove === 'function') {
    root.parent.remove(root);
  } else if (scene && typeof scene.remove === 'function') {
    scene.remove(root);
  }
}

export function attachWorldDisposer(world, scene = null, trackedRoots = [], extraDisposables = []) {
  if (!world || typeof world !== 'object') return world;
  const state = world._worldDisposeState || (world._worldDisposeState = {
    roots: new Set(),
    extras: new Set(),
    customDisposes: new Set(),
  });
  for (const r of (Array.isArray(trackedRoots) ? trackedRoots : [])) if (r) state.roots.add(r);
  for (const d of (Array.isArray(extraDisposables) ? extraDisposables : [])) if (d) state.extras.add(d);
  if (typeof world.dispose === 'function' && !world.dispose._isStandardWorldDisposer) {
    state.customDisposes.add(world.dispose);
  }

  world.trackSceneRoot = (root) => {
    if (root) state.roots.add(root);
    return root;
  };
  world.registerDisposable = (disposable) => {
    if (disposable) state.extras.add(disposable);
    return disposable;
  };

  const dispose = () => {
    if (world.disposed) return;
    world.disposed = true;

    for (const prev of state.customDisposes) {
      try { prev(); } catch { /* ignore */ }
    }
    state.customDisposes.clear();
    try { world.grassField?.dispose?.(); } catch { /* ignore */ }
    try { world.ambientMotes?.dispose?.(); } catch { /* ignore */ }
    try { world.stormWeather?.dispose?.(); } catch { /* ignore */ }
    try { world.canopyWind?.dispose?.(); } catch { /* ignore */ }
    try { world.mood?.dispose?.(); } catch { /* ignore */ }
    try { world.pbr?.dispose?.(); } catch { /* ignore */ }
    try { world.patina?.dispose?.(); } catch { /* ignore */ }

    for (const item of state.extras) {
      try {
        if (typeof item === 'function') item();
        else item?.dispose?.();
      } catch { /* ignore */ }
    }
    state.extras.clear();

    const context = { geometries: new Set(), materials: new Set(), textures: new Set() };
    for (const root of state.roots) disposeObjectTree(root, scene, context);
    state.roots.clear();
    if (world.propGroup) disposeObjectTree(world.propGroup, scene, context);
    if (world.skylineGroup) disposeObjectTree(world.skylineGroup, scene, context);
  };
  dispose._isStandardWorldDisposer = true;
  world.dispose = dispose;
  return world;
}
