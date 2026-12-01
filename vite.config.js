import { defineConfig } from 'vite';
import { readFileSync } from 'node:fs';

// version.json is the single source of truth: the web label, package.json and the APK versionCode
// all derive from it (test/versionConsistency.test.js fails when they drift).
const version = JSON.parse(readFileSync(new URL('./version.json', import.meta.url), 'utf8'));

// base: './' makes asset paths relative so the built site can be wrapped
// into a Capacitor Android app (file:// or bundled webview) without a server.
export default defineConfig({
  base: './',
  define: {
    __APP_VERSION__: JSON.stringify(version.version),
    __APP_BUILD__: JSON.stringify(version.androidVersionCode),
  },
  server: {
    host: true,
    port: 5173,
    strictPort: false,
    // Allow the Arena preview proxy host (and any host) during dev.
    allowedHosts: true,
  },
  preview: {
    host: true,
    port: 4173,
    allowedHosts: true,
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    // v0.8: three.js lives in its own long-lived vendor chunk (it changes far
    // less often than game code, so web caches keep it between updates).
    // Everything stays local/offline — no CDN.
    chunkSizeWarningLimit: 700, // three vendor chunk ≈ 663 kB (173 kB gzip)
    rolldownOptions: {
      // review.html = owner's operator review page (not linked from the game)
      input: { main: 'index.html', review: 'review.html', cameraAudit: 'tools/camera-audit.html', aimAudit: 'tools/aim-audit.html', gripAudit: 'tools/grip-audit.html' },
      output: {
        codeSplitting: {
          groups: [{ name: 'three', test: /node_modules[\\/]three[\\/]/, priority: 10 }],
        },
      },
    },
  },
});
