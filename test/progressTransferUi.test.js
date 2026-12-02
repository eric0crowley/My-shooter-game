// v1.9.8 — the buttons behind the recovery code, driven with a fake DOM.
//
// The interesting failures here are not the codec (that has its own file) but the wiring:
// a missing element must not break the menu, and a cancelled confirmation must not write.

import test from 'node:test';
import assert from 'node:assert/strict';
import { installProgressTransfer, browserSaveFile } from '../src/ui/ProgressTransfer.js';
import { encodeProgress, collectProgress } from '../src/progression/ProgressExport.js';
import { ProgressStore } from '../src/progression/ProgressStore.js';

function fakeDom(ids) {
  const elements = new Map();
  for (const id of ids) {
    const listeners = new Map();
    elements.set(id, {
      id, value: '', textContent: '', dataset: {},
      addEventListener(type, fn) { listeners.set(type, fn); },
      removeEventListener(type, fn) { if (listeners.get(type) === fn) listeners.delete(type); },
      click() { listeners.get('click')?.({ type: 'click' }); },
    });
  }
  const document = { getElementById: (id) => elements.get(id) || null };
  return { document, elements };
}

function memoryStorage(seed = {}) {
  const map = new Map(Object.entries(seed));
  return { map, getItem: k => (map.has(k) ? map.get(k) : null), setItem: (k, v) => map.set(k, String(v)), removeItem: k => map.delete(k) };
}

const SEED = { 'rof-wallet-v1': '{"coins":120}', 'rof-profile-v1': '{"stats":{"xp":900,"matches":4,"wins":1}}' };

test('a page without the markup gets null instead of a crash', () => {
  const { document } = fakeDom(['progress-code']);         // no buttons
  assert.equal(installProgressTransfer({ document, storage: memoryStorage() }), null);
  assert.equal(installProgressTransfer({ document: null, storage: memoryStorage() }), null);
  const empty = { getElementById: () => null };
  assert.equal(installProgressTransfer({ document: empty, storage: memoryStorage() }), null);
});

test('export fills the box with a code the importer accepts', () => {
  const { document, elements } = fakeDom(['progress-code', 'progress-export', 'progress-import', 'progress-status']);
  const storage = memoryStorage(SEED);
  const ui = installProgressTransfer({ document, storage, now: () => 1_000 });
  elements.get('progress-export').click();
  const code = elements.get('progress-code').value;
  assert.match(code, /^ROFP1-[A-Za-z0-9_-]+\.[0-9a-z]+$/);
  assert.match(elements.get('progress-status').textContent, /کد ساخته شد/);
  assert.equal(ui.exportCode(), code, 'the same save exports the same code');
});

test('import writes, then reloads; a corrupt code writes nothing', () => {
  const { document, elements } = fakeDom(['progress-code', 'progress-export', 'progress-import', 'progress-status']);
  const storage = memoryStorage();
  let reloaded = 0;
  const ui = installProgressTransfer({ document, storage, onApplied: () => reloaded++ });

  elements.get('progress-code').value = 'ROFP1-broken.zzz';
  elements.get('progress-import').click();
  assert.equal(reloaded, 0);
  assert.equal(elements.get('progress-status').dataset.kind, 'error');
  assert.equal(new ProgressStore(storage).getItem('rof-wallet-v1'), null, 'nothing landed');

  const code = encodeProgress(collectProgress(memoryStorage(SEED)));
  elements.get('progress-code').value = code;
  elements.get('progress-import').click();
  assert.equal(reloaded, 1);
  assert.equal(new ProgressStore(storage).getItem('rof-wallet-v1'), '{"coins":120}');
  assert.equal(ui.applyCode().ok, true, 'applying twice is idempotent for the same code');
});

test('the confirmation shows what will be restored, and cancelling changes nothing', () => {
  const { document, elements } = fakeDom(['progress-code', 'progress-export', 'progress-import', 'progress-status']);
  const storage = memoryStorage();
  let asked = null;
  installProgressTransfer({
    document, storage,
    confirmImport: (summary) => { asked = summary; return false; },
  });
  elements.get('progress-code').value = encodeProgress(collectProgress(memoryStorage(SEED)));
  elements.get('progress-import').click();
  assert.deepEqual({ coins: asked.coins, xp: asked.xp, matches: asked.matches }, { coins: 120, xp: 900, matches: 4 });
  assert.match(elements.get('progress-status').textContent, /لغو/);
  assert.equal(new ProgressStore(storage).getItem('rof-wallet-v1'), null);
});

