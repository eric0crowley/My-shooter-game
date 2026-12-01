// v1.4: dev URL flags (?lang=en, ?colorblind=…) override preferences for one
// page load only. Before saving, an overridden key that still holds the dev
// value goes back to the stored value; once the player picks something else
// in Settings, the override is dropped and the new choice is saved.
export function withoutDevOverrides(prefs, overrides = {}) {
  const out = { ...prefs };
  for (const [key, o] of Object.entries(overrides)) {
    if (!o) continue;
    if (prefs[key] === o.dev) out[key] = o.stored;
    else delete overrides[key];
  }
  return out;
}
