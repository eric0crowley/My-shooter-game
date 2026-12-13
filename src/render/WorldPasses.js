/** The viewmodel pass temporarily strips world fog/background. Never leave the
 * shared scene or renderer corrupted when clearDepth/render throws. */
export function renderWorldPasses(renderer, scene, camera, viewCamera, viewVisible, selectiveGlow = null) {
  renderer.info.reset(); // Both passes contribute to the same frame statistics.
  renderer.render(scene, camera);
  if (selectiveGlow?.enabled) {
    selectiveGlow.render(renderer, scene, camera);
  }
  if (!viewVisible) return;
  const autoClear = renderer.autoClear, shadowAuto = renderer.shadowMap.autoUpdate;
  const background = scene.background, fog = scene.fog;
  try {
    renderer.autoClear = false; renderer.shadowMap.autoUpdate = false;
    scene.background = null; scene.fog = null;
    renderer.clearDepth();
    renderer.render(scene, viewCamera);
  } finally {
    renderer.autoClear = autoClear; renderer.shadowMap.autoUpdate = shadowAuto;
    scene.background = background; scene.fog = fog;
  }
}
