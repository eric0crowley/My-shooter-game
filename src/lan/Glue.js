import { guestSpawn, seedGuestMovement } from './Spawn.js';
import { resolveGuestAction } from './HostCombat.js';
// LAN & Relay lobby/session glue extracted from src/main.js (step 4 of docs/MAIN-SPLIT-FA.md).
import { resolveReloadPhase } from '../player/ReloadHands.js';
import { LagCompensationHistory, PeerRateValidator, NetMetricsTracker } from '../net/Netcode.js';

const VALID_RELOAD_PHASES = new Set(['idle', 'start', 'release', 'mag-out', 'mag-in', 'bolt', 'regrip']);

export function toAsciiDigits(value) {
  return String(value).replace(/[۰-۹]/g, (digit) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit)));
}

export function makePlayerState(id, name, state, { worldBounds, maxHealth, worldMaxY = 24, clamp }) {
  const x = Number(state?.x);
  const y = Number(state?.y);
  const z = Number(state?.z);
  const yaw = Number(state?.yaw);
  const pitch = Number(state?.pitch);
  if (![x, y, z, yaw, pitch].every(Number.isFinite)) return null;
  const maxY = typeof worldMaxY === 'number' && Number.isFinite(worldMaxY) ? worldMaxY : 24;
  const clampedY = clamp(y, 0.5, maxY);
  const rawFeet = Number(state?.feetY);
  const feetY = Number.isFinite(rawFeet)
    ? clamp(rawFeet, Math.max(0, clampedY - 1.9), clampedY - .5)
    : clamp(clampedY - (state.crouch === true ? 1.12 : 1.7), 0, maxY - 0.5);
  return {
    id,
    name: String(name || 'بازیکن').slice(0, 20),
    x: clamp(x, -worldBounds + 0.5, worldBounds - 0.5),
    y: clampedY,
    feetY,
    z: clamp(z, -worldBounds + 0.5, worldBounds - 0.5),
    yaw,
    pitch: clamp(pitch, -Math.PI / 2, Math.PI / 2),
    health: clamp(Number(state.health) || 0, 0, maxHealth),
    weapon: String(state.weapon || '').slice(0, 24),
    alive: state.alive !== false,
    crouch: state.crouch === true,
    onGround: state.onGround !== false,
    aiming: state.aiming === true,
    reloading: state.reloading === true,
    reloadPhase: VALID_RELOAD_PHASES.has(state.reloadPhase) ? state.reloadPhase : 'idle',
    reloadProgress: Number.isFinite(Number(state.reloadProgress)) ? clamp(Number(state.reloadProgress), 0, 1) : 0,
    reloadTotal: Number.isFinite(Number(state.reloadTotal)) && Number(state.reloadTotal) > 0.05 ? clamp(Number(state.reloadTotal), 0.1, 10) : 1.4,
    operatorSkin: typeof state.operatorSkin === 'string' ? state.operatorSkin.slice(0, 32) : '',
    sliding: state.sliding === true,
    sprint: state.sprint === true,
    shots: Math.max(0, Math.min(1e9, Math.floor(Number(state.shots) || 0))),
  };
}

export function buildLocalPlayerState({ localLanId, localPlayerName, localShotCount, player, weapon, input, operatorSkin = '' }) {
  const eye = typeof player.eyeNow === 'function' ? player.eyeNow() : (player.eyeHeight || 1.7);
  const cur = weapon.current || {};
  const isReloading = !!(cur.reloading ?? weapon.reloading);
  const reload = resolveReloadPhase({
    reloading: isReloading,
    reloadRemaining: cur.reloadRemaining,
    reloadTotal: cur.reload,
    weaponId: cur.id,
  });
  return {
    id: localLanId,
    name: localPlayerName,
    x: player.camera.position.x,
    y: player.camera.position.y,
    feetY: Math.max(0, player.camera.position.y - eye),
    z: player.camera.position.z,
    yaw: player.camera.rotation.y,
    pitch: player.camera.rotation.x,
    health: player.health,
    weapon: cur.id || '',
    alive: player.alive,
    crouch: (player.crouchBlend || 0) > 0.5,
    onGround: player.onGround !== false,
    aiming: (weapon.aimBlend || 0) > 0.2 || !!weapon.triggerDown,
    reloading: isReloading,
    reloadPhase: reload.phase,
    reloadProgress: Number(reload.progress.toFixed(3)),
    reloadTotal: Number.isFinite(cur.reload) && cur.reload > 0.05 ? cur.reload : 1.4,
    operatorSkin: operatorSkin ? String(operatorSkin).slice(0, 32) : '',
    shots: localShotCount,
    sliding: !!player.sliding,
    sprint: !!input.sprint,
  };
}

