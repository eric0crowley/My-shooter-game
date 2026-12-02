// v1.9.8 — the player-facing half of the recovery code.
//
// Everything here is injected (document, storage, clipboard, confirm, notify) so it can be
// tested with a fake DOM instead of a browser, and so main.js stays a two-line call site.

import {
  collectProgress, encodeProgress, decodeProgress, importProgress, summarise, explainError,
  exportJson, exportFileName,
} from '../progression/ProgressExport.js';

const CODE_LENGTH_WARN = 20_000;

/** Default file save: a Blob and a synthetic <a download>. Overridable so tests stay DOM-free. */
export function browserSaveFile(target = globalThis.document, { revokeAfterMs = 4000, timer = setTimeout } = {}) {
  return (name, text) => {
    const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    const link = target.createElement('a');
    link.href = url;
    link.download = name;
    link.click();
    timer(() => URL.revokeObjectURL(url), revokeAfterMs);
  };
}

/**
 * @param {{
 *   document: Document,
 *   storage: Storage,
 *   notify?: (text: string, kind?: 'ok'|'error') => void,
 *   confirmImport?: (summary: ReturnType<typeof summarise>) => boolean,
 *   clipboard?: { writeText?: (text: string) => Promise<void> } | null,
 *   saveFile?: (name: string, text: string) => void,
 *   now?: () => number,
 *   onApplied?: () => void,
 * }} options
 * @returns {{ exportCode: () => string|null, applyCode: () => {ok:boolean, error?:string}, dispose: () => void } | null}
 */
export function installProgressTransfer({ document, storage, notify = () => {}, confirmImport = () => true, clipboard = null, saveFile = null, now = Date.now, onApplied = () => {} }) {
  const byId = (id) => document?.getElementById?.(id) || null;
  const codeEl = byId('progress-code');
  const exportBtn = byId('progress-export');
  const importBtn = byId('progress-import');
  const copyBtn = byId('progress-copy');
  const saveBtn = byId('progress-download');
  const statusEl = byId('progress-status');
  if (!codeEl || !exportBtn || !importBtn) return null;

  const status = (text, kind = 'ok') => {
    if (statusEl) { statusEl.textContent = text; statusEl.dataset.kind = kind; }
    else notify(text, kind);
  };

  const exportCode = () => {
    try {
      const code = encodeProgress(collectProgress(storage, { now }));
      codeEl.value = code;
      if (code.length > CODE_LENGTH_WARN) status('کد بزرگ شد؛ فایل ذخیره را هم نگه دار.', 'ok');
      else status('کد ساخته شد. آن را جای امنی ذخیره کن.', 'ok');
      return code;
    } catch (error) {
      status('ساختن کد ناموفق بود: ' + (error?.message || 'خطای نامشخص'), 'error');
      return null;
    }
  };

  const applyCode = () => {
    const code = String(codeEl.value || '').trim();
    if (!code) { status(explainError('no-code'), 'error'); return { ok: false, error: 'no-code' }; }
    // Peek before writing: the confirmation must show what is about to be replaced.
    const preview = decodeProgress(code);
    const summary = preview.ok ? summarise(preview.state) : null;
    if (summary && !confirmImport(summary)) { status('بازیابی لغو شد.', 'ok'); return { ok: false, error: 'cancelled' }; }

    const result = importProgress(storage, code, { now });
    if (!result.ok) {
      const known = explainError(result.error);
      status(known === 'این کد معتبر نیست.' ? 'بازیابی ناموفق بود: ' + result.error : known, 'error');
      return result;
    }
    status('پیشرفت بازیابی شد؛ همه‌چیز مثل قبل است. صفحه دوباره بارگذاری می‌شود.', 'ok');
    onApplied();
    return result;
  };

  const onExport = () => { exportCode(); };
  const onImport = () => { applyCode(); };
  const onCopy = () => {
    const text = codeEl.value || exportCode() || '';
    if (!text) return;
    try {
      const done = clipboard?.writeText?.(text);
      if (done?.then) done.then(() => status('کد در حافظه کپی شد.', 'ok'), () => status('کپی نشد؛ دستی انتخاب کن.', 'error'));
      else if (!done) status('کپی در این مرورگر ممکن نیست؛ دستی انتخاب کن.', 'error');
    } catch { status('کپی نشد؛ دستی انتخاب کن.', 'error'); }
  };

  const saveTo = saveFile || browserSaveFile(document);
  const onSave = () => {
    try {
      const state = collectProgress(storage, { now });
      saveTo(exportFileName(state.at), exportJson(state, { pretty: true }));
      status('فایل ذخیره ساخته شد؛ آن را جای امنی نگه دار.', 'ok');
    } catch (error) {
      status('ذخیرهٔ فایل ناموفق بود: ' + (error?.message || 'خطای نامشخص'), 'error');
    }
  };

  exportBtn.addEventListener('click', onExport);
  saveBtn?.addEventListener('click', onSave);
  importBtn.addEventListener('click', onImport);
  copyBtn?.addEventListener('click', onCopy);

  return {
    exportCode,
    applyCode,
    dispose() {
      exportBtn.removeEventListener('click', onExport);
      importBtn.removeEventListener('click', onImport);
      copyBtn?.removeEventListener('click', onCopy);
      saveBtn?.removeEventListener('click', onSave);
    },
  };
}
