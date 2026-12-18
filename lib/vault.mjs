/* TeleCloud — by @kizakixd (github.com/KiZakiXD · instagram @iamkizakixd · telegram @kizakixd) */
// File vault: index of files, each split into chunks.
//
// With a Telegram driver the chunks live as documents in your
// storage channel. Without one (dev mode) they live on local disk
// with the same layout, so the API behaves identically.

import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export const DEFAULT_CHUNK = 18 * 1024 * 1024; // under Bot API 20 MB download cap

export class Vault {
  constructor({ dataDir, driver = null, chunkSize = DEFAULT_CHUNK }) {
    this.dataDir = dataDir;
    this.driver = driver;
    this.chunkSize = chunkSize;
    this.indexPath = join(dataDir, 'files.json');
    this.files = {};
  }

  async init() {
    await mkdir(join(this.dataDir, 'blobs'), { recursive: true });
    try {
      this.files = JSON.parse(await readFile(this.indexPath, 'utf8')).files ?? {};
    } catch {
      this.files = {};
    }
    return this;
  }

  async save() {
    const tmp = `${this.indexPath}.${randomUUID()}.tmp`;
    await writeFile(tmp, JSON.stringify({ files: this.files }, null, 2));
    await rename(tmp, this.indexPath);
  }

  get driverKind() {
    return this.driver ? 'telegram' : 'local';
  }

  async put(buffer, { name, type, visibility = 'public' }) {
    const hash = createHash('sha256').update(buffer).digest('hex');
    const id = hash.slice(0, 16);
    const existing = this.files[id];
    if (existing && existing.hash === hash) {
      existing.name = sanitizeName(name);
      existing.visibility = visibility;
      await this.save();
      return { ...existing, deduped: true };
    }
    const chunks = [];
    const parts = Math.max(1, Math.ceil(buffer.length / this.chunkSize));
    for (let i = 0; i < parts; i += 1) {
      const slice = buffer.subarray(i * this.chunkSize, (i + 1) * this.chunkSize);
      const partName = parts > 1 ? `${sanitizeName(name)}.part${i + 1}of${parts}` : sanitizeName(name);
      if (this.driver) {
        const stored = await this.driver.putChunk(slice, partName);
        chunks.push({ fileId: stored.fileId, messageId: stored.messageId, size: slice.length });
      } else {
        const blobName = `${hash}.${i}`;
        await writeFile(join(this.dataDir, 'blobs', blobName), slice);
        chunks.push({ blob: blobName, size: slice.length });
      }
    }
    const record = {
      id, hash,
      name: sanitizeName(name),
      type, size: buffer.length,
      visibility: visibility === 'private' ? 'private' : 'public',
      chunks, createdAt: Date.now(), downloads: 0,
      driver: this.driverKind,
    };
    this.files[id] = record;
    await this.save();
    return { ...record, deduped: false };
  }

  get(id) {
    return this.files[id] ?? null;
  }

  list(query = '') {
    const needle = query.toLowerCase();
    return Object.values(this.files)
      .filter((f) => !needle || f.name.toLowerCase().includes(needle))
      .sort((a, b) => b.createdAt - a.createdAt);
  }

  async readChunk(chunk) {
    if (chunk.fileId) {
      if (!this.driver) throw new Error('file is on telegram but no driver configured');
      return this.driver.getChunk(chunk.fileId);
    }
    return readFile(join(this.dataDir, 'blobs', chunk.blob));
  }

  /** Yield the file bytes, optionally only [start, end]. */
  async *stream(record, range = null) {
    let position = 0;
    for (const chunk of record.chunks) {
      const chunkStart = position;
      const chunkEnd = position + chunk.size - 1;
      position += chunk.size;
      if (range && (chunkEnd < range.start || chunkStart > range.end)) continue;
      const bytes = await this.readChunk(chunk);
      if (!range) {
        yield bytes;
      } else {
        const from = Math.max(0, range.start - chunkStart);
        const to = Math.min(bytes.length, range.end - chunkStart + 1);
        yield bytes.subarray(from, to);
      }
    }
  }

  async remove(id) {
    const record = this.files[id];
    if (!record) return false;
    delete this.files[id];
    await this.save();
    for (const chunk of record.chunks) {
      if (chunk.messageId && this.driver) await this.driver.removeChunk(chunk.messageId);
      if (chunk.blob) await unlink(join(this.dataDir, 'blobs', chunk.blob)).catch(() => {});
    }
    return true;
  }

  async countDownload(id) {
    const record = this.files[id];
    if (!record) return;
    record.downloads += 1;
    clearTimeout(this._timer);
    this._timer = setTimeout(() => this.save().catch(() => {}), 2000);
    this._timer.unref?.();
  }

  stats() {
    const files = this.list();
    return {
      driver: this.driverKind,
      files: files.length,
      bytes: files.reduce((sum, f) => sum + f.size, 0),
      chunks: files.reduce((sum, f) => sum + f.chunks.length, 0),
      downloads: files.reduce((sum, f) => sum + f.downloads, 0),
    };
  }
}

export function sanitizeName(name) {
  const base = String(name ?? 'file').split(/[\\/]/).pop().trim();
  return base.replace(/[^\w.\- ]+/g, '_').slice(0, 180) || 'file';
}
