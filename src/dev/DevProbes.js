// Dev-only match automation flags (?firedemo, ?slidedemo, ?emotedemo, etc.)
// extracted from src/main.js to keep the entry file under the line-count ratchet.
export function installDevMatchDemos({
  debugFlags, isRunning, isGameOver, getActiveMode,
  weapon, input, player, camera, world, enemyMgr, killFx, streakTracker, updateStreakButton,
  viewMode, ensurePlayerBody, getPlayerBodyCtl, emoteItem, playMatchEmote, assistLos,
  offerPerks, endGame, isTeamMode, getTeamState, getSnd, setDemoStick, runFeedDemo, THREE,
}) {
  if (!debugFlags) return;
  if (debugFlags.has('feeddemo')) runFeedDemo();
  if (debugFlags.has('firedemo')) {
    const burst = () => { if (!isRunning() || isGameOver()) return; weapon.setTrigger(true); setTimeout(() => weapon.setTrigger(false), +(debugFlags.get('firedemo') || 1400)); };
    setTimeout(burst, 1500); setInterval(burst, 3500);
  }
  if (debugFlags.has('inspectdemo')) setInterval(() => { if (isRunning() && !isGameOver()) weapon.inspect(); }, 3200);
  if (debugFlags.has('crouchdemo')) input.crouch = true;
  if (debugFlags.has('tpp')) { viewMode.set('tpp'); ensurePlayerBody(); }
  if (debugFlags.has('slidedemo')) setInterval(() => {
    if (!isRunning() || isGameOver()) return;
    setDemoStick(0, 1, 1.3); input.sprint = true;
    if (Math.floor(performance.now() / 250) % 12 === 0) input.crouch = true; else if (!player.sliding) input.crouch = false;
  }, 50);
  if (debugFlags.has('emotedemo')) {
    const c = debugFlags.get('emotedemo') || 'taunt';
    setInterval(() => {
      if (!isRunning() || isGameOver() || getPlayerBodyCtl()?.emoting) return;
      const e = emoteItem()?.emotes.find(x => x.clip === c || x.id === c);
      if (e) playMatchEmote(e);
    }, 3000);
  }
  if (debugFlags.has('slowflash')) weapon.flashDur = 0.5;
  if (debugFlags.has('slot')) setTimeout(() => weapon.switchTo(Math.max(0, (parseInt(debugFlags.get('slot'), 10) || 1) - 1)), 300);
  if (debugFlags.has('aimdemo')) weapon.setAim(true);
  if (debugFlags.has('jumpdemo')) {
    const at = +(debugFlags.get('jumpdemo') || 2.5) * 1000;
    let t0 = 0;
    const iv = setInterval(() => {
      if (!isRunning()) return;
      if (!t0) t0 = performance.now();
      const t = performance.now() - t0;
      if (t > at && t < at + 600) input.jump = true;
      else if (t >= at + 600) { input.jump = false; if (t > at + 4000) clearInterval(iv); }
    }, 16);
  }
  if (debugFlags.has('botfront')) {
    let spot = null, ran = 0;
    setInterval(() => {
      if (!isRunning() || isGameOver()) return;
      if ((ran += 50) < 1500) return;
      if (!spot) {
        const yaw = camera.rotation.y, eye = { x: camera.position.x, y: camera.position.y, z: camera.position.z };
        for (let d = +(debugFlags.get('botfront') || 8); d >= 2.5 && !spot; d -= 0.5) {
          const c = { x: eye.x - Math.sin(yaw) * d + Math.cos(yaw) * 0.25, y: 1.25, z: eye.z - Math.cos(yaw) * d - Math.sin(yaw) * 0.25 };
          if (assistLos(eye, c) && assistLos(eye, { ...c, y: 0.3 })) spot = c;
        }
        if (!spot) return;
      }
      const e = enemyMgr.enemies.find(x => x.alive && x.team !== 'ally');
      if (e) { e.group.position.set(spot.x, e.floorY || 0, spot.z); e.attackCooldown = 9; }
    }, 50);
  }
  if (debugFlags.has('stickdemo')) setInterval(() => { if (isRunning() && !isGameOver()) setDemoStick(0, 1, +(debugFlags.get('stickdemo') || 1.3)); }, 50);
  if (debugFlags.has('killfxdemo')) setInterval(() => {
    if (!isRunning() || isGameOver()) return;
    const e = enemyMgr.enemies.find(x => x.alive && x.group.visible && x.team !== 'ally')
      || enemyMgr.enemies.find(x => x.alive && x.group.visible);
    if (!e) return;
    const yaw = camera.rotation.y;
    const x = camera.position.x - Math.sin(yaw) * 5;
    const z = camera.position.z - Math.cos(yaw) * 5;
    const fy = Number.isFinite(player?.floorY) ? player.floorY : (world?.heightAt?.(x, z) ?? 0);
    e.floorY = fy;
    e.group.position.set(x, fy, z);
    e.group.rotation.y = yaw;
    e.takeDamage(9999, { part: 'body', from: camera.position.clone() });
    killFx.play(e, debugFlags.get('killfxdemo') || 'gold', 1.7);
  }, 3000);
  if (debugFlags.has('streakdemo')) setTimeout(() => { streakTracker.ready = [...streakTracker.selected]; updateStreakButton(); }, 1500);
  if (debugFlags.has('camat')) setTimeout(() => {
    const [x, z, yaw = 0, pitch = 0] = String(debugFlags.get('camat')).split(',').map(Number);
    player.reset(new THREE.Vector3(x, world.playerSpawn.y, z), 0);
    camera.rotation.set(pitch * Math.PI / 180, yaw * Math.PI / 180, 0, 'YXZ');
  }, 400);
  if (debugFlags.has('perkdemo')) setTimeout(() => { if (!isGameOver()) offerPerks(); }, 2500);
  if (debugFlags.has('endafter')) setTimeout(() => {
    if (isGameOver()) return;
    const mode = getActiveMode();
    const teamState = getTeamState();
    const snd = getSnd();
    if (isTeamMode(mode)) endGame({ team: teamState.score.ally > teamState.score.enemy ? 'win' : teamState.score.ally < teamState.score.enemy ? 'lose' : 'draw' });
    else if (mode === 'snd') endGame({ snd: snd.us >= snd.them ? 'win' : 'lose' });
    else endGame();
  }, 1000 * (+debugFlags.get('endafter') || 20));
  if (debugFlags.has('lowhp')) setTimeout(() => { if (!isGameOver()) player.damage(80); player.sinceDamage = -30; }, 1500);
}