export function buildLanPlayersSnapshot(localState, remotePlayerStates, maxPlayers = 12) {
  // Build up to maxPlayers (12 total) without spreading the map into a throwaway array.
  const out = [localState];
  for (const state of remotePlayerStates.values()) {
    if (out.length >= maxPlayers) break;
    out.push(state);
  }
  return out;
}

export function createEnemyTargetsResolver({ player, isHostStarted, remotePlayerStates, lanPeers, lanTransport, Vec3 }) {
  const solo = [player];
  const lanTargets = [player];
  const pool = new Map();
  return function getEnemyTargets() {
    const active = isHostStarted();
    // Retire cached actors when a peer leaves or dies. AI can still hold
    // references between target scans, including across a rematch.
    for (const [id, actor] of pool) {
      if (!active || !remotePlayerStates.get(id)?.alive || actor.peer !== lanPeers.get(id) || !actor.peer.joined) {
        actor.alive = false;
        pool.delete(id);
      }
    }
    if (!active) return solo;
    lanTargets.length = 1;
    for (const [peerId, state] of remotePlayerStates) {
      const peer = lanPeers.get(peerId);
      if (!state.alive || !peer?.joined) continue;
      let entry = pool.get(peerId);
      if (!entry) {
        entry = {
          peer, alive: true,
          camera: { position: new Vec3(state.x, state.y, state.z) },
          damage(amount, source) {
            const current = remotePlayerStates.get(peerId);
            if (!entry.alive || !current?.alive || !peer.joined || lanPeers.get(peerId) !== peer) return;
            if (!Number.isFinite(amount) || amount <= 0) return;
            current.health = Math.max(0, current.health - amount);
            current.alive = current.health > 0;
            entry.alive = current.alive;
            const src = source && Number.isFinite(source.x) && Number.isFinite(source.z)
              ? {
                x: Math.round(source.x * 100) / 100,
                y: Math.round((source.y || 0) * 100) / 100,
                z: Math.round(source.z * 100) / 100,
              }
              : null;
            void lanTransport.sendTo(peerId, src ? { type: 'playerDamage', amount, source: src } : { type: 'playerDamage', amount }).catch(() => {});
          },
        };
        pool.set(peerId, entry);
      } else {
        entry.camera.position.set(state.x, state.y, state.z);
      }
      lanTargets.push(entry);
    }
    return lanTargets;
  };
}

