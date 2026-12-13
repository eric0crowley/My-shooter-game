import * as THREE from 'three';
import { createGltfLoader } from '../core/GltfLoader.js';
import { RiggedLibrary, RiggedActor } from '../characters/RiggedCharacters.js';
import { loadOwnRigPack } from '../characters/OwnRig.js';
import { getModelSpec } from '../progression/Loadout.js';
import { applySkin, updateSkinFx } from '../progression/WeaponSkins.js';
import { assetUrl } from '../core/AssetUrl.js';
import { getOperatorSkin } from '../characters/OperatorSkins.js';
import { syncSoldierLobbyGun, updateSoldierLobbyGun } from './SoldierLobbyGun.js';
import { precompileScene } from '../render/ShaderPrecompile.js';

// Built-in weapon models (no separate CC0 file) used for the menu preview.
// Offsets move the trigger to the origin so the gun sits in the hand bone.
const BUILTIN = {
  carbine: { file: 'openstrike/weapons/carbine.glb', offset: [0, .03, .06], length: .54 },
  pump: { file: 'openstrike/weapons/shotgun.glb', offset: [0, .03, .06], length: .6 },
  deagle: { file: 'third-party/dustline/view_deagle.glb', offset: [0, .16, .02], length: .3, scale: .68 },
};

