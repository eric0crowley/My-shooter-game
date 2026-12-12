// AAA-P1-1: Precompile WebGL programs during loading/idle windows so the first
// frame of a match does not stall compiling terrain, PBR, character, and viewmodel shaders.

export function precompileScene(renderer, scene, camera, {
  viewCamera = null,
  viewRoot = null,
  targetScene = null,
  now = () => globalThis.performance?.now?.() ?? 0,
} = {}) {
  if (!renderer || typeof renderer.compile !== 'function' || !scene || !camera) {
    return { compiled: false, count: 0, elapsedMs: 0, skipped: true };
  }
  try {
    if (renderer.getContext?.()?.isContextLost?.()) {
      return { compiled: false, count: 0, elapsedMs: 0, skipped: true };
    }
  } catch { /* mock renderer without WebGL context */ }

  const t0 = now();
  let count = 0;
  try {
    const worldMaterials = targetScene
      ? renderer.compile(scene, camera, targetScene)
      : renderer.compile(scene, camera);
    count += worldMaterials?.size || 0;
  } catch (error) {
    console.warn('World shader precompile skipped.', error);
  }
  if (viewRoot && viewCamera) {
    try {
      const viewMaterials = renderer.compile(viewRoot, viewCamera, scene);
      count += viewMaterials?.size || 0;
    } catch (error) {
      console.warn('Viewmodel shader precompile skipped.', error);
    }
  }
  const elapsedMs = Math.max(0, Math.round((now() - t0) * 100) / 100);
  return { compiled: true, count, elapsedMs, skipped: false };
}

export function createShaderWarmupController({
  renderer,
  scene,
  camera,
  viewCamera = null,
  getViewRoot = null,
  bootDiagnostics = null,
  now = () => globalThis.performance?.now?.() ?? 0,
} = {}) {
  let worldCompiled = false;
  let lastViewRoot = null;
  let idleHandle = null;
  let idleKind = null;
  let marked = false;

  function cancelIdle() {
    if (idleHandle == null) return;
    if (idleKind === 'ric' && typeof globalThis.cancelIdleCallback === 'function') {
      globalThis.cancelIdleCallback(idleHandle);
    } else if (typeof globalThis.clearTimeout === 'function') {
      globalThis.clearTimeout(idleHandle);
    }
    idleHandle = null;
    idleKind = null;
  }

  function invalidate() {
    worldCompiled = false;
    lastViewRoot = null;
  }

  function warmUpNow({ includeWorld = true, includeView = true, force = false } = {}) {
    cancelIdle();
    const viewRoot = includeView ? (getViewRoot?.() || null) : null;
    const needWorld = includeWorld && (!worldCompiled || force);
    const needView = !!(viewRoot && viewCamera && (viewRoot !== lastViewRoot || force));
    if (!needWorld && !needView) return { compiled: false, count: 0, elapsedMs: 0, skipped: true };

    const res = precompileScene(
      renderer,
      needWorld ? scene : viewRoot,
      needWorld ? camera : viewCamera,
      needWorld
        ? { viewCamera: needView ? viewCamera : null, viewRoot: needView ? viewRoot : null, now }
        : { targetScene: scene, now },
    );
    if (needWorld && !needView && res.compiled) worldCompiled = true;
    else if (res.compiled) {
      if (needWorld) worldCompiled = true;
      if (needView) lastViewRoot = viewRoot;
    }
    if (res.compiled && !marked) {
      marked = true;
      bootDiagnostics?.mark?.('shaders-precompiled');
    }
    return res;
  }

  function scheduleIdle({ delayMs = 350, isBusy = () => false } = {}) {
    if (worldCompiled || idleHandle != null) return false;
    const run = () => {
      idleHandle = null;
      idleKind = null;
      if (isBusy()) return;
      warmUpNow({ includeWorld: true, includeView: true });
    };
    if (typeof globalThis.requestIdleCallback === 'function') {
      idleKind = 'ric';
      idleHandle = globalThis.requestIdleCallback(run, { timeout: Math.max(100, delayMs) });
      return true;
    }
    if (typeof globalThis.setTimeout === 'function') {
      idleKind = 'timeout';
      idleHandle = globalThis.setTimeout(run, Math.max(0, delayMs));
      return true;
    }
    return false;
  }

  return {
    warmUpNow,
    scheduleIdle,
    cancelIdle,
    invalidate,
    get state() { return { worldCompiled, hasViewCompiled: !!lastViewRoot, scheduled: idleHandle != null }; },
  };
}
