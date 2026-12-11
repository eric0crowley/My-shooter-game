import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { installMemLogProbe, installLayoutProbe, installShotProbes } from '../src/dev/DevProbes.js';

test('3.1/DevProbes: installMemLogProbe stays dormant without ?memlog and posts snapshot when enabled', () => {
  let called = 0;
  assert.equal(installMemLogProbe({ search: '?lang=fa', fetchFn: () => { called++; } }), false);
  assert.equal(called, 0);

  let intervalCb = null;
  const posts = [];
  const ok = installMemLogProbe({
    search: '?memlog',
    renderer: { info: { memory: { geometries: 4, textures: 2 }, programs: [1, 2], render: { triangles: 100, calls: 5 } } },
    scene: new THREE.Scene(),
    getRunning: () => true,
    getPlayerBodyCtl: () => ({ emoteId: 'salute' }),
    fetchFn: (url, opts) => { posts.push({ url, body: JSON.parse(opts.body) }); return Promise.resolve(); },
    setIntervalFn: (fn) => { intervalCb = fn; },
  });
  assert.equal(ok, true);
  assert.ok(typeof intervalCb === 'function');
  intervalCb();
  assert.equal(posts.length, 1);
  assert.equal(posts[0].url, '/__log');
  assert.equal(posts[0].body.running, true);
  assert.equal(posts[0].body.emote, 'salute');
  assert.equal(posts[0].body.calls, 5);
});

test('3.1/DevProbes: installLayoutProbe & installShotProbes guard behind flags and emit valid logs', () => {
  const flags = new URLSearchParams('?layoutaudit&shots');
  const logs = [];
  const win = { innerWidth: 800, innerHeight: 400, devicePixelRatio: 2 };
  const doc = {
    body: { classList: { contains: () => true } },
    querySelectorAll: () => [{
      id: 'hud',
      className: 'hud-root',
      tagName: 'DIV',
      children: [],
      textContent: '100',
      parentElement: null,
      getBoundingClientRect: () => ({ left: 10, top: 20, width: 120, height: 30 }),
    }],
  };
  doc.querySelectorAll()[0].parentElement = doc.body;
  const devShot = { pending: null };
  assert.equal(installLayoutProbe({
    debugFlags: flags,
    devShot,
    windowObj: win,
    documentObj: doc,
    fetchFn: (url, opts) => { logs.push({ url, body: JSON.parse(opts.body) }); return Promise.resolve(); },
    setTimeoutFn: () => {},
    getComputedStyleFn: () => ({ visibility: 'visible', display: 'block', opacity: '1', zIndex: '5' }),
  }), true);
  const out = win.__rofAudit('menu');
  assert.equal(out.boxes.length, 1);
  assert.equal(out.boxes[0].id, 'hud');
  assert.equal(devShot.pending, 'audit-menu');

  const handlers = {};
  let bloodCount = 0;
  assert.equal(installShotProbes({
    debugFlags: flags,
    camera: new THREE.PerspectiveCamera(),
    shotEffects: { bloodHit: () => { bloodCount++; } },
    preferences: { gore: true },
    THREE,
    windowObj: win,
    addEventListenerFn: (ev, fn) => { handlers[ev] = fn; },
    fetchFn: (url, opts) => { logs.push({ url, body: opts.body }); return Promise.resolve(); },
  }), true);
  handlers.keydown({ code: 'KeyB' });
  assert.equal(bloodCount, 3);
  win.__rofLog({ ping: 1 });
  assert.equal(logs.length, 2);
});
