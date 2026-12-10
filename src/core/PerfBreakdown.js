// Dev-only performance breakdown and console/error overlays (?jslog, ?perfdebug),
// extracted from src/main.js in Milestone 0 (F1) with zero behavior change.

export function installDevConsoleLoggers({
  search = '',
  addEventListener: listen,
  document: doc,
  consoleObj = console,
  debugErrors = [],
} = {}) {
  if (!listen) return debugErrors;
  if (search.includes('jslog') && doc) {
    const box = doc.createElement('pre');
    box.id = 'jslog';
    box.style.cssText = 'position:fixed;left:4px;bottom:4px;z-index:99999;max-width:60vw;max-height:40vh;overflow:auto;margin:0;padding:4px;font:11px monospace;color:#ffd;background:#000a;pointer-events:none;white-space:pre-wrap';
    const add = (t) => {
      box.textContent = (box.textContent + '\n' + t).slice(-3000);
      if (!box.isConnected) doc.body?.appendChild(box);
    };
    listen('error', (e) => add('ERR ' + e.message));
    listen('unhandledrejection', (e) => add('PROMISE ' + (e.reason?.stack || e.reason)));
    for (const k of ['error', 'warn']) {
      const f = consoleObj[k].bind(consoleObj);
      consoleObj[k] = (...a) => {
        add(k.toUpperCase() + ' ' + a.map((x) => x?.stack || String(x)).join(' ').slice(0, 400));
        f(...a);
      };
    }
  }
  if (search.includes('perfdebug')) {
    listen('error', (e) => debugErrors.push(String(e.message).slice(0, 80)));
    listen('unhandledrejection', (e) => debugErrors.push('promise: ' + String(e.reason?.message || e.reason).slice(0, 70)));
    const ce = consoleObj.error.bind(consoleObj);
    const cw = consoleObj.warn.bind(consoleObj);
    consoleObj.error = (...a) => { debugErrors.push('E ' + a.map(String).join(' ').slice(0, 80)); ce(...a); };
    consoleObj.warn = (...a) => { debugErrors.push('W ' + a.map(String).join(' ').slice(0, 80)); cw(...a); };
  }
  return debugErrors;
}

export function computePerfBreakdown({ scene, camera, enemyMgr, debugErrors = [] }) {
  const rows = new Map();
  const add = (key, t, d) => {
    const r = rows.get(key) || [0, 0];
    r[0] += t;
    r[1] += d;
    rows.set(key, r);
  };
  scene.traverseVisible((o) => {
    if (!o.isMesh) return;
    const g = o.geometry;
    let t = g.index ? g.index.count / 3 : (g.attributes.position?.count || 0) / 3;
    if (o.isInstancedMesh) t *= o.count;
    const d = Array.isArray(o.material) ? Math.max(1, g.groups.length) : 1;
    let top = o;
    while (top.parent && top.parent !== scene && top.parent !== camera) top = top.parent;
    add(
      (top.parent === camera ? 'cam:' : '')
      + (top.name || top.type)
      + (top.name ? '' : '/' + (o.name || o.material?.name || o.geometry.type).slice(0, 18))
      + (o.isSkinnedMesh ? '*' : ''),
      t,
      d,
    );
  });
  const lods = enemyMgr.enemies
    .filter((e) => e.alive)
    .map((e) => {
      const m = e.group.__lodMeshes;
      return Math.round(e.group.position.distanceTo(camera.position))
        + 'm:'
        + (m ? m.length + '/' + (m[0] ? m[0].geometry.index.count / 3 : '-') : 'none')
        + (e.group.visible ? '' : 'h');
    })
    .join(' ');
  return 'errors ' + debugErrors.length + (debugErrors.length ? ': ' + debugErrors.slice(-3).join(' | ') : '')
    + '\nbots ' + lods + '\n'
    + [...rows].sort((a, b) => b[1][1] - a[1][1] || b[1][0] - a[1][0]).slice(0, 22).map(([k, [t, d]]) => `${k}: ${Math.round(t / 1000)}k/${d}`).join('\n');
}
