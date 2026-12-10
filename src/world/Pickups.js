// Pickup timers follow simulation time, so pausing the game freezes respawns.
// P0-DEVICE-FIX (4.5): Non-BR arena matches pass `{ enabled: false }` so no
// ground pickups appear or can be collected outside Battle Royale.
export function resetPickups(pickups, { enabled = true } = {}) {
  for (const pickup of pickups) {
    if (!enabled || pickup.type === 'health') {
      pickup.active = false;
      pickup.mesh.visible = false;
      pickup.respawnRemaining = 0;
      pickup.bobTime = 0;
      continue;
    }
    pickup.active = true;
    pickup.mesh.visible = true;
    pickup.mesh.position.y = pickup.baseY;
    pickup.respawnRemaining = 0;
    pickup.bobTime = 0;
  }
}

// grenades (optional): GrenadeSystem-like { count, max, add(n) }. Ammo crates
// also return one grenade, so a crate is useful when only grenades are low.
export function updatePickups(pickups, player, weapon, dt, onHeal = () => {}, grenades = null, onPickup = null, { enabled = true } = {}) {
  for (const pickup of pickups) {
    // Fail closed when arena pickups are disabled or for legacy health markers.
    if (!enabled || pickup.type === 'health') {
      pickup.active = false;
      pickup.mesh.visible = false;
      pickup.respawnRemaining = 0;
      continue;
    }
    if (!pickup.active) {
      pickup.respawnRemaining = Math.max(0, pickup.respawnRemaining - dt);
      if (pickup.respawnRemaining === 0) {
        pickup.active = true;
        pickup.mesh.visible = true;
      }
      continue;
    }
    pickup.bobTime = (pickup.bobTime || 0) + dt;
    pickup.mesh.rotation.y += dt * 2;
    pickup.mesh.position.y = pickup.baseY + Math.sin(pickup.bobTime * 2.5 + pickup.phase) * .2;
    // Respawn timers and animation continue, but a dead player cannot loot.
    if (player.alive === false) continue;
    const dx = player.camera.position.x - pickup.mesh.position.x;
    const dz = player.camera.position.z - pickup.mesh.position.z;
    if (Math.hypot(dx, dz) >= 1.3 || Math.abs((player.camera.position.y || 0) - (pickup.baseY + .75)) > 2.2) continue; // v1.5: not through a floor
    if (pickup.type === 'ammo') {
      const needsAmmo = weapon.weapons.some(w => w.ammo < w.mag);
      const needsGrenade = !!grenades && grenades.count < grenades.max;
      if (!needsAmmo && !needsGrenade) continue;
      if (needsAmmo) weapon.refill();
      if (needsGrenade) grenades.add(1);
    } else continue;
    onPickup?.(pickup.type);
    pickup.active = false;
    pickup.mesh.visible = false;
    pickup.respawnRemaining = 12;
  }
}
