<p align="center">
  <img src="brand/logo.svg" width="420" alt="TeleCloud">
</p>

# TeleCloud

File CDN and document database where the storage is a Telegram
channel. Files are split into chunks, posted to your channel by
your own bot, and served back over HTTP with a stable link.
Collections work like a small Mongo: JSON documents, query
operators, snapshots pushed to the same channel.

Zero dependencies. Node 20+ standard library only.

## Setup (5 minutes)

1. Open **@BotFather** in Telegram, send `/newbot`, follow the
   prompts, copy the token it gives you.
2. Create a **private channel** — this is your storage. Name it
   whatever, nobody sees it.
3. Add your bot to the channel as **admin** (it needs to post and
   delete messages).
4. Get the channel id. Easiest: forward any message from the
   channel to **@userinfobot**, it replies with the id. Channel ids
   look like `-1001234567890`. Alternative: post in the channel,
   then open
   `https://api.telegram.org/bot<TOKEN>/getUpdates`
   and read `chat.id`.
5. Run it:

```bash
git clone https://github.com/KiZakiXD/TeleCloud.git
cd TeleCloud
TELEGRAM_BOT_TOKEN=123456:ABC-your-token \
TELECLOUD_CHAT_ID=-1001234567890 \
TELECLOUD_KEYS="panel:change-this-long-secret:admin" \
npm start
```

Panel: `http://127.0.0.1:8793`

No token yet? `npm start` alone runs on local disk with the same
API, so you can click around first and wire Telegram after.

## Files / CDN

```bash
# upload (raw body, filename in the path)
curl -X PUT --data-binary @photo.png \
  -H "Authorization: Bearer change-this-long-secret" \
  http://127.0.0.1:8793/api/files/photo.png
# -> { "id": "...", "url": "http://127.0.0.1:8793/f/<id>/photo.png", "chunks": 1 }

curl http://127.0.0.1:8793/f/<id>/photo.png -o photo.png
```

- Big files are chunked at 18 MB, because the Bot API caps
  downloads at 20 MB per file (uploads at 50 MB). A 100 MB video
  becomes 6 documents in your channel and one link for you.
- Same bytes upload once: dedupe by SHA-256, `deduped: true`.
- Delivery: ETag/304, byte ranges (video seeking works),
  immutable cache headers for public files.
- Private files: add header `x-telecloud-visibility: private`;
  downloads then need an admin key.
- HTML/SVG/JS uploads are served sandboxed, so a stored page
  cannot run on your domain.

## Database

Collections of JSON documents, Mongo-flavoured:

```bash
# insert
curl -X POST http://127.0.0.1:8793/api/db/users \
  -H "Authorization: Bearer change-this-long-secret" \
  -H "content-type: application/json" \
  -d '{"name":"cahya","age":21,"tags":["owner"]}'

# find with operators
curl -X POST http://127.0.0.1:8793/api/db/users/find \
  -H "Authorization: Bearer change-this-long-secret" \
  -H "content-type: application/json" \
  -d '{"query":{"age":{"$gte":18},"tags":{"$contains":"owner"}},"sort":{"age":-1},"limit":50}'

# update / delete
curl -X POST http://127.0.0.1:8793/api/db/users/update \
  -H "Authorization: Bearer change-this-long-secret" \
  -H "content-type: application/json" \
  -d '{"query":{"name":"cahya"},"patch":{"$inc":{"age":1},"$set":{"active":true}}}'
```

Operators: `$eq $ne $gt $gte $lt $lte $in $nin $contains $exists`,
nested paths like `profile.city`, sort/limit/skip.

Backup is one call — the whole database goes to your channel as a
JSON document, restore takes its `fileId` back:

```bash
curl -X POST http://127.0.0.1:8793/api/db/snapshot \
  -H "Authorization: Bearer change-this-long-secret"
curl -X POST http://127.0.0.1:8793/api/db/restore \
  -H "Authorization: Bearer change-this-long-secret" \
  -H "content-type: application/json" \
  -d '{"fileId":"<from snapshot>"}'
```

## Config

| Env | Default | What |
| --- | --- | --- |
| `TELEGRAM_BOT_TOKEN` | empty | Bot token from BotFather. Empty = local disk. |
| `TELECLOUD_CHAT_ID` | empty | Storage channel/group id, e.g. `-100...` |
| `TELECLOUD_KEYS` | empty | `name:secret:scope,...` scopes: `write`, `admin` |
| `TELECLOUD_HOST` | `127.0.0.1` | Bind address |
| `TELECLOUD_PORT` | `8793` | Port |
| `TELECLOUD_DATA` | `./data` | Index + database directory. Back this up. |
| `TELECLOUD_MAX_MB` | `250` | Max upload size |

Without `TELECLOUD_KEYS` it runs in open dev mode and says so at
startup. Set keys before exposing it anywhere.

## Straight talk about limits

- Bot API: 50 MB upload / 20 MB download per document. Chunking
  hides the download cap; uploads of huge files still take a while
  because every chunk is a separate request.
- Telegram is not a storage provider and this is not S3. It is a
  practical hack for personal projects, bots that need file
  hosting, and small databases. Do not put the only copy of
  something irreplaceable here.
- The `data/` directory holds the index mapping file ids to
  Telegram `file_id`s. Lose it and the channel is just a pile of
  documents. Back it up (or snapshot the DB part to the channel).
- Your bot token controls the storage. Treat it like a password.

## Layout

```text
app/    entry point
lib/    telegram client, vault (chunking), docdb, auth, server
web/    panel, Telegram Desktop look, no build step
test/   fake Bot API + API tests
docs/   architecture notes
brand/  logo and mark
```

## License

MIT.

---

**Maintained by [@kizakixd](https://github.com/KiZakiXD)**

[GitHub](https://github.com/KiZakiXD) ·
[Instagram](https://instagram.com/iamkizakixd) ·
[Telegram](https://t.me/kizakixd)
