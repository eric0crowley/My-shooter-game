// Roadmap 3.5: Web Gamepad API adapter for Android/desktop Bluetooth & USB controllers.
// Pure, zero-DOM/Three dependency so it is fully unit-testable and non-intrusive
// when no controller is connected or sticks/triggers are at rest.

export const GAMEPAD_DEADZONE = 0.16;
export const GAMEPAD_TRIGGER_THRESHOLD = 0.25;
export const GAMEPAD_LOOK_SPEED_X = 2.6; // rad/s at full stick deflection
export const GAMEPAD_LOOK_SPEED_Y = 1.9;

export function shapeAxis(raw, deadzone = GAMEPAD_DEADZONE) {
  if (!Number.isFinite(raw)) return 0;
  const clamped = Math.max(-1, Math.min(1, raw));
  const abs = Math.abs(clamped);
  if (abs <= deadzone) return 0;
  const norm = (abs - deadzone) / (1 - deadzone);
  // Smooth quadratic curve gives fine micro-aiming while keeping fast 180 turns.
  return Math.sign(clamped) * norm * norm;
}

export function shapeStick(x, y, deadzone = GAMEPAD_DEADZONE) {
  const sx = Number.isFinite(x) ? x : 0;
  const sy = Number.isFinite(y) ? y : 0;
  const mag = Math.hypot(sx, sy);
  if (mag <= deadzone) return { x: 0, y: 0, mag: 0 };
  const clampedMag = Math.min(1, mag);
  const norm = (clampedMag - deadzone) / (1 - deadzone);
  const scale = (norm * norm) / mag;
  return { x: sx * scale, y: sy * scale, mag: norm };
}

function btnPressed(pad, idx, threshold = 0.5) {
  const b = pad?.buttons?.[idx];
  if (!b) return false;
  if (typeof b.value === 'number' && b.value >= threshold) return true;
  return !!b.pressed;
}

export function pickActiveGamepad(gamepads) {
  if (!gamepads) return null;
  for (const pad of gamepads) {
    if (pad && pad.connected !== false && Array.isArray(pad.axes) && Array.isArray(pad.buttons)) {
      return pad;
    }
  }
  return null;
}

export function createGamepadState() {
  return {
    connected: false,
    moveActive: false,
    jumpHeld: false,
    fireHeld: false,
    aimHeld: false,
    sprintHeld: false,
    prevButtons: new Array(17).fill(false),
  };
}

/**
 * Sample `pad` for this frame.
 * Handles edge-triggered actions (pause/map/reload/switch/crouch/grenade/slots)
 * even while paused (Start/Select), and continuous look/move/fire/aim while `running`.
 */
