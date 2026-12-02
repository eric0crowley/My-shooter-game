// v1.9.5 — hold-to-activate pointer buttons, lifted out of main.js.
//
// Fire and jump both need the same behaviour: pointerdown presses, pointerup /
// pointercancel / a lost capture releases, and a release can also be forced from
// outside (pausing, losing focus, dying) through `resets`. Nothing here touches
// game state: `isRunning` and `onDrag` are injected, which is what makes the
// helper testable without a Three.js scene.

/**
 * @param {HTMLElement} button
 * @param {{
 *   onPress: () => void,
 *   onRelease: () => void,
 *   isRunning?: () => boolean,
 *   onDrag?: (dx: number, dy: number) => void,
 *   resets?: Array<() => void> | null,
 *   dragToLook?: boolean,
 * }} handlers
 * @returns {{ pressed: () => boolean, forceRelease: () => void }}
 */
export function bindHoldButton(button, {
  onPress,
  onRelease,
  isRunning = () => true,
  onDrag = null,
  resets = null,
  dragToLook = false,
} = {}) {
  let pointerId = null;
  let previous = null;

  const forceRelease = () => {
    const id = pointerId;
    pointerId = null;
    previous = null;
    if (id !== null && button.hasPointerCapture?.(id)) button.releasePointerCapture?.(id);
    onRelease();
  };
  if (resets) resets.push(forceRelease);

  button.addEventListener('pointerdown', (event) => {
    if (!isRunning() || pointerId !== null) return;
    event.preventDefault?.();
    pointerId = event.pointerId;
    previous = { x: event.clientX, y: event.clientY };
    button.setPointerCapture?.(event.pointerId);
    onPress();
  });

  button.addEventListener('pointermove', (event) => {
    if (!dragToLook || !onDrag || !isRunning() || event.pointerId !== pointerId || !previous) return;
    onDrag(event.clientX - previous.x, event.clientY - previous.y);
    previous = { x: event.clientX, y: event.clientY };
  });

  const finish = (event) => {
    if (event.pointerId !== pointerId) return;
    pointerId = null;
    previous = null;
    onRelease();
  };
  button.addEventListener('pointerup', finish);
  button.addEventListener('pointercancel', finish);
  button.addEventListener('lostpointercapture', finish);

  return { pressed: () => pointerId !== null, forceRelease };
}
