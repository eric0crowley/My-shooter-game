// v1.8.4 — one version string for the menu, the footer and the bug reports.
//
// vite.config.js replaces __APP_VERSION__ / __APP_BUILD__ at build time from version.json (the same
// file android/app/build.gradle reads for versionCode/versionName). The menu used to hard-code
// "v1.8.3-test36" and kept showing it after the APK moved to 1.8.4-test37.

export const APP_VERSION = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '';
export const APP_BUILD = typeof __APP_BUILD__ !== 'undefined' ? __APP_BUILD__ : 0;

/** "v1.8.4-test37" (or "v1.8.4" when no Android build number is known). */
export function versionLabel(version = APP_VERSION, build = APP_BUILD) {
  if (!version) return '';
  return build ? `v${version}-test${build}` : `v${version}`;
}

/** Replace the menu label and the footer copies with the build's real version. */
export function applyVersionLabel(doc = typeof document !== 'undefined' ? document : null) {
  const label = versionLabel();
  if (!doc || !label) return label;
  for (const el of doc.querySelectorAll('#start-screen .brand-version')) el.textContent = label;
  for (const el of doc.querySelectorAll('[data-footer-version]')) el.textContent = label;
  return label;
}
