import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildHudUpdateState,
  createLowHealthController,
  createRadarUpdater,
  syncScopeAndOpticOverlay,
  updateAimBlockedState,
  updatePerfStatsOverlay,
} from '../src/hud/FrameHud.js';
import { EN } from '../src/core/I18n.js';

function makeClassList(initial = []) {
  const set = new Set(initial);
  return {
    add: (...c) => c.forEach((x) => set.add(x)),
    remove: (...c) => c.forEach((x) => set.delete(x)),
    toggle: (c, force) => {
      const next = force === undefined ? !set.has(c) : !!force;
      if (next) set.add(c);
      else set.delete(c);
      return next;
    },
    contains: (c) => set.has(c),
  };
}

test('FrameHud.buildHudUpdateState constructs mode-specific and network stats', () => {
  const state = buildHudUpdateState({
    activeMode: 'team',
    enemyMgr: { kills: 7, wave: 2, remainingCount: 4, waveIntermission: 0, team: true },
    lanRole: 'host',
    lanTransport: { isRelay: true },
    gunGame: {},
    GUN_LADDER: [],
    snd: null,
    sndHudStats: () => null,
    teamState: { mode: 'tdm' },
    isTeamMode: (m) => m === 'team',
    teamHudStats: () => ({ ally: 12, enemy: 9 }),
    ffaState: null,
    brRuntime: { hudStats: () => null },
    zombieSession: { hudStats: () => null },
    lanPeers: new Map([['p1', {}], ['p2', {}]]),
    remotePlayerStates: new Map(),
    secondaryFire: { modeInfo: (id, lang) => ({ id, lang, label: 'Auto' }) },
    weapon: { current: { id: 'rifle' } },
    preferences: { lang: 'en' },
  });
  assert.equal(state.online, true);
  assert.equal(state.relay, true);
  assert.equal(state.playerCount, 3);
  assert.deepEqual(state.team, { ally: 12, enemy: 9 });
  assert.equal(state.fireMode.id, 'rifle');
});

test('FrameHud.createLowHealthController pulses heartbeat when wounded and resets cleanly', () => {
  const props = new Map();
  const classList = makeClassList();
  const el = {
    style: { setProperty: (k, v) => props.set(k, v) },
    classList,
    offsetWidth: 1,
  };
  const beats = [];
  const ctl = createLowHealthController({
    lowHealthEl: el,
    lowHealthLevel: (h, max) => (h < max * 0.5 ? 0.8 : 0),
    soundEffects: { heartbeat: (vol) => beats.push(vol) },
  });
  ctl.update(0.1, { alive: true, health: 25, maxHealth: 100 });
  assert.equal(props.get('--low'), '0.800');
  assert.equal(beats.length, 1);
  assert.equal(classList.contains('beat'), true);

  ctl.reset();
  assert.equal(props.get('--low'), '0');
  assert.equal(classList.contains('beat'), false);
});

test('FrameHud.createRadarUpdater reuses scratch arrays and delegates builder to radar', () => {
  let lastPayload = null;
  const radar = { update: (_dt, builder) => { lastPayload = builder(); } };
  const updateRadar = createRadarUpdater({
    radar,
    camera: { position: { x: 1, y: 2, z: 3 }, rotation: { y: 0.5 } },
    enemyMgr: {
      elapsed: 5,
      enemies: [
        { alive: true, team: 'enemy', group: { position: { x: 10, z: 10 } } },
        { alive: true, team: 'ally', group: { position: { x: 4, z: 4 } } },
      ],
    },
    barrels: { barrels: [{ alive: true, position: { x: 2, z: 2 } }] },
    grenades: { live: [{ pos: { x: 3, z: 3 } }] },
    brRuntime: { radarState: () => null, radarExtra: () => ({ lootPickups: [] }) },
    shouldShowEnemyOnRadar: (e, uav) => uav && e.team === 'enemy',
    radarAllies: (_r, enemies, isTeam) => (isTeam ? enemies.filter((e) => e.team === 'ally').map((e) => e.group.position) : []),
    getActiveMode: () => 'tdm',
    getUavUntil: () => 10,
    getTeamState: () => ({ mode: 'tdm' }),
    isTeamMode: (m) => m === 'tdm',
    sndRadarMarks: () => [],
    teamRadarMarks: () => [],
    getRemotePlayerStates: () => new Map(),
  });
  updateRadar(0.1);
  assert.equal(lastPayload.enemies.length, 1);
  assert.equal(lastPayload.barrels.length, 1);
  assert.equal(lastPayload.grenades.length, 1);
  assert.equal(lastPayload.allies.length, 1);
});

