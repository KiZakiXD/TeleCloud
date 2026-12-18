/* TeleCloud — by @kizakixd (github.com/KiZakiXD · instagram @iamkizakixd · telegram @kizakixd) */
// HTTP layer: CDN delivery, file API, document DB API, panel.

import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { Auth, parseKeys } from './auth.mjs';
import { DocDB } from './docdb.mjs';
import { SCRIPTABLE, extensionOf, typeForName } from './mime.mjs';
import { TelegramDriver } from './telegram.mjs';
import { Vault, sanitizeName } from './vault.mjs';

const WEB_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'web');
const WEB_FILES = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/app.css': ['app.css', 'text/css; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
};

export async function createTeleCloud(options = {}) {
  const dataDir = options.dataDir ?? process.env.TELECLOUD_DATA ?? './data';
  const maxBytes = options.maxBytes
    ?? Number(process.env.TELECLOUD_MAX_MB ?? 200) * 1024 * 1024;
  const token = options.telegramToken ?? process.env.TELEGRAM_BOT_TOKEN;
  const chatId = options.telegramChatId ?? process.env.TELECLOUD_CHAT_ID;
  const driver = options.driver
    ?? (token && chatId ? new TelegramDriver({ token, chatId }) : null);
  const auth = new Auth(options.keys ?? parseKeys(process.env.TELECLOUD_KEYS));
  const vault = await new Vault({
    dataDir, driver, chunkSize: options.chunkSize,
  }).init();
  const db = await new DocDB(dataDir).init();

  function sendJson(res, status, payload) {
    const body = JSON.stringify(payload);
    res.writeHead(status, {
      'content-type': 'application/json',
      'content-length': Buffer.byteLength(body),
    });
    res.end(body);
  }

  function publicRecord(record, req) {
    const proto = req.headers['x-forwarded-proto'] ?? 'http';
    const host = req.headers.host ?? 'localhost';
    const { chunks, ...rest } = record;
    return {
      ...rest,
      chunks: chunks.length,
      url: `${proto}://${host}/f/${record.id}/${encodeURIComponent(record.name)}`,
    };
  }

  async function readBody(req, limit = maxBytes) {
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > limit) {
        throw Object.assign(new Error('body too large'), { status: 413 });
      }
      chunks.push(chunk);
    }
    return Buffer.concat(chunks);
  }

  async function readJson(req) {
    const body = await readBody(req, 1024 * 1024);
    return body.length ? JSON.parse(body.toString()) : {};
  }

  async function handleDownload(req, res, id, url) {
    const record = vault.get(id);
    if (!record) return sendJson(res, 404, { error: 'not found' });
    if (record.visibility === 'private' && !auth.require(req, 'admin')) {
      return sendJson(res, 403, { error: 'private file' });
    }
    const etag = `"${record.hash}"`;
    const headers = {
      'content-type': record.type,
      etag,
      'cache-control': record.visibility === 'public'
        ? 'public, max-age=31536000, immutable' : 'private, no-store',
      'x-content-type-options': 'nosniff',
      'accept-ranges': 'bytes',
      'content-disposition': `${url.searchParams.get('dl') ? 'attachment' : 'inline'}; filename="${record.name}"`,
    };
    if (SCRIPTABLE.has(extensionOf(record.name))) {
      headers['content-security-policy'] = "default-src 'none'; sandbox";
    }
    if (req.headers['if-none-match'] === etag) {
      res.writeHead(304, headers);
      return res.end();
    }
    let range = null;
    const match = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '');
    if (match) {
      let start = match[1] === '' ? null : Number(match[1]);
      let end = match[2] === '' ? null : Number(match[2]);
      if (start === null) {
        start = Math.max(0, record.size - (end ?? 0));
        end = record.size - 1;
      } else {
        end = Math.min(end ?? record.size - 1, record.size - 1);
      }
      if (start > end || start >= record.size) {
        res.writeHead(416, { 'content-range': `bytes */${record.size}` });
        return res.end();
      }
      range = { start, end };
      headers['content-range'] = `bytes ${start}-${end}/${record.size}`;
      headers['content-length'] = end - start + 1;
      res.writeHead(206, headers);
    } else {
      headers['content-length'] = record.size;
      res.writeHead(200, headers);
    }
    if (req.method === 'HEAD') return res.end();
    vault.countDownload(id);
    for await (const chunk of vault.stream(record, range)) {
      if (!res.write(chunk)) await new Promise((r) => res.once('drain', r));
    }
    res.end();
  }

  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://telecloud.local');
      const path = url.pathname;

      if (WEB_FILES[path] && req.method === 'GET') {
        const [file, type] = WEB_FILES[path];
        res.writeHead(200, { 'content-type': type, 'cache-control': 'no-cache' });
        return res.end(await readFile(join(WEB_DIR, file)));
      }
      if (path === '/api/health') {
        return sendJson(res, 200, {
          app: 'telecloud', version: '1.0.0',
          driver: vault.driverKind, openDevMode: auth.openDevMode,
          files: vault.stats(), collections: db.collectionNames(),
        });
      }

      const download = /^\/f\/([\w-]+)(?:\/.*)?$/.exec(path);
      if (download && (req.method === 'GET' || req.method === 'HEAD')) {
        return await handleDownload(req, res, download[1], url);
      }

      // Everything below needs a key (unless open dev mode).
      const upload = /^\/api\/files\/(.+)$/.exec(path);
      if (upload && req.method === 'PUT') {
        if (!auth.require(req, 'write')) return sendJson(res, 401, { error: 'missing or wrong API key' });
        const name = sanitizeName(decodeURIComponent(upload[1]));
        const record = await vault.put(await readBody(req), {
          name, type: typeForName(name),
          visibility: req.headers['x-telecloud-visibility'] === 'private'
            ? 'private' : 'public',
        });
        return sendJson(res, 201, publicRecord(record, req));
      }
      if (path === '/api/files' && req.method === 'GET') {
        if (!auth.require(req, 'write')) return sendJson(res, 401, { error: 'unauthorized' });
        return sendJson(res, 200,
          vault.list(url.searchParams.get('q') ?? '')
            .map((record) => publicRecord(record, req)));
      }
      const fileById = /^\/api\/files\/([\w-]+)$/.exec(path);
      if (fileById && req.method === 'DELETE') {
        if (!auth.require(req, 'admin')) return sendJson(res, 401, { error: 'admin key required' });
        const removed = await vault.remove(fileById[1]);
        return sendJson(res, removed ? 200 : 404,
                        removed ? { deleted: fileById[1] } : { error: 'not found' });
      }

      if (path === '/api/db/collections' && req.method === 'GET') {
        if (!auth.require(req, 'write')) return sendJson(res, 401, { error: 'unauthorized' });
        return sendJson(res, 200, db.collectionNames());
      }
      if (path === '/api/db/snapshot' && req.method === 'POST') {
        if (!auth.require(req, 'admin')) return sendJson(res, 401, { error: 'admin key required' });
        if (!driver) return sendJson(res, 400, { error: 'no telegram driver configured' });
        const stored = await driver.putChunk(db.snapshot(),
          `telecloud-db-${new Date().toISOString().slice(0, 10)}.json`);
        return sendJson(res, 201, { fileId: stored.fileId, messageId: stored.messageId });
      }
      if (path === '/api/db/restore' && req.method === 'POST') {
        if (!auth.require(req, 'admin')) return sendJson(res, 401, { error: 'admin key required' });
        if (!driver) return sendJson(res, 400, { error: 'no telegram driver configured' });
        const { fileId } = await readJson(req);
        const collections = await db.restore(await driver.getChunk(fileId));
        return sendJson(res, 200, { restored: collections });
      }
      const docs = /^\/api\/db\/([a-zA-Z][\w-]{0,63})(\/find|\/update|\/delete)?$/.exec(path);
      if (docs) {
        if (!auth.require(req, 'write')) return sendJson(res, 401, { error: 'unauthorized' });
        const [, collection, action] = docs;
        if (!action && req.method === 'POST') {
          return sendJson(res, 201, await db.insert(collection, await readJson(req)));
        }
        if (action === '/find' && req.method === 'POST') {
          const body = await readJson(req);
          return sendJson(res, 200, db.find(collection, body.query ?? {}, body));
        }
        if (action === '/update' && req.method === 'POST') {
          const body = await readJson(req);
          return sendJson(res, 200,
            { updated: await db.update(collection, body.query ?? {}, body.patch ?? {}) });
        }
        if (action === '/delete' && req.method === 'POST') {
          if (!auth.require(req, 'admin')) return sendJson(res, 401, { error: 'admin key required' });
          const body = await readJson(req);
          return sendJson(res, 200,
            { deleted: await db.remove(collection, body.query ?? {}) });
        }
      }
      return sendJson(res, 404, { error: 'not found' });
    } catch (err) {
      return sendJson(res, err.status ?? 500, { error: err.message });
    }
  });

  return { server, vault, db, auth, driver };
}
