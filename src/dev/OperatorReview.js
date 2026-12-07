// Owner review page (review.html): one catalogue operator on the game's own pipeline —
// UAL soldier rig + game clips + bot rifle + attachOperatorBody — exactly as the
// lobby, the third-person body and the bots draw it. Not linked from the game.
//   review.html?op=immortal  (default)   &compare=soldier
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RiggedLibrary, RiggedActor } from '../characters/RiggedCharacters.js';
import { PLAYER_BODY_CLIPS } from '../player/ThirdPerson.js';
import { loadCatalog, CATALOG_URL, getItem, lookOf } from '../characters/CharacterCatalog.js';
import { RARITY_LABELS, RARITY_COLORS } from '../progression/Rarity.js';
import { assetUrl } from '../core/AssetUrl.js';

const $ = (s) => document.querySelector(s);
const fa = (n) => new Intl.NumberFormat('fa-IR').format(n);

// what the game plays, with the Persian label and (for loops) the ground speed in m/s
export const REVIEW_CLIPS = [
  { key: 'idle', fa: 'ایستاده (لابی، ربات بیکار)', loop: true },
  { key: 'pose', fa: 'دست به سینه (MVP / لابی افسانه‌ای)', loop: true, clip: 'Idle_FoldArms_Loop' },
  { key: 'aim', fa: 'نشانه‌گیری', loop: true },
  { key: 'shoot', fa: 'شلیک (رگبار)', loop: false, repeat: true },
  { key: 'reload', fa: 'عوض کردن خشاب', loop: false },
  { key: 'walk', fa: 'راه رفتن', loop: true, speed: 1.6 },
  { key: 'move', fa: 'دویدن', loop: true, speed: 3.4 },
  { key: 'sprint', fa: 'دویدن سریع', loop: true, speed: 5.6 },
  { key: 'crouchIdle', fa: 'خمیده', loop: true },
  { key: 'crouchMove', fa: 'خمیده راه رفتن', loop: true, speed: 1.4 },
  { key: 'jump', fa: 'پرش', loop: true },
  { key: 'hit', fa: 'تیر خوردن (بدن)', loop: false },
  { key: 'hitHead', fa: 'تیر خوردن (سر)', loop: false },
  { key: 'death', fa: 'مرگ', loop: false },
];

// --- camera presets that match what the player sees ---
export const REVIEW_VIEWS = {
  front: { pos: [0, 1.45, 3.3], target: [0, 1, 0], fov: 34, follow: false, label: 'روبه‌رو' },
  face: { pos: [0, 1.62, 1.05], target: [0, 1.62, 0], fov: 34, follow: false, label: 'نمای نزدیک صورت' },
  side: { pos: [3.3, 1.45, 0], target: [0, 1, 0], fov: 34, follow: false, label: 'پهلو' },
  back: { pos: [0, 1.6, -3.3], target: [0, 1, 0], fov: 34, follow: false, label: 'پشت' },
  lobby: { pos: [1.1, 1.35, 4.2], target: [0, .95, 0], fov: 32, follow: false, label: 'منوی لابی' },
  tpp: { pos: [.55, 1.75, -2.6], target: [.35, 1.45, 2], fov: 70, follow: false, label: 'سوم‌شخص (خودت)' },
  enemy: { pos: [0, 1.6, 12], target: [0, 1, 0], fov: 70, follow: false, label: 'دشمن از ۱۲ متر' },
  far: { pos: [0, 1.6, 28], target: [0, 1, 0], fov: 70, follow: false, label: 'دشمن از ۲۸ متر' },
};

export const gunVisibleFor = (key) => key !== 'pose'; // folded arms put the rifle away

export function countActorTriangles(root) {
  let tris = 0;
  root?.traverse?.((o) => {
    if (o.isMesh && o.visible && o.geometry && o.userData?.operatorBodyPart !== false && o.parent?.visible !== false) {
      tris += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3;
    }
  });
  return tris;
}

