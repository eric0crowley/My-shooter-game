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
    const e = enemyMgr.enemies.find(x => x.alive && x.group.visible);
    if (!e) return;
    const yaw = camera.rotation.y;
    e.group.position.set(camera.position.x - Math.sin(yaw) * 5, 0, camera.position.z - Math.cos(yaw) * 5);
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