export async function processHostLanMessage(peerId, message, ctx) {
  if (!peerId || !message || typeof message.type !== 'string') return;
  const maxGuests = Number.isInteger(ctx.maxGuests) && ctx.maxGuests > 0 ? ctx.maxGuests : 4;
  const peer = ctx.lanPeers.get(peerId);
  const nowMs = ctx.nowMs?.() ?? Date.now();
  if (message.type === 'join') {
    const requestedId = (typeof message.playerId === 'string' ? message.playerId : peerId).slice(0, 60).trim();
    if (!requestedId || requestedId === 'host' || (peer?.joined && peer.playerId !== requestedId)) return;
    for (const other of ctx.lanPeers.values()) {
      if (other !== peer && other.joined && other.playerId === requestedId) return;
    }
    const joinedPeer = peer || { id: peerId, joined: false, name: 'مهمان' };
    joinedPeer.joined = true;
    joinedPeer.name = String(message.name || 'مهمان').slice(0, 20);
    joinedPeer.playerId = requestedId;
    const usedSlots = new Set();
    for (const [id, other] of ctx.lanPeers) {
      if (id !== peerId && Number.isInteger(other?.spawnSlot)) usedSlots.add(other.spawnSlot);
    }
    let slot = joinedPeer.spawnSlot;
    if (!Number.isInteger(slot) || slot < 1 || slot > maxGuests || usedSlots.has(slot)) {
      slot = 1;
      while (slot <= maxGuests && usedSlots.has(slot)) slot++;
      if (slot > maxGuests) {
        ctx.lanPeers.delete(peerId);
        ctx.renderLanPlayers();
        try { await ctx.lanTransport.sendTo(peerId, { type: 'roomFull', maxPlayers: maxGuests + 1 }); } catch {}
        const closeOverflow = () => {
          if (!ctx.lanPeers.has(peerId)) void ctx.lanTransport.disconnectPeer?.(peerId).catch(() => {});
        };
        if (typeof setTimeout === 'function') setTimeout(closeOverflow, 80);
        else closeOverflow();
        return;
      }
    }
    joinedPeer.spawnSlot = slot;
    ctx.lanPeers.set(peerId, joinedPeer);
    ctx.renderLanPlayers();
    try {
      await ctx.lanTransport.sendTo(peerId, {
        type: 'welcome',
        name: ctx.localPlayerName,
        spawnSlot: joinedPeer.spawnSlot,
        map: ctx.currentMapId,
        maxGuests,
      });
      if (ctx.lanMatchStarted) {
        if (!message.resuming) await ctx.lanTransport.sendTo(peerId, { type: 'start', mode: ctx.activeMode, map: ctx.currentMapId });
        await ctx.lanTransport.sendTo(peerId, {
          type: 'state',
          seq: ctx.stateSeq || 0,
          ts: nowMs,
          game: ctx.enemyMgr.getNetworkState(),
          players: ctx.getLanPlayersSnapshot(),
        });
      }
    } catch (error) {
      ctx.setLanStatus(error?.message || 'ارسال اطلاعات اتاق به مهمان ناموفق بود.', true);
    }
    return;
  }

  if (message.type === 'ping' && peer?.joined) {
    try {
      await ctx.lanTransport.sendTo(peerId, { type: 'pong', t: Number(message.t) || 0, seq: ctx.stateSeq || 0 });
    } catch { /* ignore transient send failure */ }
    return;
  }

  if (message.type === 'player' && peer?.joined && message.state) {
    if (ctx.lanMatchStarted === false) return;
    peer.lastPoseAt = -Infinity;
    const playerId = peer.playerId || peerId;
    let state = ctx.makePlayerState(playerId, peer.name, message.state);
    if (state) {
      const previous = ctx.remotePlayerStates.get(peerId);
      state.health = previous?.health ?? ctx.player.maxHealth;
      state.alive = previous?.alive ?? true;
      if (ctx.rateValidator) {
        const requested = state;
        state = ctx.rateValidator.validateMovement(peerId, requested, nowMs, ctx.colliders);
        const target = state || ctx.rateValidator.entry(peerId).lastPos;
        const seq = message.state.poseSeq;
        if (target && Number.isSafeInteger(seq) && seq > 0 && nowMs >= (peer.correctAfter ?? 0) &&
            (!state || Math.hypot(target.x-requested.x,target.y-requested.y,target.z-requested.z) > .35)) {
          peer.correctAfter = nowMs + 250;
          const {x,y,z} = target;
          try { void ctx.lanTransport.sendTo(peerId,{type:'poseCorrection',seq,x,y,z}).catch(()=>{}); } catch { /* retry on next divergent pose */ }
        }
      }
      if (!state) return;
      ctx.remotePlayerStates.set(peerId, state);
      peer.lastPoseAt = nowMs;
    }
    return;
  }

  if ((message.type === 'fire' || message.type === 'reload' || message.type === 'throw') && ctx.lanMatchStarted && peer?.joined) {
    if (ctx.running === false || !Number.isFinite(peer.lastPoseAt) || nowMs - peer.lastPoseAt > 500) return;
    // Use the host simulation clock so pauses cannot complete a reload.
    const simMs = Number.isFinite(ctx.enemyMgr?.elapsed) ? ctx.enemyMgr.elapsed * 1000 : nowMs;
    resolveGuestAction(ctx, peer, ctx.remotePlayerStates.get(peerId), message, simMs);
    return;
  }

  // No guest-authorized healing. Only a host-resolved interaction can grant HP.
  if (message.type === 'leave') {
    ctx.rateValidator?.drop?.(peerId);
    ctx.removeLanPeer(peerId);
  }
}

export function checkLanMapMismatch(hostMap, ctx) {
  if (!hostMap || hostMap === ctx.currentMapId) return false;
  if (ctx.MAPS.some((m) => m.id === hostMap)) {
    const parsedInput = ctx.parseLanQrPayload(toAsciiDigits(ctx.lanHostInput.value).trim());
    const host = ctx.lastLanTarget?.host || parsedInput?.host || '';
    const port = ctx.lastLanTarget?.port || parsedInput?.port || ctx.DEFAULT_PORT;
    if (host) {
      const nextUrl = ctx.lanLobbyReloadUrl(ctx.location.href, hostMap, { host, port, map: hostMap }, ctx.sessionStore);
      void ctx.closeLanSession(false).finally(() => { ctx.location.replace(nextUrl); });
      return true;
    }
  }
  const name = ctx.MAPS.find((m) => m.id === hostMap)?.name || hostMap;
  ctx.setLanStatus(`میزبان روی نقشهٔ «${name}» است. از تب «بازی» همان نقشه را انتخاب کن و دوباره وصل شو.`, true);
  return true;
}