// Main-menu backdrop: the UAL soldier holding the currently equipped weapon
// and skin, lit like a lobby stage. Renders only while the menu is visible.
export class MenuStage {
  // Shares the game's WebGLRenderer (one GL context on low-memory phones);
  // `inputEl` receives drag-to-rotate gestures.
  constructor(renderer, inputEl, { tier = 'medium' } = {}) {
    this.renderer = renderer;
    this.inputEl = inputEl;
    this.tier = tier;
    this.active = false;
    this.ready = false;
    this.showcaseDirty = false;
    this.templates = new Map();
    this.pending = null;
    this.yaw = 0;
    this.targetYaw = 0;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x07090c);
    this.scene.fog = new THREE.Fog(0x07090c, 6, 14);
    this.camera = new THREE.PerspectiveCamera(32, 1, .1, 50);
    this.clock = new THREE.Clock();
    this.camPosGoal = new THREE.Vector3(0, 1.25, 5.6);
    this.camLookGoal = new THREE.Vector3(0, .98, 0);
    this.camLookCur = new THREE.Vector3(0, .98, 0);
    this.camSnapped = false;
    // v1.6 squad: teammates beside the operator (lobby) or a line-up after a team match
    this.squad = new THREE.Group(); this.scene.add(this.squad);
    this.mates = []; this.squadMembers = []; this.squadMode = 'lobby'; this.squadVisible = true; this.tagLayer = null;
    this.buildStage();
    this.bindDrag();
    this.resize();
    addEventListener('resize', () => this.resize());
    // v1.1.2: re-frame when the menu panel changes width (tabs, rotation, fonts).
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(() => this.resize());
      queueMicrotask(() => { const el = this.panelEl(); if (el) ro.observe(el); });
    }
  }

  panelEl() { return typeof document !== 'undefined' ? document.querySelector('#start-screen .menu-body') : null; }

  /** Free screen area left of the menu panel (RTL layout), in CSS px. */
  freeArea() {
    const W = innerWidth, el = this.panelEl();
    const r = el?.getBoundingClientRect?.();
    if (!r || !(r.width > 0) || r.left < W * .12) return null; // narrow / stacked layout
    return { left: 0, right: r.left, width: r.left, W };
  }

  buildStage() {
    const s = this.scene;
    s.add(new THREE.HemisphereLight(0x9fb4c8, 0x1a1410, .55));
    const key = new THREE.SpotLight(0xffe2c0, 38, 12, .55, .6, 1.4);
    key.position.set(2.2, 4.2, 3.2); key.target.position.set(0, 1, 0);
    key.castShadow = true; key.shadow.mapSize.set(1024, 1024); key.shadow.bias = -.0004;
    s.add(key, key.target);
    const rimA = new THREE.PointLight(0xff7a2a, 9, 6, 1.6); rimA.position.set(-1.8, 1.9, -1.4);
    const rimB = new THREE.PointLight(0x34c6ff, 7, 6, 1.6); rimB.position.set(1.7, 1.4, -1.6);
    s.add(rimA, rimB);
    const floor = new THREE.Mesh(new THREE.CircleGeometry(2.6, 64), new THREE.MeshStandardMaterial({ color: 0x14181d, roughness: .55, metalness: .4 }));
    floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; s.add(floor);
    const ring = new THREE.Mesh(new THREE.RingGeometry(1.05, 1.09, 96), new THREE.MeshBasicMaterial({ color: 0xff8a3a, transparent: true, opacity: .55 }));
    ring.rotation.x = -Math.PI / 2; ring.position.y = .004; s.add(ring);
    const grid = new THREE.GridHelper(14, 28, 0x223040, 0x141b24); grid.position.y = -.002; s.add(grid);
    // Dark backdrop panels give the stage depth (CoD-style lobby).
    const wallMat = new THREE.MeshStandardMaterial({ color: 0x0d1116, roughness: .9 });
    for (let i = 0; i < 7; i++) {
      const h = 2.4 + (i % 3) * .9;
      const w = new THREE.Mesh(new THREE.BoxGeometry(1.1, h, .2), wallMat);
      w.position.set((i - 3) * 1.25, h / 2, -3.6 - (i % 2) * .5);
      s.add(w);
    }
    this.stripes = [];
    for (let i = 0; i < 3; i++) {
      const strip = new THREE.Mesh(new THREE.PlaneGeometry(.04, 2.2), new THREE.MeshBasicMaterial({ color: i === 1 ? 0x34c6ff : 0xff7a2a }));
      strip.position.set([-2.6, 2.4, 3.5][i], 1.5, -3.38); s.add(strip); this.stripes.push(strip);
    }
    this.pivot = new THREE.Group();
    s.add(this.pivot);
    // v0.6 weapon showcase: on the equipment tab the operator steps aside and
    // the equipped gun turns slowly, large, under its own key light, so the
    // skin pattern, edge wear and grime can actually be judged.
    this.showcase = new THREE.Group(); this.showcase.position.set(-.3, 1.2, .9); s.add(this.showcase);
    this.showcaseSpin = new THREE.Group(); this.showcase.add(this.showcaseSpin);
    const gunKey = new THREE.SpotLight(0xffffff, 0, 6, .5, .7, 1.2); gunKey.position.set(.9, 2.6, 3.2); gunKey.target = this.showcase;
    const gunFill = new THREE.PointLight(0x9fd8ff, 0, 4, 1.6); gunFill.position.set(-1.2, 1.4, 2.2);
    s.add(gunKey, gunFill); this.gunLights = [gunKey, gunFill];
    this.focus = 0; this.focusTarget = 0; this.spin = 0;
  }

  setShowcase(on) { this.lobbyFocus = on ? 1 : 0; if (this.squadMode !== 'lineup') this.focusTarget = this.lobbyFocus; }

  bindDrag() {
    let last = null;
    const down = (e) => {
      if (e.target.closest?.('button, input, label, nav, .menu-body, .menu-topbar')) return;
      last = e.clientX;
    };
    const move = (e) => { if (last === null || this.squadMode === 'lineup') return; this.targetYaw += (e.clientX - last) * .01; this.lobbyYaw = this.targetYaw; last = e.clientX; };
    const up = () => { last = null; };
    this.inputEl?.addEventListener('pointerdown', down);
    addEventListener('pointermove', move);
    addEventListener('pointerup', up);
  }

  resize() {
    this.camera.aspect = innerWidth / Math.max(1, innerHeight);
    // Keep the operator on the visual left (menu nav sits on the right in RTL).
    const wide = this.camera.aspect > 1.15;
    // v1.1.2: on phones the menu panel covers ~2/3 of the width, so the operator
    // ended up behind it. A view offset puts the stage centre in the middle of
    // the free area left of the panel, whatever its width.
    const free = wide && this.squadMode !== 'lineup' ? this.freeArea() : null;
    this.free = free;
    if (this.squadMode === 'lineup') {
      // full-screen line-up: up to four operators side by side, room for the cards under them
      this.camera.clearViewOffset();
      // operators in the upper two thirds, the cards under their feet
      const z = this.camera.aspect > 1.6 ? 6.4 : this.camera.aspect > 1.15 ? 7.4 : 11;
      this.camPosGoal.set(0, 1.3, z);
      this.camLookGoal.set(0, .55, 0);
      this.pivot.position.x = this.youX || 0;
    } else if (free) {
      const W = free.W, H = innerHeight, centre = free.width / 2;
      // v1.5: closer on short landscape phones so the operator fills the free area (~75 % of the height)
      const near = H < 560 ? 4.5 : 5.6;
      this.camPosGoal.set(0, 1.25, near);
      this.camLookGoal.set(0, .98, 0);
      this.camera.setViewOffset(W, H, W / 2 - centre, 0, W, H);
      this.pivot.position.x = 0;
    } else {
      this.camera.clearViewOffset();
      this.camPosGoal.set(wide ? .95 : 0, 1.3, wide ? 5.6 : 6.2);
      this.camLookGoal.set(wide ? .95 : 0, .98, 0);
      this.pivot.position.x = wide ? -.05 : 0;
    }
    if (!this.camSnapped || this.squadMode === 'lineup') {
      this.camera.position.copy(this.camPosGoal);
      this.camLookCur.copy(this.camLookGoal);
      this.camera.lookAt(this.camLookCur);
      this.camSnapped = true;
    }
    this.camera.updateProjectionMatrix();
    // Showcase anchored in screen space: centre of the free area left of the
    // menu panel (wide) or above it (narrow), 3.6 m from the lens (FOV 32 ->
    // a 1.12 m gun spans ~55% of the view height).
    if (this.showcase) {
      this.camera.updateMatrixWorld();
      const dist = wide ? 4.4 : 4.8;
      if (free) {
        // centre of the free area; the gun (scaled to ~1.25 m) must fit 85 % of its width
        // NDC of the free-area centre (the view offset shifts the whole image)
        const p = new THREE.Vector3((free.width / 2) / free.W * 2 - 1, .04, .5).unproject(this.camera);
        p.sub(this.camera.position).normalize().multiplyScalar(dist).add(this.camera.position);
        this.showcase.position.copy(p);
        const visW = 2 * dist * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) * this.camera.aspect;
        this.showcaseFit = Math.min(1, (free.width / free.W) * visW * .85 / 1.25);
      } else {
        const p = new THREE.Vector3(wide ? -.62 : 0, wide ? .04 : .42, .5).unproject(this.camera);
        p.sub(this.camera.position).normalize().multiplyScalar(dist).add(this.camera.position);
        this.showcase.position.copy(p);
        this.showcaseFit = 1;
      }
    }
  }

  async load() {
    if (this.loading) return this.loading;
    this.loading = (async () => {
      const loader = createGltfLoader();
      this.library = await RiggedLibrary.load(loader, assetUrl);
      this.actor = new RiggedActor(this.library, 'bot', 'soldier', null);
      this.actor.group.traverse(o => { if (o.isMesh) o.castShadow = true; });
      this.actor.play('idle', true, 0);
      this.pivot.add(this.actor.group);
      this.ready = true;
      if (this.operatorSkin) this.setOperator(this.operatorSkin, { silent: true });
      if (this.pending) await this.setWeapon(...this.pending);
      if (this.squadMembers.length) await this.setSquad(this.squadMembers, this.squadMode);
      precompileScene(this.renderer, this.scene, this.camera);
    })().catch((error) => { console.warn('Menu stage could not load the operator.', error); });
    return this.loading;
  }

  setTier(tier) {
    this.tier = tier || 'medium';
  }

  /** Release lobby turntable clones (and on low-tier devices cached weapon templates) during matches. */
  trimForMatch() {
    if (this.showcaseSpin?.children?.length) {
      this.showcaseSpin.clear();
      this.showcaseDirty = true;
    }
    if (this.tier === 'low') this.templates.clear();
  }

  async template(slot, modelId) {
    const spec = getModelSpec(slot, modelId);
    const key = spec?.id || modelId;
    if (this.templates.has(key)) return this.templates.get(key);
    const info = spec?.file ? { file: spec.file, offset: [0, 0, 0], length: spec.muzzle || .5 } : BUILTIN[key];
    if (!info) return null;
    const gltf = await createGltfLoader().loadAsync(assetUrl(info.file));
    const root = new THREE.Group();
    const inner = gltf.scene;
    inner.traverse((o) => { if (o.isMesh && /arm|hand/i.test(o.name + (o.parent?.name || ''))) o.visible = false; });
    if (info.scale) inner.scale.setScalar(info.scale);
    inner.position.set(...info.offset);
    root.add(inner);
    root.userData.length = info.length;
    this.templates.set(key, root);
    return root;
  }

  async setWeapon(slot, modelId, skinId, skinOpts = {}) {
    this.pending = [slot, modelId, skinId, skinOpts];
    if (!this.ready) return;
    const token = Symbol('weapon');
    this.token = token;
    const tpl = await this.template(slot, modelId).catch(() => null);
    if (this.token !== token || !tpl) return;
    if (this.actor.gun) { this.actor.gun.parent?.remove(this.actor.gun); this.actor.gun = null; }
    this.actor.attachGun(tpl);
    applySkin(this.actor.gun, skinId, skinOpts);
    // big turntable copy for the showcase, scaled to ~1.25 m and centred
    this.showcaseSpin.clear();
    this.showcaseDirty = false;
    const big = tpl.clone(true);
    big.traverse(o => { if (o.isMesh && /arm|hand|glove|sleeve/i.test(o.name + (o.parent?.name || ''))) o.visible = false; });
    applySkin(big, skinId, skinOpts);
    const box = new THREE.Box3();
    big.updateMatrixWorld(true);
    big.traverse(o => { if (o.isMesh && o.visible) box.expandByObject(o); });
    if (!box.isEmpty()) {
      const size = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3());
      const k = 1.12 / Math.max(size.x, size.y, size.z);
      big.scale.multiplyScalar(k); big.position.sub(c.multiplyScalar(k));
    }
    this.showcaseSpin.add(big);
    this.actor.gun.traverse(o => { if (o.isMesh) o.castShadow = true; });
    this.actor.gun.visible = !this.foldedArms;
    // update() picks aim/idle; a long aim hold keeps the pistol raised.
    this.actor.aimHold = slot === 'pistol' ? 1e9 : 0;
  }

  /** v1.1: dress the lobby operator. Legendary+ get a lobby pose; mythic an entry burst. */
  setOperator(skinId, { silent = false } = {}) {
    this.operatorSkin = skinId;
    if (!this.ready || !this.actor) return;
    // The lobby model (2048 texture) + lobby clip pack load only once the menu is actually drawn:
    // matches started straight from a reload (autostart / next-match vote) never pay for them.
    this.pendingOperator = { skinId, silent: silent && (this.pendingOperator?.silent ?? true) }; // a pending non-silent pick keeps its entry clip
  }
  applyPendingOperator() {
    const p = this.pendingOperator; this.pendingOperator = null;
    if (!p || !this.ready || !this.actor) return;
    const { skinId, silent } = p;
    const skin = getOperatorSkin(skinId);
    if (!silent) { this.targetYaw = this.yaw = 0; this.lobbyYaw = 0; }
    const low = this.tier === 'low';
    this.actor.setOperatorSkin(skin.id, { quality: low ? 'medium' : 'high', gear: true, detail: low ? 'game' : 'hi' });
    this.actor.setIdleClip(this.library, skin.lobbyIdle || null);
    this.setupOwnLobby(skin, silent);
    this.foldedArms = !!skin.lobbyIdle; // arms-folded lobby pose: the rifle goes on the showcase only
    if (this.actor.gun) this.actor.gun.visible = !this.foldedArms;
    if (!silent && skin.entryFx) this.entryFx = { t: 0, color: new THREE.Color(skin.entryFx) };
    else if (!silent) this.entryFx = { t: 0, color: new THREE.Color(0xff8a3a), soft: true };
  }

  /** v1.8 own-rig operators (Immortal): entry clip on select, then rotating idles and an emote now and then. */
  setupOwnLobby(skin, silent) {
    const item = skin.item;
    this.ownLobby = null;
    // Invalidate an earlier asynchronous load even when the next choice is
    // procedural/pending and therefore does not start a new load of its own.
    const token = this.ownLobbyToken = Symbol('own');
    if (item?.rig !== 'own' || skin.placeholder) return;
    Promise.all([this.actor.puppetReady, loadOwnRigPack(item, 'lobby', assetUrl)]).then(([puppet, clips]) => {
      if (this.ownLobbyToken !== token || !puppet) return;
      puppet.addClips(clips);
      const idles = (item.lobbyIdles?.length ? item.lobbyIdles : ['idle']).filter(id => puppet.has(id));
      const emotes = (item.emotes || []).filter(e => e.kind === 'emote' && !e.loop && puppet.has(e.clip)).map(e => e.clip);
      this.ownLobby = { puppet, idles, emotes, t: 0, next: 9, i: 0 };
      if (!silent && puppet.has('salute')) puppet.emote('salute', { fade: .15 });
    }).catch(e => console.warn('Lobby clips skipped.', e));
  }
  updateOwnLobby(dt) {
    const L = this.ownLobby;
    if (!L || L.puppet !== this.actor?.puppet || L.puppet.locked) return;
    if ((L.t += dt) < L.next) return;
    L.t = 0; L.next = 8 + Math.random() * 6; L.i++;
    if (L.emotes.length && L.i % 3 === 0) L.puppet.emote(L.emotes[(L.i / 3 | 0) % L.emotes.length]);
    else if (L.idles.length > 1) { L.puppet.map.idle = L.puppet.map.aim = L.idles[L.i % L.idles.length]; L.puppet.play('idle', true, .6); L.puppet.currentKey = 'idle'; }
  }
  /** Play an emote on the lobby operator (operator menu / post-match). */
  playEmote(clip, loop = false) {
    const p = this.ownLobby?.puppet; if (!p) return 0;
    const len = p.emote(clip, { loop, fade: .25 });
    if (loop) p.emoteLeft = 12; // dances loop for a while, then back to the lobby idle
    if (this.ownLobby) this.ownLobby.t = 0;
    return len;
  }

  updateEntryFx(dt) {
    if (!this.fxRing) {
      this.fxRing = new THREE.Mesh(new THREE.RingGeometry(.5, .58, 64), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, toneMapped: false, side: THREE.DoubleSide }));
      this.fxRing.rotation.x = -Math.PI / 2; this.fxRing.position.y = .01; this.fxRing.visible = false;
      this.fxLight = new THREE.PointLight(0xffffff, 0, 4, 1.5); this.fxLight.position.set(0, .4, .4);
      this.pivot.add(this.fxRing, this.fxLight);
    }
    const fx = this.entryFx;
    if (!fx) return;
    fx.t += dt;
    const k = Math.min(1, fx.t / (fx.soft ? .6 : 1.1));
    this.fxRing.visible = k < 1;
    this.fxRing.material.color.copy(fx.color);
    this.fxRing.material.opacity = (1 - k) * (fx.soft ? .5 : .95);
    this.fxRing.scale.setScalar(1 + k * (fx.soft ? 1.4 : 3));
    this.fxLight.color.copy(fx.color); this.fxLight.intensity = (1 - k) * (fx.soft ? 3 : 14);
    if (k >= 1) this.entryFx = null;
  }

  /**
   * v1.6 squad. members: [{ name, skin, level, you?, x?, mvp? }] — `you` is the main operator (lineup only).
   * mode 'lobby': two mates behind and beside the operator; 'lineup': everyone in a row facing the camera.
   */
  async setSquad(members = [], mode = 'lobby') {
    this.squadMembers = members; this.squadMode = mode;
    const you = members.find(m => m.you);
    this.youX = mode === 'lineup' ? (you?.x ?? 0) : 0;
    if (mode === 'lineup') { this.targetYaw = this.yaw = 0; this.focusTarget = this.focus = 0; }
    else { if (this.lobbyYaw != null) this.targetYaw = this.lobbyYaw; else this.targetYaw = 0; this.focusTarget = this.lobbyFocus || 0; }
    this.resize();
    if (!this.ready) return;
    const others = members.filter(m => !m.you);
    let tpl = null;
    try { tpl = await this.template('rifle', 'carbine'); } catch { /* bare hands */ }
    for (let i = 0; i < others.length; i++) {
      const m = others[i];
      let mate = this.mates[i];
      if (!mate) {
        const actor = new RiggedActor(this.library, 'bot', 'soldier', tpl);
        actor.group.traverse(o => { if (o.isMesh) o.castShadow = true; });
        actor.mixer.update(i * .7); // out of step
        mate = { actor, skin: null, pose: null }; this.mates.push(mate); this.squad.add(actor.group);
      }
      if (mate.skin !== m.skin) { mate.actor.setOperatorSkin(m.skin, { quality: 'medium', gear: true }); mate.skin = m.skin; }
      const pose = m.mvp ? 'Idle_FoldArms_Loop' : null; // the MVP crosses their arms
      if (mate.pose !== pose) { mate.actor.setIdleClip(this.library, pose); mate.pose = pose; if (mate.actor.gun) mate.actor.gun.visible = !pose; }
      mate.actor.group.visible = true;
    }
    for (let i = others.length; i < this.mates.length; i++) this.mates[i].actor.group.visible = false;
    this.placeSquad();
    // the player's own MVP pose in the line-up (restored by setOperator on the way back)
    if (you && mode === 'lineup' && this.actor) {
      const pose = you.mvp ? 'Idle_FoldArms_Loop' : getOperatorSkin(this.operatorSkin).lobbyIdle || null;
      this.actor.setIdleClip(this.library, pose);
      if (this.actor.gun) this.actor.gun.visible = !pose;
    } else if (mode === 'lobby' && this.operatorSkin) this.setOperator(this.operatorSkin, { silent: true });
  }
  placeSquad() {
    const others = this.squadMembers.filter(m => !m.you);
    others.forEach((m, i) => {
      const g = this.mates[i]?.actor.group; if (!g) return;
      if (this.squadMode === 'lineup') { g.position.set(m.x ?? 0, 0, 0); g.rotation.y = 0; }
      else { const side = i % 2 ? 1 : -1; g.position.set(side * .82, 0, -.95 - Math.floor(i / 2) * .6); g.rotation.y = side * .22; } // turned slightly outward (guns away from the operator)
    });
  }
  setSquadVisible(on) { this.squadVisible = !!on; }
  /** DOM layer for the floating name / level tags (lobby) or the cards (line-up anchor points). */
  setTagLayer(el) { if (this.tagLayer && this.tagLayer !== el) this.tagLayer.textContent = ''; this.tagLayer = el; this.tags = null; }
  /** Screen points (CSS px) above each member's head and at their feet, in member order. */
  squadPoints() {
    const W = innerWidth, H = innerHeight, v = new THREE.Vector3();
    const proj = (obj, y) => { obj.updateMatrixWorld(); v.set(0, y, 0).applyMatrix4(obj.matrixWorld).project(this.camera); return { x: (v.x + 1) / 2 * W, y: (1 - v.y) / 2 * H }; };
    let k = 0;
    return this.squadMembers.map(m => {
      const obj = m.you ? this.pivot : this.mates[k++]?.actor.group;
      if (!obj) return null;
      return { head: proj(obj, 2.0), feet: proj(obj, 0) };
    });
  }
  updateTags() {
    const layer = this.tagLayer; if (!layer) return;
    const show = this.squadVisible && this.squadMode === 'lobby' && this.focus < .1;
    layer.hidden = !show;
    if (!show) return;
    const members = this.squadMembers.filter(m => !m.you);
    if (!this.tags || this.tags.length !== members.length) {
      layer.textContent = '';
      this.tags = members.map(m => {
        const el = document.createElement('div'); el.className = 'squad-tag' + (m.lan ? ' lan' : '');
        const b = document.createElement('b'); const sm = document.createElement('small');
        el.append(b, sm); layer.append(el); return el;
      });
    }
    const pts = this.squadPoints().filter((_, i) => !this.squadMembers[i].you);
    members.forEach((m, i) => {
      const el = this.tags[i], p = pts[i]; if (!el || !p) return;
      el.querySelector('b').textContent = m.name;
      el.querySelector('small').textContent = m.levelText || '';
      // under the feet: above the head would run into the top bar on short landscape phones
      el.style.transform = `translate(${Math.round(p.feet.x)}px, ${Math.round(Math.min(innerHeight - 34, p.feet.y + 2))}px) translate(-50%, 0)`;
    });
  }

  setActive(active) {
    if (active === this.active) return;
    this.active = active;
    if (active) {
      this.clock.getDelta();
      this.resize();
      if (this.ready && this.showcaseDirty && this.pending) void this.setWeapon(...this.pending);
      void this.load();
    }
  }

  // Called from the game's animation loop instead of rendering the arena.
  render() {
    if (this.pendingOperator) this.applyPendingOperator();
    const dt = Math.min(.05, this.clock.getDelta());
    updateSkinFx(dt, .35 + .35 * Math.sin(performance.now() / 1400));
    this.yaw += (this.targetYaw - this.yaw) * (1 - Math.exp(-6 * dt));
    this.pivot.rotation.y = this.yaw;
    if (this.actor) {
      this.actor.update(dt, false, 0); this.updateOwnLobby(dt);
      syncSoldierLobbyGun(this); updateSoldierLobbyGun(this, dt);
    }
    const squadOn = this.squadVisible && (this.squadMode === 'lineup' || this.focus < .5);
    this.squad.visible = squadOn;
    if (squadOn) for (const m of this.mates) if (m.actor.group.visible) m.actor.update(dt, false, 0);
    this.updateEntryFx(dt);
    this.focus += (this.focusTarget - this.focus) * (1 - Math.exp(-5 * dt));
    const f = this.focus * this.focus * (3 - 2 * this.focus);
    // Smooth 3D lobby camera easing + gentle idle framing breath
    const tCam = performance.now() * 0.0007;
    const camEase = 1 - Math.exp(-6.5 * dt);
    const breathX = this.squadMode === 'lineup' ? 0 : Math.sin(tCam) * 0.045 * (1 - f * 0.7);
    const breathY = this.squadMode === 'lineup' ? 0 : Math.cos(tCam * 1.3) * 0.025 * (1 - f * 0.7);
    this.camera.position.x += (this.camPosGoal.x + breathX - this.camera.position.x) * camEase;
    this.camera.position.y += (this.camPosGoal.y + breathY - this.camera.position.y) * camEase;
    this.camera.position.z += (this.camPosGoal.z - 0.55 * f - this.camera.position.z) * camEase;
    this.camLookCur.lerp(this.camLookGoal, camEase);
    this.camera.lookAt(this.camLookCur);
    this.spin += dt * .45;
    this.showcase.visible = f > .02;
    this.showcase.scale.setScalar((.6 + .4 * f) * (this.showcaseFit || 1));
    this.showcaseSpin.rotation.set(.12 * Math.sin(this.spin * .7), this.spin + Math.PI / 2 + this.yaw, .05 * Math.sin(this.spin * .9));
    // showcase: the operator steps back and aside (behind the panel when framed by the view offset)
    this.pivot.position.z = -1.2 * f; this.pivot.position.x = this.squadMode === 'lineup' ? (this.youX || 0) : this.free ? -2.6 * f : (this.camera.aspect > 1.15 ? -.05 : 0) + (this.camera.aspect > 1.15 ? 2.2 : 0) * f;
    this.pivot.visible = this.free ? f < .6 : true;
    if (this.camera.aspect <= 1.15) this.pivot.visible = f < .5;
    this.gunLights[0].intensity = 9 * f; this.gunLights[1].intensity = 3 * f;
    const t = performance.now() / 1000;
    this.stripes.forEach((s, i) => { s.material.opacity = (.6 + .4 * Math.sin(t * 1.3 + i)) * (1 - .8 * f); s.material.transparent = true; });
    this.renderer.render(this.scene, this.camera);
    this.updateTags();
  }
}
