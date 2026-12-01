// Recovered asset paths begin with '/', but Vite may be deployed below a URL
// prefix. Strip the leading slash and resolve against the configured base.
export function assetUrl(path, base = import.meta.env?.BASE_URL || '/') {
  const prefix = base.endsWith('/') ? base : `${base}/`;
  return prefix + path.replace(/^\/+/, '');
}