test('copy uses the clipboard when it exists and explains itself when it does not', async () => {
  const { document, elements } = fakeDom(['progress-code', 'progress-export', 'progress-import', 'progress-copy', 'progress-status']);
  let copied = null;
  installProgressTransfer({
    document, storage: memoryStorage(SEED),
    clipboard: { writeText: async (text) => { copied = text; } },
  });
  elements.get('progress-copy').click();
  await new Promise(r => setTimeout(r, 0));
  assert.match(copied, /^ROFP1-/);
  assert.match(elements.get('progress-status').textContent, /کپی شد/);

  const second = fakeDom(['progress-code', 'progress-export', 'progress-import', 'progress-copy', 'progress-status']);
  installProgressTransfer({ document: second.document, storage: memoryStorage(SEED), clipboard: null });
  second.elements.get('progress-copy').click();
  assert.match(second.elements.get('progress-status').textContent, /کپی نشد|کپی در این مرورگر ممکن نیست/);
});

test('a storage that refuses writes reports an error instead of a false success', () => {
  const { document, elements } = fakeDom(['progress-code', 'progress-export', 'progress-import', 'progress-status']);
  const storage = memoryStorage();
  storage.setItem = () => { throw new Error('disk full'); };
  let reloaded = 0;
  installProgressTransfer({ document, storage, onApplied: () => reloaded++ });
  elements.get('progress-code').value = encodeProgress(collectProgress(memoryStorage(SEED)));
  elements.get('progress-import').click();
  assert.equal(reloaded, 0);
  assert.equal(elements.get('progress-status').dataset.kind, 'error');
});

test('the save-file button writes a file the import box accepts', () => {
  const { document, elements } = fakeDom(['progress-code', 'progress-export', 'progress-import', 'progress-download', 'progress-status']);
  let saved = null;
  const storage = memoryStorage(SEED);
  installProgressTransfer({ document, storage, saveFile: (name, text) => { saved = { name, text }; } });
  elements.get('progress-download').click();
  assert.match(saved.name, /^rage-of-fight-\d{8}-\d{4}\.json$/);
  assert.equal(JSON.parse(saved.text).keys['rof-wallet-v1'], SEED['rof-wallet-v1']);

  // …and that exact text restores into a clean phone.
  const clean = memoryStorage();
  const ui = installProgressTransfer({ document, storage: clean, onApplied: () => {} });
  elements.get('progress-code').value = saved.text;
  ui.applyCode();
  assert.equal(new ProgressStore(clean).getItem('rof-wallet-v1'), SEED['rof-wallet-v1']);
  assert.match(elements.get('progress-status').textContent, /بازیابی شد/);
});

test('browserSaveFile downloads a blob and releases it afterwards', () => {
  const clicked = [];
  const document = { createElement: () => ({ href: '', download: '', click() { clicked.push({ ...this }); } }) };
  const urls = [];
  const originalCreate = URL.createObjectURL, originalRevoke = URL.revokeObjectURL;
  URL.createObjectURL = (blob) => { urls.push(['create', blob.type, blob.size]); return 'blob:fake'; };
  URL.revokeObjectURL = (url) => { urls.push(['revoke', url]); };
  browserSaveFile(document, { revokeAfterMs: 1, timer: (fn, ms) => setTimeout(fn, ms) })('x.json', '{"a":1}');
  assert.equal(clicked.length, 1);
  assert.equal(clicked[0].download, 'x.json');
  assert.equal(clicked[0].href, 'blob:fake');
  assert.deepEqual(urls[0].slice(0, 2), ['create', 'application/json']);
  // the revoke happens on a timer, so the stubs stay installed until it has fired
  return new Promise((resolve) => setTimeout(() => {
    URL.createObjectURL = originalCreate; URL.revokeObjectURL = originalRevoke;
    assert.deepEqual(urls[1], ['revoke', 'blob:fake']);
    resolve();
  }, 30));
});