export function processClientLanMessage(message, ctx) {
  if (!message || typeof message.type !== 'string') return;
  const maxGuests = Number.isInteger(ctx.maxGuests) ? ctx.maxGuests : 11;
  if (message.type === 'welcome') {
    ctx.localSpawnSlot = ctx.clamp(Math.floor(Number(message.spawnSlot) || 1), 1, maxGuests);
    if (ctx.lanMapMismatch(message.map)) return;
    ctx.setLanStatus(`${String(message.name || 'میزبان').slice(0, 20)} را پیدا کردی؛ منتظر شروع بازی بمان.`);
  } else if (message.type === 'pong') {
    ctx.netMetrics?.recordPong?.(Number(message.t), ctx.nowMs?.() ?? Date.now());
    ctx.clearReconnectTimer?.();
  } else if (message.type === 'poseCorrection' && ctx.lanMatchStarted && !ctx.gameOver && ctx.player.alive) {
    const {seq,x,y,z} = message;
    const stream = ctx.poseStream;
    if (!stream || !Number.isSafeInteger(seq) || seq <= stream.ignoreThrough || seq > stream.sent ||
        ![x,y,z].every(Number.isFinite) || Math.max(Math.abs(x),Math.abs(z)) > ctx.world.bounds || y < .5 || y > ctx.worldMaxY) return;
    // All poses already in flight predate the snap. Never replay their corrections.
    stream.ignoreThrough = stream.sent;
    const p = ctx.player;
    p.camera.position.set(x,y,z);
    p.vel.set(0,0,0);
    p.mantle = null;
    p.slideTime = p.jumpBuffer = p.coyote = 0;
    p.onGround = false; // normal physics resolves support next tick without resetting health
  } else if (message.type === 'playerDamage' && ctx.lanMatchStarted) {
    const amount = message.amount;
    if (Number.isFinite(amount) && amount > 0 && amount <= (ctx.player.maxHealth || 100)) {
      ctx.player.damage(
        amount,
        message.source && Number.isFinite(message.source.x) && Number.isFinite(message.source.z)
          ? { x: message.source.x, y: Number(message.source.y) || 0, z: message.source.z }
          : null,
      );
      ctx.updateHud();
    }
  } else if (message.type === 'start') {
    if (ctx.lanMapMismatch(message.map)) return;
    ctx.startLanMatch(message.mode);
  } else if (message.type === 'state' && ctx.lanMatchStarted) {
    if (ctx.gameOver || !Array.isArray(message.game?.enemies) || !Array.isArray(message.players)) return;
    if (ctx.netMetrics && ctx.netMetrics.recordSequence(message.seq) === false) return;
    ctx.clearReconnectTimer?.();
    if (message.game) ctx.enemyMgr.applyNetworkState(message.game);
    ctx.remotePlayerStates.clear();
    if (Array.isArray(message.players)) {
      for (const remote of message.players.slice(0, maxGuests + 1)) {
        if (!remote || typeof remote.id !== 'string') continue;
        const state = ctx.makePlayerState(remote.id, remote.name, remote);
        if (state) ctx.remotePlayerStates.set(state.id, state);
      }
    }
    ctx.updateHud();
  } else if (message.type === 'end') {
    if (ctx.lanMatchStarted && !ctx.gameOver) {
      if (ctx.pauseScreen) ctx.pauseScreen.style.display = 'none';
      ctx.endGame();
    }
  } else if (message.type === 'roomFull') {
    const cap = Number.isInteger(message.maxPlayers) ? message.maxPlayers : 5;
    void ctx.handleLanDisconnected(`اتاق شبکهٔ محلی پر است (حداکثر ${cap} بازیکن).`);
  } else if (message.type === 'roomClosed') {
    void ctx.handleLanDisconnected('میزبان بازی را بست.');
  }
}

