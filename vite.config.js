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
    // v0.8 / D2: three.js core and jsm addons live in separate long-lived vendor
    // chunks, while large game subsystems (maps, ai, modes, audio) split cleanly
    // so no chunk exceeds the 700 kB warning limit. Everything stays local/offline.
    chunkSizeWarningLimit: 700,
    rolldownOptions: {
      // review.html = owner's operator review page (not linked from the game)
      input: { main: 'index.html', review: 'review.html', cameraAudit: 'tools/camera-audit.html', aimAudit: 'tools/aim-audit.html', gripAudit: 'tools/grip-audit.html', animAtlas: 'tools/anim-atlas.html' },
      output: {
        codeSplitting: {
          groups: [
            { name: 'three', test: /node_modules[\\/]three[\\/]build[\\/]/, priority: 20 },
            { name: 'three-addons', test: /node_modules[\\/]three[\\/]examples[\\/]/, priority: 15 },
            { name: 'maps', test: /src[\\/]maps[\\/]/, priority: 8 },
            { name: 'ai', test: /src[\\/]ai[\\/]/, priority: 7 },
            { name: 'modes', test: /src[\\/]modes[\\/]/, priority: 6 },
            { name: 'audio', test: /src[\\/]audio[\\/]/, priority: 5 },
          ],
        },
      },
    },
  },
});