export function bootOperatorReview() {
  const qs = new URLSearchParams(location.search);
  const OP = qs.get('op') || 'immortal';
  const CLIPS = REVIEW_CLIPS;
  const VIEWS = REVIEW_VIEWS;

  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  $('#view').appendChild(renderer.domElement);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(34, 1, .05, 120);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true; controls.target.set(0, 1, 0); controls.minDistance = .8; controls.maxDistance = 25;
  controls.maxPolarAngle = Math.PI * .52;
  camera.position.set(1.6, 1.6, 3.6);

  // --- two looks: the lobby stage (menu) and a daylight battlefield (maps) ---
  const lobby = new THREE.Group(), field = new THREE.Group();
  scene.add(lobby, field);
  {
    lobby.add(new THREE.HemisphereLight(0x9fb4c8, 0x1a1410, .55));
    const key = new THREE.SpotLight(0xffe2c0, 38, 12, .55, .6, 1.4);
    key.position.set(2.2, 4.2, 3.2); key.castShadow = true; key.shadow.mapSize.set(1024, 1024); key.shadow.bias = -.0004;
    lobby.add(key, key.target); key.target.position.set(0, 1, 0);
    const rimA = new THREE.PointLight(0xff7a2a, 9, 6, 1.6); rimA.position.set(-1.8, 1.9, -1.4);
    const rimB = new THREE.PointLight(0x34c6ff, 7, 6, 1.6); rimB.position.set(1.7, 1.4, -1.6);
    lobby.add(rimA, rimB);
    const floor = new THREE.Mesh(new THREE.CircleGeometry(4.5, 64), new THREE.MeshStandardMaterial({ color: 0x14181d, roughness: .55, metalness: .4 }));
    floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; lobby.add(floor);
    const grid = new THREE.GridHelper(30, 60, 0x223040, 0x141b24); grid.position.y = .002; lobby.add(grid);
    lobby.userData = { bg: 0x07090c, fog: [0x07090c, 7, 18] };

    field.add(new THREE.HemisphereLight(0xcfe3ff, 0x6b5a44, 1.1));
    const sun = new THREE.DirectionalLight(0xfff1dc, 2.6);
    sun.position.set(6, 10, 4); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -8, right: 8, top: 8, bottom: -8, near: 1, far: 30 });
    field.add(sun, sun.target);
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(80, 80), new THREE.MeshStandardMaterial({ color: 0x8a7b62, roughness: .95 }));
    ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; field.add(ground);
    const g2 = new THREE.GridHelper(80, 40, 0x6f634e, 0x7d705a); g2.position.y = .003; field.add(g2);
    const crateMat = new THREE.MeshStandardMaterial({ color: 0x6b5a3a, roughness: .9 });
    for (const [x, z, s] of [[-3, -3, 1.1], [3.4, -2.2, .9], [-4.5, 2.5, 1.3], [5, 4, 1]]) {
      const c = new THREE.Mesh(new THREE.BoxGeometry(s, s, s), crateMat); c.position.set(x, s / 2, z); c.castShadow = c.receiveShadow = true; field.add(c);
    }
    field.userData = { bg: 0xa9c4dc, fog: [0xa9c4dc, 25, 70] };
  }
  function setEnv(name) {
    lobby.visible = name === 'lobby'; field.visible = name === 'field';
    const u = (name === 'lobby' ? lobby : field).userData;
    scene.background = new THREE.Color(u.bg); scene.fog = new THREE.Fog(...u.fog);
    renderer.toneMappingExposure = name === 'lobby' ? 1 : .95;
    for (const b of document.querySelectorAll('[data-env]')) b.classList.toggle('on', b.dataset.env === name);
  }

  // --- actors ---
  let library = null, gun = null;
  const actors = []; // { actor, id, root }
  const state = { clip: 'idle', speed: 1, walkPath: true, t: 0, angle: 0, shootTimer: 0, follow: false };

  function makeActor(id, x) {
    const a = new RiggedActor(library, 'bot', 'soldier', gun);
    for (const c of [...a.group.children]) if (c.userData?.part) a.group.remove(c); // hit boxes
    for (const [key, name] of Object.entries(PLAYER_BODY_CLIPS)) {
      if (a.actions.has(key)) continue;
      const clip = library.clips.get(name); if (clip) a.actions.set(key, a.mixer.clipAction(clip));
    }
    const pose = library.clips.get('Idle_FoldArms_Loop'); if (pose) a.actions.set('pose', a.mixer.clipAction(pose));
    a.setOperatorSkin(id, { team: 'ally', quality: 'high', gear: true });
    const root = new THREE.Group(); root.add(a.group); root.position.x = x; scene.add(root);
    root.userData.homeX = x;
    return { actor: a, id, root };
  }

  function play(key) {
    const spec = CLIPS.find(c => c.key === key) || CLIPS[0];
    state.clip = key; state.shootTimer = 0;
    for (const { actor } of actors) {
      actor.dead = false; actor.oneShotRemaining = 0;
      if (key === 'death') { actor.mixer.stopAllAction(); actor.current = null; }
      actor.play(key, spec.loop, key === 'death' ? 0 : .2);
      if (key === 'shoot') actor.shot();
    }
    if (gunVisibleFor(key) !== undefined) for (const { actor } of actors) if (actor.gun) actor.gun.visible = gunVisibleFor(key);
    for (const b of document.querySelectorAll('[data-clip]')) b.classList.toggle('on', b.dataset.clip === key);
    if (!spec.speed) for (const { root } of actors) { root.position.set(root.userData.homeX, 0, 0); root.rotation.y = 0; }
    $('#clipname').textContent = spec.fa + (spec.clip || PLAYER_BODY_CLIPS[key] ? ` · ${spec.clip || PLAYER_BODY_CLIPS[key] || ''}` : '');
  }

  function tick(dt) {
    dt *= state.speed;
    const spec = CLIPS.find(c => c.key === state.clip);
    // locomotion: walk a circle at the real game speed so foot sliding is visible
    if (spec?.speed && state.walkPath) {
      const R = 3.2; state.angle += (spec.speed / R) * dt;
      actors.forEach(({ root, actor }, i) => {
        const r = R + (i ? 1.1 : 0);
        root.position.set(Math.cos(state.angle) * r, 0, Math.sin(state.angle) * r);
        root.rotation.y = -state.angle; // tangent, facing +Z of the model along travel
        actor.setMoveRate(spec.speed / 3.4);
      });
    } else if (spec?.speed) {
      for (const { actor } of actors) actor.setMoveRate(spec.speed / 3.4);
    }
    if (spec?.repeat) {
      state.shootTimer -= dt;
      if (state.shootTimer <= 0) { state.shootTimer = .14; for (const { actor } of actors) { actor.oneShotRemaining = 0; actor.play('shoot', false, .04); actor.shot(); } }
    }
    for (const { actor } of actors) {
      if (actor.flashRemaining > 0) { actor.flashRemaining = Math.max(0, actor.flashRemaining - dt); if (actor.flash) actor.flash.visible = actor.flashRemaining > 0; }
      actor.mixer.update(dt);
      // one-shots return to idle like in the game (death stays down)
      if (!spec?.loop && !spec?.repeat && state.clip !== 'death') {
        actor.oneShotRemaining = Math.max(0, actor.oneShotRemaining - dt);
        if (actor.oneShotRemaining === 0 && actor.current !== actor.actions.get('idle') && $('#autoreturn').checked) actor.play('idle', true, .2);
      }
    }
    if (state.follow && actors[0]) {
      const p = actors[0].root.position;
      controls.target.lerp(new THREE.Vector3(p.x, 1, p.z), .15);
    }
  }

  function setView(name) {
    const v = VIEWS[name]; if (!v) return;
    const off = actors[0] ? actors[0].root.position : new THREE.Vector3();
    camera.fov = v.fov; camera.updateProjectionMatrix();
    camera.position.set(v.pos[0] + off.x, v.pos[1], v.pos[2] + off.z);
    controls.target.set(v.target[0] + off.x, v.target[1], v.target[2] + off.z);
    for (const b of document.querySelectorAll('[data-view]')) b.classList.toggle('on', b.dataset.view === name);
  }

  function resize() {
    const el = $('#view'), w = el.clientWidth, h = el.clientHeight;
    renderer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix();
  }
  addEventListener('resize', resize);

  function buildUi() {
    $('#clips').replaceChildren(...CLIPS.map(c => {
      const b = document.createElement('button'); b.type = 'button'; b.dataset.clip = c.key; b.textContent = c.fa;
      b.addEventListener('click', () => play(c.key)); return b;
    }));
    $('#views').replaceChildren(...Object.entries(VIEWS).map(([k, v]) => {
      const b = document.createElement('button'); b.type = 'button'; b.dataset.view = k; b.textContent = v.label;
      b.addEventListener('click', () => setView(k)); return b;
    }));
    for (const b of document.querySelectorAll('[data-env]')) b.addEventListener('click', () => setEnv(b.dataset.env));
    $('#speed').addEventListener('input', (e) => { state.speed = +e.target.value; $('#speedv').textContent = `${fa(state.speed)}×`; });
    $('#path').addEventListener('change', (e) => { state.walkPath = e.target.checked; play(state.clip); });
    $('#follow').addEventListener('change', (e) => { state.follow = e.target.checked; });
    $('#compare').addEventListener('change', (e) => setCompare(e.target.checked));
    $('#spin').addEventListener('change', (e) => { controls.autoRotate = e.target.checked; });
    controls.autoRotateSpeed = 1.6;
  }

  function setCompare(on) {
    if (on && actors.length === 1) { actors.push(makeActor(qs.get('compare') || 'soldier', -1.1)); actors[0].root.userData.homeX = .55; actors[1].root.userData.homeX = -.55; }
    if (!on && actors.length > 1) { const a = actors.pop(); scene.remove(a.root); a.actor.dispose(); actors[0].root.userData.homeX = 0; }
    play(state.clip);
  }

  async function main() {
    buildUi(); resize(); setEnv('lobby');
    await loadCatalog(assetUrl(CATALOG_URL), { review: true });
    const item = getItem(OP);
    if (!item) { $('#status').textContent = `آیتم «${OP}» در operators.json نیست.`; return; }
    $('#title').textContent = item.name;
    const rar = $('#rarity'); rar.textContent = RARITY_LABELS[item.rarity]; rar.style.color = RARITY_COLORS[item.rarity];
    document.documentElement.style.setProperty('--rar', RARITY_COLORS[item.rarity]);
    const look = lookOf(OP);
    $('#status').textContent = 'در حال بارگذاری اسکلت و انیمیشن‌های بازی…';
    const loader = new GLTFLoader();
    const [lib, g] = await Promise.all([
      RiggedLibrary.load(loader, assetUrl),
      loader.loadAsync(assetUrl('third-party/cc0-guns/bot_rifle.glb')).catch(() => null),
    ]);
    library = lib;
    if (g) { g.scene.userData.length = .56; gun = g.scene; }
    actors.push(makeActor(OP, 0));
    play('idle'); setView('front');
    // wait for the async body GLB, then report its cost
    const t0 = performance.now();
    const wait = () => new Promise(r => { const id = setInterval(() => { if (actors[0].actor.model.userData.operatorBody || performance.now() - t0 > 15000) { clearInterval(id); r(); } }, 100); });
    await wait();
    const tris = countActorTriangles(actors[0].actor.model);
    const status = item.status === 'review' ? 'در انتظار تأیید تو' : item.status === 'pending' ? 'نمونهٔ موقت' : 'تأییدشده';
    $('#status').textContent = `${status} · ${look?.real ? 'مدل واقعی' : 'ظاهر موقت'} · ${fa(Math.round(tris / 100) * 100)} مثلث (با تفنگ)`;
  }

  const clock = new THREE.Clock();
  renderer.setAnimationLoop(() => {
    const dt = Math.min(clock.getDelta(), .05);
    if (library) tick(dt);
    controls.update();
    renderer.render(scene, camera);
    $('#perf').textContent = `draw ${renderer.info.render.calls} · ${fa(Math.round(renderer.info.render.triangles / 1000))}k tris`;
  });
  main().catch(e => { console.error(e); $('#status').textContent = 'خطا: ' + e.message; });
}

if (typeof document !== 'undefined' && document.querySelector('#view')) {
  bootOperatorReview();
}