export function createLanGlue(deps) {
  const {
    THREE,
    document,
    location,
    window,
    sessionStore,
    preferenceStorage,
    MAPS,
    DEFAULT_PORT,
    world,
    worldMaxY,
    player,
    weapon,
    input,
    enemyMgr,
    networkPlayers,
    lanTransport,
    soundEffects,
    canRender,
    recoverDailyProgress,
    resetGame,
    enterGame,
    requestGamePointerLock,
    updateHud,
    clearInput,
    showMainMenu,
    showError,
    endGame,
    getPostMatch,
    isTouchDevice,
    combatFeed,
    getLang,
    lanPeers,
    remotePlayerStates,
    state,
    dom,
    helpers,
  } = deps;

  const {
    startScreen,
    lanScreen,
    lanStatus,
    lanHostSetup,
    lanJoinSetup,
    lanAddressValue,
    lanHostInput,
    lanPlayerList,
    lanStartMatchButton,
    pauseScreen,
    overScreen,
    errorEl,
  } = dom;

  const {
    parseLanQrPayload,
    takePendingLanRejoin,
    lanLobbyReloadUrl,
    createLanUiController,
    runRelayLobbyAction,
    oneShotLanRejoin,
  } = helpers;

  const clamp = THREE.MathUtils.clamp;
  let lastLanTarget = null;
  let lanUi = null;
  const maxGuests = 11;
  const lagHistory = new LagCompensationHistory();
  const rateValidator = new PeerRateValidator();
  const netMetrics = new NetMetricsTracker();
  const netStatsEl = document?.getElementById?.('net-stats') || null;
  let stateSeq = 0;
  const poseStream = {sent:0, ignoreThrough:0};
  let pingTimer = 0;
  let reconnectTimer = null;

  function renderNetStats() {
    if (!netStatsEl) return;
    const active = !!state.lanRole && !!state.lanMatchStarted && !state.gameOver;
    netStatsEl.style.display = active ? '' : 'none';
    if (!active) return;
    if (state.lanRole === 'host') {
      netStatsEl.dataset.quality = 'good';
      netStatsEl.textContent = `HOST · ${1 + lanPeers.size}/${maxGuests + 1}`;
      return;
    }
    netStatsEl.dataset.quality = netMetrics.quality();
    netStatsEl.textContent = netMetrics.format(typeof getLang === 'function' ? getLang() : 'fa');
  }

  function clearReconnectTimer() {
    if (reconnectTimer !== null) {
      window.clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    netMetrics.reconnecting = false;
  }

  function setLanStatus(message, isError = false) {
    lanStatus.textContent = message;
    lanStatus.classList.toggle('error', isError);
  }

  function renderLanPlayers() {
    lanPlayerList.replaceChildren();
    const hostEntry = document.createElement('div');
    hostEntry.className = 'lan-player-entry';
    hostEntry.textContent = 'میزبان · این گوشی';
    lanPlayerList.append(hostEntry);
    for (const peer of lanPeers.values()) {
      const entry = document.createElement('div');
      entry.className = 'lan-player-entry';
      entry.textContent = peer.joined ? `${peer.name} · آماده` : 'گوشی متصل شد؛ در حال ورود…';
      lanPlayerList.append(entry);
    }
    lanStartMatchButton.disabled = ![...lanPeers.values()].some((peer) => peer.joined);
  }

  function openLanLobby(role) {
    state.lanRole = role;
    state.localLanId = role === 'host'
      ? 'host'
      : `guest-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
    state.localPlayerName = role === 'host' ? 'میزبان' : 'مهمان';
    state.localSpawnSlot = 0;
    state.lanMatchStarted = false;
    lanPeers.clear();
    remotePlayerStates.clear();
    networkPlayers.clear();
    startScreen.style.display = 'none';
    lanScreen.style.display = 'flex';
    lanHostSetup.hidden = role !== 'host';
    lanJoinSetup.hidden = role !== 'client';
    lanAddressValue.textContent = 'در حال آماده‌سازی…';
    renderLanPlayers();
    if (!lanTransport.available) {
      setLanStatus('شبکهٔ محلی در پیش‌نمایش وب فعال نیست؛ برای این قابلیت باید APK را روی اندروید نصب کنی.', true);
      return;
    }
    setLanStatus(role === 'host'
      ? 'در حال شروع میزبان شبکهٔ محلی…'
      : 'IP میزبان را وارد کن؛ هر دو گوشی باید روی یک وای‌فای باشند.');
  }

  async function startLanHost() {
    void soundEffects.unlock().catch(() => {});
    lanTransport.setMode('lan');
    openLanLobby('host');
    lanUi.updateHostQr('', DEFAULT_PORT);
    await lanUi.refreshPreflight();
    if (!lanTransport.available) return;
    try {
      await lanListenersReady;
      const result = await lanTransport.startHost(DEFAULT_PORT);
      lanAddressValue.textContent = `${result.address}:${result.port}`;
      lanUi.updateHostQr(result.address, result.port);
      setLanStatus(result.address === '127.0.0.1'
        ? 'هات‌اسپات یا وای‌فای را روشن کن تا QR و IP ساخته شود.'
        : 'میزبان آماده است؛ بقیه به هات‌اسپات وصل شوند و بارکد QR را اسکن کنند.');
    } catch (error) {
      setLanStatus(error?.message || 'شروع میزبان شبکهٔ محلی ناموفق بود.', true);
    }
  }

  function openLanJoin() {
    void soundEffects.unlock().catch(() => {});
    lanTransport.setMode('lan');
    openLanLobby('client');
    void lanUi.refreshPreflight();
    if (lanTransport.available) lanHostInput.focus();
  }

  async function connectToLanHost(scanned = null) {
    void soundEffects.unlock().catch(() => {});
    if (!lanTransport.available) {
      setLanStatus('اتصال LAN فقط از داخل APK اندروید ممکن است.', true);
      return;
    }
    const raw = scanned ? scanned.host : toAsciiDigits(lanHostInput.value).trim();
    const parsed = scanned || parseLanQrPayload(raw);
    const host = parsed?.host || raw;
    const port = parsed?.port || DEFAULT_PORT;
    if (!host) {
      setLanStatus('بارکد QR را اسکن کن یا IP میزبان را وارد کن.', true);
      lanHostInput.focus();
      return;
    }
    lastLanTarget = { host, port };
    if (parsed?.map && parsed.map !== state.currentMapId && MAPS.some((m) => m.id === parsed.map)) {
      location.replace(lanLobbyReloadUrl(location.href, parsed.map, { host, port, map: parsed.map }, sessionStore));
      return;
    }
    const button = document.getElementById('lan-connect-btn');
    if (button) button.disabled = true;
    setLanStatus('در حال اتصال به میزبان…');
    try {
      await lanListenersReady;
      await lanTransport.connect(host, port);
      if (state.lanRole !== 'client') {
        try { await lanTransport.close('client'); } catch {}
        return;
      }
      state.localPlayerName = 'مهمان';
      await lanTransport.send({ type: 'join', playerId: state.localLanId, name: state.localPlayerName });
      setLanStatus('وصل شدی؛ منتظر شروع بازی از سوی میزبان بمان.');
    } catch (error) {
      if (lanTransport.role === 'client') {
        try { await lanTransport.close('client'); } catch {}
      }
      setLanStatus(error?.message || 'اتصال انجام نشد؛ وای‌فای و IP میزبان را بررسی کن.', true);
    } finally {
      if (button) button.disabled = false;
    }
  }

  const makePlayer = (id, name, playerState) => makePlayerState(id, name, playerState, {
    worldBounds: world.bounds,
    maxHealth: player.maxHealth,
    worldMaxY,
    clamp,
  });

  const getLocalPlayerState = () => ({poseSeq: ++poseStream.sent, ...buildLocalPlayerState({
    localLanId: state.localLanId,
    localPlayerName: state.localPlayerName,
    localShotCount: state.localShotCount,
    player,
    weapon,
    input,
    operatorSkin: deps.getOperatorSkinId?.() || '',
  })});

  const getLanPlayersSnapshot = () => buildLanPlayersSnapshot(getLocalPlayerState(), remotePlayerStates);

  const getEnemyTargets = createEnemyTargetsResolver({
    player,
    isHostStarted: () => state.lanRole === 'host' && state.lanMatchStarted,
    remotePlayerStates,
    lanPeers,
    lanTransport,
    Vec3: THREE.Vector3,
  });

  async function closeLanSession(notifyPeers = true) {
    clearReconnectTimer();
    poseStream.ignoreThrough = poseStream.sent;
    netMetrics.reset();
    lagHistory.clear();
    rateValidator.clear();
    renderNetStats();
    const role = state.lanRole;
    if (!role) return;
    state.lanRole = null;
    state.lanMatchStarted = false;
    if (notifyPeers && lanTransport.available) {
      try { await lanTransport.send({ type: role === 'host' ? 'roomClosed' : 'leave' }); } catch {}
    }
    try { await lanTransport.close(role); } catch {}
    lanPeers.clear();
    remotePlayerStates.clear();
    networkPlayers.clear();
  }

  async function leaveLanLobby() {
    lanUi.stopScanner();
    await closeLanSession();
    lanScreen.style.display = 'none';
    showMainMenu();
  }

  function startLanMatch(mode) {
    if (!canRender() || state.retryMatchReward || !recoverDailyProgress()) return;
    const role = state.lanRole;
    if (!role) return;
    state.activeMode = mode === 'zombie' ? 'zombie' : 'training';
    state.lanMatchStarted = true;
    state.localShotCount = 0;
    for (const peer of lanPeers.values()) { peer.combat = null; peer.lastPoseAt = -Infinity; }
    pauseScreen.style.display = 'none';
    getPostMatch()?.close();
    if (overScreen) overScreen.style.display = 'none';
    remotePlayerStates.clear();
    clearReconnectTimer();
    poseStream.ignoreThrough = poseStream.sent;
    netMetrics.reset();
    lagHistory.clear();
    rateValidator.clear();
    stateSeq = 0;
    pingTimer = 0;
    resetGame(state.activeMode);
    if (role === 'host') seedGuestMovement(world, lanPeers, rateValidator, Date.now());
    state.loadingMatchPrepared = true;
    enemyMgr.networkClient = role === 'client';
    if (role === 'client') {
      const spawn = guestSpawn(world, state.localSpawnSlot);
      player.reset(spawn, world.playerSpawnYaw || 0);
    }
    lanScreen.style.display = 'none';
    if (isTouchDevice) enterGame();
    else requestGamePointerLock();
    updateHud();
  }

  async function startHostedMatch() {
    if (state.lanRole !== 'host' || ![...lanPeers.values()].some((peer) => peer.joined)) {
      setLanStatus('برای شروع، دست‌کم یک گوشی مهمان باید وصل شود.', true);
      return;
    }
    try {
      await lanTransport.send({ type: 'start', mode: state.selectedLanMode, map: state.currentMapId });
      startLanMatch(state.selectedLanMode);
    } catch (error) {
      setLanStatus(error?.message || 'شروع بازی شبکه‌ای ناموفق بود.', true);
    }
  }

  function removeLanPeer(peerId) {
    rateValidator.drop(peerId);
    lanPeers.delete(peerId);
    remotePlayerStates.delete(peerId);
    renderLanPlayers();
    renderNetStats();
    updateHud();
  }

  const hostCtx = {
    get colliders() { return world.colliders; }, grenades: deps.grenades, barrels: deps.barrels, ballistics: deps.ballistics,
    get gameOver() { return state.gameOver; },
    get running() { return state.running; },
    lanPeers,
    remotePlayerStates,
    enemyMgr,
    player,
    lanTransport,
    maxGuests,
    lagHistory,
    rateValidator,
    get stateSeq() { return stateSeq; },
    get lanMatchStarted() { return state.lanMatchStarted; },
    get localPlayerName() { return state.localPlayerName; },
    get currentMapId() { return state.currentMapId; },
    get activeMode() { return state.activeMode; },
    get remoteDamage() { return state.remoteDamage; },
    set remoteDamage(v) { state.remoteDamage = v; },
    renderLanPlayers,
    getLanPlayersSnapshot,
    makePlayerState: makePlayer,
    setLanStatus,
    removeLanPeer,
  };

  async function handleHostMessage(peerId, message) {
    return processHostLanMessage(peerId, message, hostCtx);
  }

  function lanMapMismatch(hostMap) {
    return checkLanMapMismatch(hostMap, {
      currentMapId: state.currentMapId,
      MAPS,
      parseLanQrPayload,
      lanHostInput,
      lastLanTarget,
      DEFAULT_PORT,
      lanLobbyReloadUrl,
      location,
      sessionStore,
      closeLanSession,
      setLanStatus,
    });
  }

  async function handleLanDisconnected(message = 'ارتباط شبکهٔ محلی قطع شد.') {
    clearReconnectTimer();
    poseStream.ignoreThrough = poseStream.sent;
    netMetrics.reset();
    lagHistory.clear();
    rateValidator.clear();
    const role = state.lanRole;
    if (!role) return;
    state.lanRole = null;
    state.lanMatchStarted = false;
    state.running = false;
    state.gameOver = true;
    renderNetStats();
    clearInput();
    document.body.classList.remove('playing');
    pauseScreen.style.display = 'none';
    overScreen.style.display = 'none';
    lanScreen.style.display = 'none';
    showMainMenu();
    networkPlayers.clear();
    remotePlayerStates.clear();
    lanPeers.clear();
    try { await lanTransport.close(role); } catch {}
    showError(message);
    window.setTimeout(() => { errorEl.style.display = 'none'; }, 5000);
  }

  const clientCtx = {
    poseStream, world, worldMaxY: deps.worldMaxY ?? 24,
    clamp,
    enemyMgr,
    player,
    remotePlayerStates,
    pauseScreen,
    maxGuests,
    netMetrics,
    clearReconnectTimer,
    get localSpawnSlot() { return state.localSpawnSlot; },
    set localSpawnSlot(v) { state.localSpawnSlot = v; },
    get lanMatchStarted() { return state.lanMatchStarted; },
    get gameOver() { return state.gameOver; },
    lanMapMismatch,
    setLanStatus,
    updateHud,
    startLanMatch,
    makePlayerState: makePlayer,
    endGame,
    handleLanDisconnected,
  };

  function handleClientMessage(message) {
    return processClientLanMessage(message, clientCtx);
  }

  async function handleLanMessage(event) {
    const message = event?.message;
    if (state.lanRole === 'host') await handleHostMessage(event.peerId, message);
    else if (state.lanRole === 'client') handleClientMessage(message);
  }

  function buildHostStatePacket() {
    stateSeq += 1;
    const nowMs = Date.now();
    lagHistory.record(nowMs, enemyMgr.enemies, remotePlayerStates.values());
    return {
      type: 'state',
      seq: stateSeq,
      ts: nowMs,
      game: enemyMgr.getNetworkState(),
      players: getLanPlayersSnapshot(),
    };
  }

  function tickNet(dt) {
    if (!state.lanRole || !state.lanMatchStarted) {
      if (netStatsEl && netStatsEl.style.display !== 'none') renderNetStats();
      return;
    }
    if (state.lanRole === 'client') {
      pingTimer += dt;
      if (pingTimer >= 2.0) {
        pingTimer %= 2.0;
        void lanTransport.send({ type: 'ping', t: Date.now() }).catch(() => {});
      }
    }
    renderNetStats();
  }

  function rejoinRelay(event) {
    if (!state.lanRole || !lanTransport.isRelay) return;
    clearReconnectTimer();
    lanPeers.clear();
    poseStream.ignoreThrough = poseStream.sent;
    netMetrics.reset(); // promoted hosts start a new sequence space
    // The old snapshots use player IDs, not socket IDs. Rebuild the host
    // roster from fresh joins so future damage reaches the correct peer.
    remotePlayerStates.clear();
    networkPlayers.clear();
    rateValidator.clear();
    lagHistory.clear();
    enemyMgr.networkClient = !event.isHost;
    if (event.isHost) {
      state.lanRole = 'host';
      state.localLanId = 'host';
      renderLanPlayers();
      setLanStatus('مسئولیت اتاق به شما منتقل شد.');
      combatFeed?.showBanner?.('میزبان جدید شدید', 'مسابقه با میزبانی شما ادامه دارد', 'streak');
    } else {
      if (state.lanRole === 'host') state.localLanId = `guest-${event.peerId}`;
      state.lanRole = 'client';
      void lanTransport.send({type:'join', playerId:state.localLanId, name:state.localPlayerName,
        resuming:state.lanMatchStarted}).catch(()=>handleLanDisconnected());
      setLanStatus('در حال اتصال به میزبان اتاق…');
    }
    renderNetStats();
  }

  const lanListenersReady = Promise.all([
    lanTransport.listen('peerConnected', (event) => {
      if (state.lanRole !== 'host' || lanPeers.size >= maxGuests) return;
      lanPeers.set(event.peerId, { id: event.peerId, name: 'مهمان', joined: false });
      renderLanPlayers();
      setLanStatus('یک گوشی وصل شد؛ در حال تکمیل ورود بازیکن…');
    }),
    lanTransport.listen('peerDisconnected', (event) => {
      if (state.lanRole === 'host') removeLanPeer(event.peerId);
    }),
    lanTransport.listen('hostChanged', rejoinRelay),
    lanTransport.listen('reconnected', rejoinRelay),
    lanTransport.listen('message', (event) => {
      void handleLanMessage(event).catch((error) => setLanStatus(error?.message || 'دریافت پیام ناموفق بود.', true));
    }),
    lanTransport.listen('disconnected', () => {
      if (state.lanRole !== 'client') return;
      if (lanTransport.isRelay && state.lanMatchStarted && reconnectTimer === null) {
        netMetrics.reconnecting = true;
        renderNetStats();
        combatFeed?.showBanner?.('اتصال ناپایدار', 'در حال بازیابی خودکار ارتباط…', 'wave');
        reconnectTimer = window.setTimeout(() => {
          reconnectTimer = null;
          if (state.lanRole === 'client' && netMetrics.reconnecting) {
            void handleLanDisconnected('ارتباط با سرور آنلاین قطع شد.');
          }
        }, 6000);
        return;
      }
      void handleLanDisconnected();
    }),
    lanTransport.listen('error', (event) => {
      setLanStatus(event?.message || 'خطای شبکهٔ محلی رخ داد.', true);
    }),
  ]);

  const startRelayLobby = (isHost) => runRelayLobbyAction({
    isHost,
    document,
    storage: preferenceStorage,
    lanTransport,
    soundEffects,
    openLanLobby,
    lanListenersReady,
    lanUi,
    setLanStatus,
    addressEl: lanAddressValue,
    getLocalId: () => state.localLanId,
    getPlayerName: () => state.localPlayerName,
  });

  lanUi = createLanUiController({
    document,
    lanTransport,
    getRole: () => state.lanRole,
    getMode: () => state.selectedLanMode,
    setMode: (m) => { state.selectedLanMode = m; },
    getMapId: () => state.currentMapId,
    setHostInput: (val) => { lanHostInput.value = val; },
    onHost: startLanHost,
    onJoin: openLanJoin,
    onRelayHost: () => { void startRelayLobby(true); },
    onRelayJoin: () => { void startRelayLobby(false); },
    connectToHost: (parsed) => connectToLanHost(parsed),
    onStartMatch: startHostedMatch,
    onBack: leaveLanLobby,
    setStatus: setLanStatus,
    addressEl: lanAddressValue,
  });

  let lanRejoinBoot = false;
  {
    const pendingLan = takePendingLanRejoin(sessionStore) || oneShotLanRejoin;
    if (pendingLan && (!pendingLan.map || pendingLan.map === state.currentMapId)) {
      lanRejoinBoot = true;
      openLanJoin();
      lastLanTarget = { host: pendingLan.host, port: pendingLan.port };
      lanHostInput.value = `${pendingLan.host}${pendingLan.port !== DEFAULT_PORT ? ':' + pendingLan.port : ''}`;
      queueMicrotask(() => { void connectToLanHost(pendingLan); });
    }
  }

  return {
    setLanStatus,
    renderLanPlayers,
    openLanLobby,
    startLanHost,
    openLanJoin,
    connectToLanHost,
    makePlayerState: makePlayer,
    getLocalPlayerState,
    getLanPlayersSnapshot,
    getEnemyTargets,
    closeLanSession,
    leaveLanLobby,
    startLanMatch,
    startHostedMatch,
    removeLanPeer,
    handleHostMessage,
    lanMapMismatch,
    handleClientMessage,
    handleLanDisconnected,
    handleLanMessage,
    buildHostStatePacket,
    tickNet,
    lanListenersReady,
    startRelayLobby,
    lanUi,
    lanRejoinBoot,
  };
}
