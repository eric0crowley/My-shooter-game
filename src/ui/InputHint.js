export function inputHint(keyboard, touch) {
  return globalThis.document?.body?.classList?.contains?.('touch-device') ? touch : keyboard;
}
