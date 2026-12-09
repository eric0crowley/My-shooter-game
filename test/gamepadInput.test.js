import test from 'node:test';
import assert from 'node:assert/strict';
import {
  GAMEPAD_DEADZONE,
  createGamepadState,
  pickActiveGamepad,
  shapeAxis,
  shapeStick,
  stepGamepad,
} from '../src/player/GamepadInput.js';

function makePad({ axes = [0, 0, 0, 0], pressed = [] } = {}) {
  const buttons = Array.from({ length: 17 }, (_, i) => ({
    pressed: pressed.includes(i),
    value: pressed.includes(i) ? 1 : 0,
  }));
  return { connected: true, axes, buttons };
}

test('roadmap 3.5: axis & stick deadzone filter noise and curve cleanly', () => {
  assert.equal(shapeAxis(0), 0);
  assert.equal(shapeAxis(GAMEPAD_DEADZONE * 0.9), 0);
  assert.equal(shapeAxis(-GAMEPAD_DEADZONE * 0.9), 0);
  assert.equal(shapeAxis(1), 1);
  assert.equal(shapeAxis(-1), -1);
  assert.equal(shapeAxis(NaN), 0);

  const idle = shapeStick(0.05, -0.08);
  assert.deepEqual(idle, { x: 0, y: 0, mag: 0 });

  const full = shapeStick(0, 1);
  assert.equal(full.x, 0);
  assert.ok(Math.abs(full.y - 1) < 1e-6);
  assert.ok(Math.abs(full.mag - 1) < 1e-6);
});

test('roadmap 3.5: dual sticks, triggers, buttons, and D-pad weapon slots drive callbacks cleanly', () => {
  const state = createGamepadState();
  const input = { moveX: 0, moveY: 0, jump: false };
  const events = [];
  const look = { yaw: 0, pitch: 0 };

  const pad = makePad({ axes: [0.5, -1, 1, -0.5], pressed: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 13] });
  const res = stepGamepad(state, pad, 0.1, {
    running: true,
    lookScale: 1,
    input,
    onLook: (dy, dp) => { look.yaw += dy; look.pitch += dp; },
    onFire: (on) => events.push(['fire', on]),
    onAim: (on) => events.push(['aim', on]),
    onJump: (on) => events.push(['jump', on]),
    onCrouch: () => events.push(['crouch']),
    onReload: () => events.push(['reload']),
    onSwitchNext: () => events.push(['switchNext']),
    onSwitchSlot: (i) => events.push(['slot', i]),
    onSprint: (on) => events.push(['sprint', on]),
    onGrenade: () => events.push(['grenade']),
    onPauseToggle: () => events.push(['pause']),
    onToggleMap: () => events.push(['map']),
  });

  assert.equal(res.active, true);
  assert.ok(input.moveY > 0.5 && input.moveX > 0.1);
  assert.equal(input.jump, true);
  assert.ok(look.yaw < 0 && look.pitch > 0, 'right stick applies camera look delta');
  assert.deepEqual(events, [
    ['pause'],
    ['map'],
    ['fire', true],
    ['aim', true],
    ['jump', true],
    ['sprint', true],
    ['crouch'],
    ['reload'],
    ['switchNext'],
    ['grenade'],
    ['slot', 1],
  ]);

  // Holding the same edge-triggered buttons next frame must NOT double-trigger crouch/reload/pause/slots.
  events.length = 0;
  stepGamepad(state, pad, 0.1, {
    running: true,
    input,
    onFire: (on) => events.push(['fire', on]),
    onAim: (on) => events.push(['aim', on]),
    onJump: (on) => events.push(['jump', on]),
    onCrouch: () => events.push(['crouch']),
    onReload: () => events.push(['reload']),
    onSwitchNext: () => events.push(['switchNext']),
    onSwitchSlot: (i) => events.push(['slot', i]),
    onSprint: (on) => events.push(['sprint', on]),
    onGrenade: () => events.push(['grenade']),
    onPauseToggle: () => events.push(['pause']),
    onToggleMap: () => events.push(['map']),
  });
  assert.deepEqual(events, []);

  // Disconnecting or pausing clears held fire/aim/jump/sprint/stick without leaving stuck inputs.
  stepGamepad(state, null, 0.1, {
    running: true,
    input,
    onFire: (on) => events.push(['fire', on]),
    onAim: (on) => events.push(['aim', on]),
    onSprint: (on) => events.push(['sprint', on]),
  });
  assert.equal(input.moveX, 0);
  assert.equal(input.moveY, 0);
  assert.equal(input.jump, false);
  assert.deepEqual(events, [['fire', false], ['aim', false], ['sprint', false]]);
  assert.equal(pickActiveGamepad([null, { connected: false }, pad]), pad);
});
