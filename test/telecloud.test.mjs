/* TeleCloud — by @kizakixd (github.com/KiZakiXD · instagram @iamkizakixd · telegram @kizakixd) */
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { parseKeys } from '../lib/auth.mjs';
import { DocDB, matches } from '../lib/docdb.mjs';
import { createTeleCloud } from '../lib/server.mjs';
import { TelegramDriver } from '../lib/telegram.mjs';

/** In-memory fake of the Telegram Bot API. */
function fakeTelegram() {
  const files = new Map();
  let counter = 0;
  const fetchImpl = async (url, options = {}) => {
    const json = (payload) => ({
      ok: true, status: 200, json: async () => payload,
    });
    if (url.endsWith('/sendDocument')) {
      const blob = options.body.get('document');
      const bytes = Buffer.from(await blob.arrayBuffer());
      counter += 1;
      const fileId = `file-${counter}`;
      files.set(fileId, bytes);
      return json({ ok: true, result: {
        message_id: counter,
        document: { file_id: fileId, file_size: bytes.length },
      } });
    }
    if (url.endsWith('/getFile')) {
      const { file_id } = JSON.parse(options.body);
      return json({ ok: true, result: { file_path: `docs/${file_id}` } });
    }
    if (url.includes('/file/bot')) {
      const fileId = url.split('/').pop();
      const bytes = files.get(fileId);
      return {
        ok: Boolean(bytes), status: bytes ? 200 : 404,
        arrayBuffer: async () => bytes.buffer.slice(
          bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
      };
    }
    if (url.endsWith('/deleteMessage')) return json({ ok: true, result: true });
    return json({ ok: false, description: 'unknown method' });
  };
  return { fetchImpl, files };
}

async function boot(t, options = {}) {
  const dataDir = await mkdtemp(join(tmpdir(), 'telecloud-'));
  const { server } = await createTeleCloud({ dataDir, ...options });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  return `http://127.0.0.1:${server.address().port}`;
}

test('telegram driver: chunked upload stitches back together', async (t) => {
  const fake = fakeTelegram();
  const driver = new TelegramDriver({
    token: 'test-token', chatId: '-1001', fetchImpl: fake.fetchImpl,
  });
  const base = await boot(t, { driver, chunkSize: 8 });
  const body = Buffer.from('0123456789ABCDEFGHIJ'); // 20 bytes -> 3 chunks
  const up = await fetch(`${base}/api/files/big.bin`, { method: 'PUT', body });
  assert.equal(up.status, 201);
  const record = await up.json();
  assert.equal(record.chunks, 3);
  assert.equal(fake.files.size, 3);

  const got = await fetch(record.url);
  assert.equal(Buffer.from(await got.arrayBuffer()).toString(), body.toString());

  const ranged = await fetch(record.url, { headers: { range: 'bytes=9-12' } });
  assert.equal(ranged.status, 206);
  assert.equal(await ranged.text(), '9ABC');

  const del = await fetch(`${base}/api/files/${record.id}`, { method: 'DELETE' });
  assert.equal(del.status, 200);
  assert.equal((await fetch(record.url)).status, 404);
});

test('local driver works without telegram configured', async (t) => {
  const base = await boot(t);
  const health = await (await fetch(`${base}/api/health`)).json();
  assert.equal(health.driver, 'local');
  const up = await fetch(`${base}/api/files/note.txt`,
    { method: 'PUT', body: 'local hello' });
  const record = await up.json();
  assert.equal(await (await fetch(record.url)).text(), 'local hello');
});

test('document database: operators, update, snapshot restore', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'telecloud-db-'));
  const db = await new DocDB(dir).init();
  await db.insert('users', { name: 'cahya', age: 21, tags: ['owner'] });
  await db.insert('users', { name: 'budi', age: 17, tags: [] });
  await db.insert('users', { name: 'sari', age: 30, tags: ['admin'] });

  assert.equal(db.find('users', { age: { $gte: 21 } }).total, 2);
  assert.equal(db.find('users', { tags: { $contains: 'admin' } }).total, 1);
  assert.equal(db.find('users', { name: { $in: ['budi', 'sari'] } }).total, 2);
  const sorted = db.find('users', {}, { sort: { age: -1 } }).documents;
  assert.equal(sorted[0].name, 'sari');

  assert.equal(await db.update('users', { name: 'budi' },
    { $inc: { age: 1 }, $set: { active: true } }), 1);
  assert.equal(db.find('users', { name: 'budi' }).documents[0].age, 18);

  const snapshot = db.snapshot();
  const restored = await new DocDB(
    await mkdtemp(join(tmpdir(), 'telecloud-db2-'))).init();
  await restored.restore(snapshot);
  assert.equal(restored.find('users', {}).total, 3);

  assert.equal(await db.remove('users', { age: { $lt: 18 } }), 0);
  assert.equal(matches({ a: { b: 2 } }, { 'a.b': { $gt: 1 } }), true);
});

test('db api and auth scopes', async (t) => {
  const keys = parseKeys('bot:write-secret:write,me:admin-secret:admin');
  const base = await boot(t, { keys });
  const write = { authorization: 'Bearer write-secret',
                  'content-type': 'application/json' };
  const noKey = await fetch(`${base}/api/db/notes`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}',
  });
  assert.equal(noKey.status, 401);

  const inserted = await fetch(`${base}/api/db/notes`, {
    method: 'POST', headers: write,
    body: JSON.stringify({ title: 'first', pinned: true }),
  });
  assert.equal(inserted.status, 201);
  const found = await fetch(`${base}/api/db/notes/find`, {
    method: 'POST', headers: write,
    body: JSON.stringify({ query: { pinned: true } }),
  });
  assert.equal((await found.json()).total, 1);

  const deleteAsWrite = await fetch(`${base}/api/db/notes/delete`, {
    method: 'POST', headers: write, body: JSON.stringify({ query: {} }),
  });
  assert.equal(deleteAsWrite.status, 401);
});
