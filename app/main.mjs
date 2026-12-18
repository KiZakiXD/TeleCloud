/* TeleCloud — by @kizakixd (github.com/KiZakiXD · instagram @iamkizakixd · telegram @kizakixd) */
import { createTeleCloud } from '../lib/server.mjs';

const host = process.env.TELECLOUD_HOST ?? '127.0.0.1';
const port = Number(process.env.TELECLOUD_PORT ?? 8793);
const { server, vault, auth } = await createTeleCloud();

server.listen(port, host, () => {
  console.log('');
  console.log('  TeleCloud — telegram-backed CDN + document database');
  console.log('  by @kizakixd · github.com/KiZakiXD · instagram @iamkizakixd · telegram @kizakixd');
  console.log(`  Panel  : http://${host}:${port}/`);
  console.log(`  Files  : http://${host}:${port}/f/<id>/<name>`);
  console.log(`  Driver : ${vault.driverKind}`
    + (vault.driverKind === 'local'
      ? ' (set TELEGRAM_BOT_TOKEN + TELECLOUD_CHAT_ID for telegram storage)'
      : ''));
  if (auth.openDevMode) {
    console.log('  WARNING: no TELECLOUD_KEYS set — open dev mode.');
  }
  console.log('');
});