test('FrameHud.syncScopeAndOpticOverlay toggles optic reticle and scope classes cleanly', () => {
  const doc = { body: { classList: makeClassList() } };
  const opticReticle = { classList: makeClassList(), dataset: {}, style: { setProperty: () => {} }, className: '' };
  const scopeOverlay = { classList: makeClassList() };
  const scopeBreath = { classList: makeClassList(), style: { setProperty: () => {} } };

  syncScopeAndOpticOverlay({
    weapon: { current: { optic: { reticle: 'reddot', color: '#0f0' } }, aimBlend: 0.9 },
    vis: { scopedOverlay: false, opticReady: true },
    opticReticle,
    scopeOverlay,
    scopeBreath,
    doc,
  });
  assert.equal(doc.body.classList.contains('optic-ads'), true);
  assert.equal(doc.body.classList.contains('scoped'), false);

  syncScopeAndOpticOverlay({
    weapon: { current: { optic: { reticle: 'reddot', color: '#0f0' } }, aimBlend: 1, breath: 0.5, breathOut: false, holdingBreath: true },
    vis: { scopedOverlay: true, opticReady: true },
    opticReticle,
    scopeOverlay,
    scopeBreath,
    doc,
  });
  assert.equal(doc.body.classList.contains('optic-ads'), false);
  assert.equal(doc.body.classList.contains('scoped'), true);
  assert.equal(scopeOverlay.classList.contains('on'), true);
  assert.equal(scopeBreath.classList.contains('hold'), true);
});

test('FrameHud.updateAimBlockedState and updatePerfStatsOverlay update DOM safely', () => {
  const doc = { body: { classList: makeClassList() } };
  const blocked = updateAimBlockedState({
    playerAim: { resolve: () => ({ blocked: true }) },
    weapon: { current: { range: 50 } },
    running: true,
    gameOver: false,
    aimBlocked: false,
    doc,
  });
  assert.equal(blocked, true);
  assert.equal(doc.body.classList.contains('aim-blocked'), true);

  const perfStats = { style: { display: 'none' }, textContent: '' };
  updatePerfStatsOverlay({
    perfStats,
    active: true,
    showStats: true,
    wallElapsed: 1 / 60,
    perfReport: { push: () => {}, summary: () => ({ fps: 60, low: 55 }) },
    performanceMeter: { frame: () => ({ fps: 60, calls: 120, triangles: 45000 }) },
    perfTelemetry: { isHeld: () => false },
    renderer: { info: { render: {} }, getPixelRatio: () => 1.5 },
    graphicsTier: 'medium',
    debugPerf: true,
    perfBreakdown: () => 'extra-debug',
  });
  assert.equal(perfStats.style.display, 'block');
  assert.match(perfStats.textContent, /60 FPS · میانگین 60/);
  assert.match(perfStats.textContent, /extra-debug/);
});

test('I18n.EN includes secondary-fire badge, touch-altfire, and weapon-hint English entries', () => {
  const map = new Map(EN.map(([sel, text]) => [sel, text]));
  assert.equal(map.get('#fire-mode-badge'), 'Auto');
  assert.equal(map.get('#touch-altfire small'), 'Mode');
  assert.ok(map.get('.weapon-hint')?.includes('H Fire Mode'));
});
