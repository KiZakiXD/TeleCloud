/* TeleCloud — by @kizakixd (github.com/KiZakiXD · instagram @iamkizakixd · telegram @kizakixd) */
// Document database, Mongo-flavoured, JSON on disk.
//
// Collections of JSON documents with the query operators people
// actually reach for: $eq $ne $gt $gte $lt $lte $in $nin $contains
// $exists, plus $set/$inc updates, sort, limit, skip. Snapshots of
// the whole database can be pushed to Telegram as one document and
// restored from its file_id, so the channel doubles as backup.

import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const OPERATORS = {
  $eq: (a, b) => a === b,
  $ne: (a, b) => a !== b,
  $gt: (a, b) => a > b,
  $gte: (a, b) => a >= b,
  $lt: (a, b) => a < b,
  $lte: (a, b) => a <= b,
  $in: (a, b) => Array.isArray(b) && b.includes(a),
  $nin: (a, b) => Array.isArray(b) && !b.includes(a),
  $contains: (a, b) => (Array.isArray(a) && a.includes(b))
    || (typeof a === 'string' && a.includes(String(b))),
  $exists: (a, b) => (a !== undefined) === Boolean(b),
};

function getPath(doc, path) {
  return path.split('.').reduce((acc, key) => acc?.[key], doc);
}

export function matches(doc, query = {}) {
  for (const [field, condition] of Object.entries(query)) {
    const value = getPath(doc, field);
    if (condition && typeof condition === 'object' && !Array.isArray(condition)
        && Object.keys(condition).some((k) => k.startsWith('$'))) {
      for (const [op, operand] of Object.entries(condition)) {
        const fn = OPERATORS[op];
        if (!fn) throw new Error(`unknown operator: ${op}`);
        if (!fn(value, operand)) return false;
      }
    } else if (value !== condition) {
      return false;
    }
  }
  return true;
}

export class DocDB {
  constructor(dataDir) {
    this.dataDir = dataDir;
    this.path = join(dataDir, 'db.json');
    this.collections = {};
  }

  async init() {
    await mkdir(this.dataDir, { recursive: true });
    try {
      this.collections = JSON.parse(await readFile(this.path, 'utf8')).collections ?? {};
    } catch {
      this.collections = {};
    }
    return this;
  }

  async save() {
    const tmp = `${this.path}.${randomUUID()}.tmp`;
    await writeFile(tmp, JSON.stringify({ collections: this.collections }, null, 2));
    await rename(tmp, this.path);
  }

  collectionNames() {
    return Object.entries(this.collections)
      .map(([name, docs]) => ({ name, documents: docs.length }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  #collection(name) {
    if (!/^[a-zA-Z][\w-]{0,63}$/.test(name)) {
      throw Object.assign(new Error(`bad collection name: ${name}`), { status: 400 });
    }
    this.collections[name] ??= [];
    return this.collections[name];
  }

  async insert(name, doc) {
    if (!doc || typeof doc !== 'object' || Array.isArray(doc)) {
      throw Object.assign(new Error('document must be a JSON object'), { status: 400 });
    }
    const docs = this.#collection(name);
    const record = { _id: doc._id ?? randomUUID().slice(0, 12), ...doc };
    if (docs.some((d) => d._id === record._id)) {
      throw Object.assign(new Error(`duplicate _id: ${record._id}`), { status: 409 });
    }
    record._createdAt = Date.now();
    docs.push(record);
    await this.save();
    return record;
  }

  find(name, query = {}, { sort, limit = 100, skip = 0 } = {}) {
    let docs = this.#collection(name).filter((doc) => matches(doc, query));
    if (sort) {
      const [[field, dir]] = Object.entries(sort);
      docs = docs.sort((a, b) => {
        const va = getPath(a, field);
        const vb = getPath(b, field);
        return (va < vb ? -1 : va > vb ? 1 : 0) * (dir < 0 ? -1 : 1);
      });
    }
    const total = docs.length;
    return { total, documents: docs.slice(skip, skip + Math.min(limit, 1000)) };
  }

  async update(name, query, patch) {
    const docs = this.#collection(name);
    let changed = 0;
    for (const doc of docs) {
      if (!matches(doc, query)) continue;
      for (const [field, value] of Object.entries(patch.$set ?? {})) {
        doc[field] = value;
      }
      for (const [field, value] of Object.entries(patch.$inc ?? {})) {
        doc[field] = (Number(doc[field]) || 0) + Number(value);
      }
      doc._updatedAt = Date.now();
      changed += 1;
    }
    if (changed) await this.save();
    return changed;
  }

  async remove(name, query) {
    const docs = this.#collection(name);
    const kept = docs.filter((doc) => !matches(doc, query));
    const removed = docs.length - kept.length;
    this.collections[name] = kept;
    if (removed) await this.save();
    return removed;
  }

  snapshot() {
    return Buffer.from(JSON.stringify(
      { app: 'telecloud', exportedAt: new Date().toISOString(),
        collections: this.collections }, null, 2));
  }

  async restore(buffer) {
    const parsed = JSON.parse(buffer.toString());
    if (!parsed.collections || typeof parsed.collections !== 'object') {
      throw Object.assign(new Error('not a telecloud snapshot'), { status: 400 });
    }
    this.collections = parsed.collections;
    await this.save();
    return this.collectionNames();
  }
}
