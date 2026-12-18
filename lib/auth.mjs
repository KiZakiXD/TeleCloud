/* TeleCloud — by @kizakixd (github.com/KiZakiXD · instagram @iamkizakixd · telegram @kizakixd) */
import { createHash, timingSafeEqual } from 'node:crypto';

export function parseKeys(raw) {
  if (!raw) return [];
  return raw.split(',').map((entry) => {
    const [name, secret, scope] = entry.split(':');
    return { name: name?.trim(), secret: secret?.trim(),
             scope: scope?.trim() === 'admin' ? 'admin' : 'write' };
  }).filter((k) => k.name && k.secret);
}

const digest = (v) => createHash('sha256').update(String(v)).digest();

export class Auth {
  constructor(keys) { this.keys = keys; }
  get openDevMode() { return this.keys.length === 0; }
  identify(req) {
    if (this.openDevMode) return { name: 'dev', scope: 'admin' };
    const header = req.headers.authorization ?? '';
    const presented = header.startsWith('Bearer ')
      ? header.slice(7) : req.headers['x-telecloud-key'];
    if (!presented) return null;
    const presentedDigest = digest(presented);
    return this.keys.find((k) => timingSafeEqual(presentedDigest, digest(k.secret))) ?? null;
  }
  require(req, scope) {
    const key = this.identify(req);
    if (!key) return null;
    if (scope === 'admin' && key.scope !== 'admin') return null;
    return key;
  }
}
