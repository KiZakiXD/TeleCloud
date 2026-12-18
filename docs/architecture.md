# How TeleCloud works

```text
upload -> split into 18 MB chunks -> sendDocument to your channel
       -> index keeps id, hash, chunk file_ids
download -> getFile per chunk -> stream parts in order to the client
database -> collections in db.json, snapshot = one JSON document
            uploaded to the same channel, restore by file_id
```

- `lib/telegram.mjs` — Bot API client (sendDocument, getFile,
  deleteMessage).
- `lib/vault.mjs` — file index, chunking, dedupe by SHA-256,
  range-aware streaming. Falls back to local disk with no token.
- `lib/docdb.mjs` — document collections, query operators,
  snapshot/restore.
- `lib/server.mjs` — HTTP API + CDN delivery + panel hosting.
- `web/` — panel in Telegram Desktop's palette and layout habits.
- `app/main.mjs` — entry point and console banner.

Honest limits: Bot API uploads cap at 50 MB per document and
downloads at 20 MB per file, which is why chunks are 18 MB.
Telegram is not a storage company; this is a fun, practical hack
for personal projects, not an S3 replacement for production data
you cannot lose. Keep the data directory backed up — it holds the
index that maps ids to file_ids.
