// One insertion per available shell, centred on the same beat for audio,
// receiver recoil and support hand. No changes to the authoritative ammo clock.
export function shellCycle(progress, count = 4) {
  const n = Number.isSafeInteger(count) && count > 0 ? count : 4;
  return Math.max(0, Math.min(1, (progress - .14) / .66)) * n;
}

export function shellPush(progress, count) {
  const phase = shellCycle(progress, count);
  return Math.sin(Math.PI * phase) ** 2;
}
