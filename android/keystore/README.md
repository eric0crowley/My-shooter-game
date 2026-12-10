# Android Canonical Signer (`R0` Policy)

- **Canonical keystore file:** `android/keystore/rof-debug.keystore` (PKCS12, X.509 v3, valid `Jan 1 2020` – `Jan 1 2055`)
- **Canonical signing certificate SHA-256 (`apk-1.9.45-r104`+):**
  `e80eeebb4d3951aab52e832bebc37aff6b936b371d5ec087e02d967575abf9bb`
- **Historical `r102/r103` certificate SHA-256 (retired):**
  `efcd8bf59e2ea8dc976b8e227c14132829bfe5d023743cad171f799cd10dcbc2`

## Migration & In-Place Update Policy

1. **Lock canonical signer going forward:** All future builds (`r105+`) MUST continue signing with `android/keystore/rof-debug.keystore` (`e80eeebb4d3951aab52e832bebc37aff6b936b371d5ec087e02d967575abf9bb`) so existing `apk-1.9.45-r104` installations upgrade cleanly in place without losing local storage (`rof-progress-v1`, `rof-wallet-v1`, settings).
2. **Upgrading from `r102/r103`:** Because `r104` regenerated the certificate (`X.509 v3` replacing the broken `Not Before: Nov 28 2026` v1 cert) without Android v3 key-rotation lineage, Android rejects an in-place upgrade from `r102/r103` directly to `r104+`. Devices still on `r102/r103` must uninstall the older APK first (exporting `ROFP1-` backup code beforehand if progress needs to be preserved), then install `r104+`.
3. **CI enforcement:** `.github/workflows/android-debug-apk.yml` verifies `zipalign -c -v 4`, `aapt2 dump badging`, and `apksigner verify --verbose --print-certs` (v1/v2/v3). Never regenerate `rof-debug.keystore` unless a breaking rotation is explicitly approved.