// ?memlog (dev): memory snapshot every 2 s -> preview server /__log (readable even when the tab hangs)
export function installMemLogProbe({
  search = '', renderer, scene, getMenuStage, getRunning, getPlayerBodyCtl,
  fetchFn = globalThis.fetch, intervalMs = 2000, setIntervalFn = globalThis.setInterval,
} = {}) {
  if (!String(search).includes('memlog')) return false;
  const t0 = performance.now();
  const texBytes = (root) => {
    const seen = new Set(); let b = 0;
    root?.traverse?.(o => {
      for (const m of [].concat(o.material || [])) {
        for (const k of ['map', 'emissiveMap', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap']) {
          const t = m[k], im = t?.image;
          if (t && !seen.has(t) && im?.width) { seen.add(t); b += im.width * im.height * 4 * 1.33; }
        }
      }
    });
    return [seen.size, Math.round(b / 1048576)];
  };
  setIntervalFn(() => {
    const mem = performance.memory, inf = renderer?.info;
    let skinned = 0, own = 0;
    scene?.traverse?.(o => { if (o.isSkinnedMesh) skinned++; if (o.name === 'own-rig-body') own++; });
    const res = (performance.getEntriesByType?.('resource') || [])
      .filter(r => /\.(glb|ktx2|webp|png|jpg|bin)/.test(r.name))
      .sort((x, y) => y.decodedBodySize - x.decodedBodySize).slice(0, 6)
      .map(r => r.name.split('/').slice(-2).join('/') + ':' + Math.round(r.decodedBodySize / 1024) + 'K');
    const ms = getMenuStage?.()?.scene ? texBytes(getMenuStage().scene) : null;
    fetchFn?.('/__log', {
      method: 'POST',
      body: JSON.stringify({
        t: Math.round((performance.now() - t0) / 1000),
        running: !!getRunning?.(),
        heapMB: mem ? Math.round(mem.usedJSHeapSize / 1048576) : null,
        heapTotMB: mem ? Math.round(mem.totalJSHeapSize / 1048576) : null,
        geo: inf?.memory?.geometries, tex: inf?.memory?.textures, progs: inf?.programs?.length,
        tris: inf?.render?.triangles, calls: inf?.render?.calls, skinned, own,
        sceneTex: texBytes(scene), menuTex: ms, emote: getPlayerBodyCtl?.()?.emoteId || null, res,
      }),
    })?.catch?.(() => {});
  }, intervalMs);
  return true;
}

// ?layoutaudit (dev, with tools/preview-server.py): POST visible HUD/menu/touch element boxes to /__log.
export function installLayoutProbe({
  debugFlags, devShot, windowObj = globalThis.window, documentObj = globalThis.document,
  fetchFn = globalThis.fetch, setTimeoutFn = globalThis.setTimeout, getComputedStyleFn = globalThis.getComputedStyle,
} = {}) {
  if (!debugFlags?.has?.('layoutaudit')) return false;
  const SEL = '#hud *, #touch-controls *, #view-toggle, #radar, #kill-feed, #hud-editor, #start-screen .menu-topbar, #start-screen .menu-tab, #start-screen .menu-body, #start-screen .mode-card, #start-screen .map-card, #start-screen .menu-heading, #crosshair, #hit-marker, #streak-banner, #perk-picker, #zombie-shop-btn';
  if (windowObj) {
    windowObj.__rofAudit = (tag) => {
      const out = {
        tag,
        w: windowObj.innerWidth,
        h: windowObj.innerHeight,
        dpr: windowObj.devicePixelRatio,
        playing: documentObj.body.classList.contains('playing'),
        boxes: [],
      };
      for (const el of documentObj.querySelectorAll(SEL)) {
        const cs = getComputedStyleFn(el); const r = el.getBoundingClientRect();
        if (r.width < 2 || r.height < 2 || cs.visibility === 'hidden' || cs.display === 'none') continue;
        let op = 1;
        for (let e = el; e && e !== documentObj.body; e = e.parentElement) {
          const c = getComputedStyleFn(e); op *= +c.opacity;
          if (c.display === 'none' || c.visibility === 'hidden') { op = 0; break; }
        }
        if (op < .05) continue;
        const txt = (el.children.length ? '' : (el.textContent || '').trim().slice(0, 24));
        out.boxes.push({
          id: el.id || '',
          cls: String(el.className?.baseVal ?? el.className ?? '').split(' ').slice(0, 2).join('.'),
          tag: el.tagName.toLowerCase(),
          x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height),
          txt, op: +op.toFixed(2), z: cs.zIndex,
        });
      }
      fetchFn?.('/__log', { method: 'POST', body: JSON.stringify(out) })?.catch?.(() => {});
      try { if (devShot) devShot.pending = 'audit-' + tag; } catch { /* shots off */ }
      return out;
    };
    setTimeoutFn(() => windowObj.__rofAudit('menu'), 3000);
    if (debugFlags.has('autostart')) setTimeoutFn(() => windowObj.__rofAudit('game'), +(debugFlags.get('autodelay') || 0) + 5000);
  }
  return true;
}