export function stepGamepad(state, pad, dt, {
  running = false,
  gameOver = false,
  frozen = false,
  lookScale = 1,
  input = null,
  onLook = null,
  onFire = null,
  onAim = null,
  onJump = null,
  onCrouch = null,
  onReload = null,
  onSwitchNext = null,
  onSwitchSlot = null,
  onSprint = null,
  onGrenade = null,
  onPauseToggle = null,
  onToggleMap = null,
} = {}) {
  if (!state) return { active: false };
  if (!pad) {
    if (state.moveActive && input) {
      input.moveX = 0;
      input.moveY = 0;
    }
    if (state.jumpHeld && input) input.jump = false;
    if (state.fireHeld) onFire?.(false);
    if (state.aimHeld) onAim?.(false);
    if (state.sprintHeld) onSprint?.(false);
    state.connected = false;
    state.moveActive = false;
    state.jumpHeld = false;
    state.fireHeld = false;
    state.aimHeld = false;
    state.sprintHeld = false;
    state.prevButtons.fill(false);
    return { active: false };
  }

  state.connected = true;
  const pressed = (idx, thr = 0.5) => btnPressed(pad, idx, thr);
  const justPressed = (idx, thr = 0.5) => {
    const now = pressed(idx, thr);
    const edge = now && !state.prevButtons[idx];
    state.prevButtons[idx] = now;
    return edge;
  };

  // Start (9) toggles pause/resume even when paused; Back/Select (8) toggles BR big map.
  if (justPressed(9) && !gameOver) onPauseToggle?.();
  if (justPressed(8) && running && !gameOver) onToggleMap?.();

  // Consume edges for gameplay buttons cleanly so holding across unpause never misfires.
  const crouchEdge = justPressed(1);
  const reloadEdge = justPressed(2);
  const switchEdge = justPressed(3);
  const grenadeEdge = justPressed(5);
  const dpadSlots = [justPressed(12), justPressed(13), justPressed(14), justPressed(15)];

  if (!running || gameOver) {
    if (state.fireHeld) { state.fireHeld = false; onFire?.(false); }
    if (state.aimHeld) { state.aimHeld = false; onAim?.(false); }
    if (state.jumpHeld) { state.jumpHeld = false; onJump?.(false); if (input) input.jump = false; }
    if (state.sprintHeld) { state.sprintHeld = false; onSprint?.(false); }
    if (state.moveActive && input) { state.moveActive = false; input.moveX = 0; input.moveY = 0; }
    state.prevButtons[0] = pressed(0);
    state.prevButtons[4] = pressed(4);
    state.prevButtons[6] = pressed(6, GAMEPAD_TRIGGER_THRESHOLD);
    state.prevButtons[7] = pressed(7, GAMEPAD_TRIGGER_THRESHOLD);
    return { active: true, paused: true };
  }

  // Left stick: movement (Y axis is -1 up / +1 down on standard mapping)
  const move = shapeStick(pad.axes[0], -(pad.axes[1] || 0));
  if (move.mag > 0) {
    state.moveActive = true;
    if (input) {
      input.moveX = move.x;
      input.moveY = move.y;
    }
  } else if (state.moveActive) {
    state.moveActive = false;
    if (input) {
      input.moveX = 0;
      input.moveY = 0;
    }
  }

  // Right stick: look (axes[2], axes[3])
  const safeDt = Math.max(0, Math.min(0.1, Number.isFinite(dt) ? dt : 0));
  if (!frozen && safeDt > 0) {
    const look = shapeStick(pad.axes[2], pad.axes[3]);
    if (look.mag > 0) {
      const yawDelta = -look.x * GAMEPAD_LOOK_SPEED_X * lookScale * safeDt;
      const pitchDelta = -look.y * GAMEPAD_LOOK_SPEED_Y * lookScale * safeDt;
      onLook?.(yawDelta, pitchDelta);
    }
  }

  // Triggers: RT (7) Fire, LT (6) ADS
  const fire = pressed(7, GAMEPAD_TRIGGER_THRESHOLD);
  if (fire !== state.fireHeld) {
    state.fireHeld = fire;
    onFire?.(fire);
  }
  state.prevButtons[7] = fire;

  const aim = pressed(6, GAMEPAD_TRIGGER_THRESHOLD);
  if (aim !== state.aimHeld) {
    state.aimHeld = aim;
    onAim?.(aim);
  }
  state.prevButtons[6] = aim;

  // Jump (A = 0)
  const jump = pressed(0);
  if (jump !== state.jumpHeld) {
    state.jumpHeld = jump;
    if (input) input.jump = jump;
    onJump?.(jump);
  }
  state.prevButtons[0] = jump;

  // Sprint (LB = 4 or L3 = 10)
  const sprint = pressed(4) || pressed(10);
  if (sprint !== state.sprintHeld) {
    state.sprintHeld = sprint;
    onSprint?.(sprint);
  }
  state.prevButtons[4] = sprint;

  // Edge actions
  if (crouchEdge) onCrouch?.();
  if (reloadEdge) onReload?.();
  if (switchEdge) onSwitchNext?.();
  if (grenadeEdge) onGrenade?.();
  for (let i = 0; i < 4; i++) {
    if (dpadSlots[i]) onSwitchSlot?.(i);
  }

  return { active: true, move, fire, aim, jump, sprint };
}
