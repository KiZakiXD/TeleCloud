# Security

- The bot token is the keys to the storage. Anyone holding it can
  read and delete everything in the channel. Keep it in env, never
  commit it, rotate it in BotFather if it leaks.
- Set `TELECLOUD_KEYS` before exposing the panel/API. Without keys
  it runs in open dev mode and warns at startup.
- Use a private channel, and only add the bot (plus people you
  trust with the raw files).
- Put a reverse proxy with TLS in front for anything public.