// ?shots (dev): L dumps menu operator gear vs body; K/J/B run blood and mesh visibility probes.
export function installShotProbes({
  debugFlags, camera, getMenuStage, shotEffects, preferences, THREE,
  windowObj = globalThis.window, addEventListenerFn = globalThis.addEventListener, fetchFn = globalThis.fetch,
} = {}) {
  if (!debugFlags?.has?.('shots')) return false;
  const logFn = (o) => fetchFn?.('/__log', { method: 'POST', body: typeof o === 'string' ? o : JSON.stringify(o) });
  if (windowObj) windowObj.__rofLog = logFn;
  addEventListenerFn?.('keydown', (e) => {
    if (e.code === 'KeyB') {
      const d = new THREE.Vector3(); camera.getWorldDirection(d); d.y = 0; d.normalize();
      const pt = camera.position.clone().addScaledVector(d, 3); pt.y = Math.max(.9, camera.position.y - .5);
      for (let k = 0; k < 3; k++) shotEffects.bloodHit(pt, d, { gore: preferences.gore, headshot: k === 0, kill: true, floorY: 0 });
      return;
    }
    const menuStage = getMenuStage?.();
    if (e.code === 'KeyK') { const g = menuStage?.actor?.model?.getObjectByName('operator-gear'); if (g) g.material = new THREE.MeshBasicMaterial({ color: 0x00ff00 }); return; }
    if (e.code === 'KeyJ') { menuStage?.actor?.model?.traverse(o => { if (o.isSkinnedMesh && o.name !== 'operator-gear') o.visible = !o.visible; }); return; }
    if (e.code !== 'KeyL') return;
    const model = menuStage?.actor?.model; if (!model) return;
    model.updateMatrixWorld(true);
    const out = { meshes: [] }; const v = new THREE.Vector3();
    model.traverse(o => {
      if (o.isSkinnedMesh) {
        const p = [];
        for (const i of [0, 30, 100]) {
          if (i >= o.geometry.attributes.position.count) continue;
          v.fromBufferAttribute(o.geometry.attributes.position, i);
          const b = v.toArray();
          o.applyBoneTransform(i, v);
          v.applyMatrix4(o.matrixWorld);
          p.push({ i, bind: b.map(x => +x.toFixed(3)), world: v.toArray().map(x => +x.toFixed(3)) });
        }
        out.meshes.push({
          name: o.name,
          bindMode: o.bindMode,
          bindMatrix: o.bindMatrix.elements.map(x => +x.toFixed(3)),
          matrixWorld: o.matrixWorld.elements.map(x => +x.toFixed(3)),
          parent: o.parent?.name,
          sameSkel: o.skeleton === model.getObjectByName('operator-gear')?.skeleton,
          p,
        });
      }
    });
    logFn(out);
  });
  return true;
}
