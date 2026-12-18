// Only draw the selected gun, skipping empty inventory slots in BR.
export function cycleWeapon(weapon, direction = 1) {
  if (!weapon.allowedSlots) return direction < 0 ? weapon.switchPrev() : weapon.switchNext();
  const count = weapon.weapons.length;
  for (let step = 1; step < count; step++) {
    const next = (weapon.index + direction * step + count) % count;
    if (weapon.allowedSlots.has(weapon.weapons[next].id)) return weapon.switchTo(next);
  }
}
