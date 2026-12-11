// One-time Telegram login helper — generates the TELEGRAM_SESSION string
// for the signal snatcher. Run on the server (or anywhere with the repo's
// node_modules):  TELEGRAM_API_ID=... TELEGRAM_API_HASH=... node scripts/telegram-login.mjs
// It asks for the phone number, the code Telegram sends, and the 2FA
// password if set, then prints the session string to save in .env as
// TELEGRAM_SESSION. The session is full account access — treat it like a
// password, never commit it.
import { TelegramClient } from 'telegram';
import { StringSession } from 'telegram/sessions/index.js';
import readline from 'node:readline';

const apiId = parseInt(process.env.TELEGRAM_API_ID || '0', 10);
const apiHash = process.env.TELEGRAM_API_HASH || '';
if (!apiId || !apiHash) {
  console.error('Set TELEGRAM_API_ID and TELEGRAM_API_HASH first (from my.telegram.org).');
  process.exit(1);
}

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const ask = (q) => new Promise((res) => rl.question(q, res));

const client = new TelegramClient(new StringSession(''), apiId, apiHash, {
  connectionRetries: 5,
  useWSS: true,
});
await client.start({
  phoneNumber: async () => ask('Phone number (with country code): '),
  phoneCode: async () => ask('Code Telegram sent you: '),
  password: async () => ask('2FA password (blank if none): '),
  onError: (err) => console.error(err),
});
console.log('\nLogged in. Save this in the server .env:\n');
console.log(`TELEGRAM_SESSION=${client.session.save()}`);
rl.close();
process.exit(0);
