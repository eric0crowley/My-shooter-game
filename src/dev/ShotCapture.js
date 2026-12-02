// v1.9.8 — moved out of main.js so the file could shrink instead of grow.
// Dev only (?shots): press P to POST the WebGL canvas to tools/preview-server.py.

export function createDevShot(renderer) {
  return {
    pending: null,
    n: 0,
    capture() {
      const name = this.pending;
      this.pending = null;
      try {
        fetch('/__shot?name=' + name, { method: 'POST', body: renderer.domElement.toDataURL('image/png') }).catch(() => {});
      } catch { /* dev only */ }
    },
  };
}

/** ?autoshot=<ms> and the P key, installed in one place. */
export function installShotBindings({ devShot, debugFlags, isRunning, target = globalThis }) {
  if (debugFlags.has('autoshot')) {
    target.setInterval(() => { if (isRunning()) devShot.pending = 'auto-' + (++devShot.n); }, Math.max(1000, +(debugFlags.get('autoshot') || 5000)));
  }
  if (debugFlags.has('shots')) {
    target.addEventListener('keydown', (e) => { if (e.code === 'KeyP') devShot.pending = (debugFlags.get('shots') || 'shot') + '-' + (++devShot.n); });
  }
}
