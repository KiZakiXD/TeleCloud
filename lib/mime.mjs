/* TeleCloud — by @kizakixd (github.com/KiZakiXD · instagram @iamkizakixd · telegram @kizakixd) */
const TYPES = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif',
  webp: 'image/webp', avif: 'image/avif', svg: 'image/svg+xml',
  mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime',
  mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg',
  pdf: 'application/pdf', zip: 'application/zip', gz: 'application/gzip',
  json: 'application/json', txt: 'text/plain; charset=utf-8',
  md: 'text/markdown; charset=utf-8', html: 'text/html; charset=utf-8',
  apk: 'application/vnd.android.package-archive',
};
export const SCRIPTABLE = new Set(['html', 'htm', 'svg', 'js', 'mjs', 'xml']);
export const extensionOf = (name) =>
  (/\.([a-z0-9]+)$/i.exec(name ?? '')?.[1] ?? '').toLowerCase();
export const typeForName = (name) =>
  TYPES[extensionOf(name)] ?? 'application/octet-stream';
