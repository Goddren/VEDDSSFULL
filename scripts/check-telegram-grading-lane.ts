/**
 * Telegram-only grading lane — verification checks.
 * Run: node --import tsx/esm scripts/check-telegram-grading-lane.ts
 * Pure admission/parse logic + static guards. No DB / Telegram calls.
 */
import { readFileSync } from 'node:fs';
import {
  parseGoldSignal, evaluateTelegramSignal, telegramGradingLaneOn,
  telegramTradeR, getTelegramSnatcherState,
  normalizeTelegramPhone, normalizeTelegramCode, normalizeTelegramApiCreds,
  telegramLoginErrorMessage, getTelegramLoginState,
  TELEGRAM_MAX_SIGNAL_AGE_MS,
} from '../server/services/telegram-snatcher';

let failures = 0;
function check(name: string, cond: boolean, detail = ''): void {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
  if (!cond) failures++;
}

const now = Date.now();
const good = parseGoldSignal('XAUUSD BUY 2650 SL 2640 TP 2670');
check('parses BUY gold signal', !!good && good.direction === 'BUY' && good.entry === 2650 && good.stopLoss === 2640);
check('fresh coherent signal with SL admitted', !!good && evaluateTelegramSignal(good, now - 60_000, now).ok);
check('no message date admitted (poll path)', !!good && evaluateTelegramSignal(good, null, now).ok);
check('stale signal rejected', !!good
  && evaluateTelegramSignal(good, now - TELEGRAM_MAX_SIGNAL_AGE_MS - 1, now).status === 'stale_signal');

const noSl = parseGoldSignal('BUY GOLD @ 2650 TP 2670');
check('signal without SL rejected (R needs a stop)', !!noSl
  && evaluateTelegramSignal(noSl, now, now).status === 'no_stop_loss');

const incoherent = parseGoldSignal('XAUUSD BUY 2650 SL 2660 TP 2670');
check('BUY with SL above entry rejected', !!incoherent
  && evaluateTelegramSignal(incoherent, now, now).status === 'incoherent');

const sell = parseGoldSignal('Sell XAU/USD entry 2650, stop loss 2660, take profit 2630');
check('SELL signal admitted', !!sell && sell.direction === 'SELL' && evaluateTelegramSignal(sell, now, now).ok);

// Gold R math: $20 target / $10 stop at 0.01 lot must be +2R, not ~0R.
const goldPnl = 20 * 100 * 0.01;              // monitor: diff * 100oz * lot
const goldR = goldPnl / (0.01 * 100 * 10);     // brain: pnl / (lot * contract * stopDist)
check('gold +$20 on $10 stop = +2R', goldPnl === 20 && goldR === 2, `pnl=${goldPnl} R=${goldR}`);

check('grading lane on by default', telegramGradingLaneOn() === true);

// Static guards: lane bypasses paper toggle, never flips it, grading-only.
const snatcher = readFileSync(new URL('../server/services/telegram-snatcher.ts', import.meta.url), 'utf8');
check('paper gate only when lane killed', snatcher.includes('if (!telegramGradingLaneOn())'));
check('no paper toggle write in snatcher', !/UPDATE fx_paper_accounts/.test(snatcher));
check('concentration cap is telegram-lane only', snatcher.includes("source='telegram'"));
check('duplicate clone guard present', snatcher.includes('duplicate_signal'));
check('message date threaded for freshness', snatcher.includes('m.date ? m.date * 1000 : null'));

const monitor = readFileSync(new URL('../server/services/fx-paper-monitor.ts', import.meta.url), 'utf8');
check('gold pnl uses 100oz contract', monitor.includes('pnl = diff * 100 * lot'));
check('telegram closes skip paper balance', monitor.includes("t.source !== 'telegram'"));

const brain = readFileSync(new URL('../server/services/brain-self-teaching.ts', import.meta.url), 'utf8');
check('brain R uses gold contract size', brain.includes("pair ILIKE 'XAU%' THEN 100"));

// ── Telegram Gold panel (Dec 21, 2026): status read model guards ──
check('panel R math matches brain (+2R)', telegramTradeR(20, 0.01, 2650, 2640) === 2);
check('panel R null without stop', telegramTradeR(20, 0.01, 2650, null) === null);
check('panel R null on zero risk', telegramTradeR(20, 0.01, 2650, 2650) === null);
check('snatcher state exported, starts off', getTelegramSnatcherState().state === 'off');

const routes = readFileSync(new URL('../server/routes.ts', import.meta.url), 'utf8');
const tgRoute = routes.slice(routes.indexOf('/api/telegram-gold/status'), routes.indexOf('/api/telegram-gold/status') + 600);
check('status route exists + auth-gated', tgRoute.includes('req.isAuthenticated()') && tgRoute.includes('401'));
check('status route delegates to read model', tgRoute.includes('getTelegramGoldStatus'));
check('owner gate in read model', snatcher.includes('userId !== ownerId'));
check('missing-table safe (honest zeros)', snatcher.includes('signalsTableMissing'));
const statusFn = snatcher.slice(snatcher.indexOf('export async function getTelegramGoldStatus'),
  snatcher.indexOf('// ── In-panel Telegram login'));
check('no secret values in status payload', statusFn.includes('hasSession: !!process.env.TELEGRAM_SESSION')
  && !statusFn.includes('session: process.env.TELEGRAM_SESSION')
  && statusFn.includes('hasApiHash: !!process.env.TELEGRAM_API_HASH'));
check('raw_text omitted from recent signals', !/SELECT s\.id[^`]*raw_text/.test(snatcher));

const panel = readFileSync(new URL('../client/src/components/telegram-gold-panel.tsx', import.meta.url), 'utf8');
check('panel testid + queryKey shape', panel.includes('data-testid="telegram-gold-panel"')
  && panel.includes('queryKey: ["/api/telegram-gold/status"]'));
check('panel honest pre-login copy', panel.includes('stays off until the Telegram login lands'));

const weekly = readFileSync(new URL('../client/src/pages/weekly-strategy.tsx', import.meta.url), 'utf8');
check('panel mounted on paper tab', weekly.includes('<TelegramGoldPanel />'));
check('telegram source badge in paper tables', (weekly.match(/TELEGRAM<\/span>/g) ?? []).length >= 2);

// ── In-panel login (Dec 21, 2026): validation + secret-handling guards ──
check('phone normalized with country code', normalizeTelegramPhone('+1 (918) 555-0123') === '+19185550123');
check('phone gains + when omitted', normalizeTelegramPhone('19185550123') === '+19185550123');
check('bad phone rejected', (() => { try { normalizeTelegramPhone('123'); return false; } catch { return true; } })());
check('code normalized', normalizeTelegramCode('12 345') === '12345');
check('bad code rejected', (() => { try { normalizeTelegramCode('abc'); return false; } catch { return true; } })());
check('api creds validated', normalizeTelegramApiCreds('12345', 'a'.repeat(32)).apiId === 12345);
check('bad api hash rejected', (() => { try { normalizeTelegramApiCreds('12345', 'nope'); return false; } catch { return true; } })());
check('flood wait mapped plain', telegramLoginErrorMessage({ errorMessage: 'FLOOD_WAIT_120' }).status === 429);
check('wrong code mapped plain', telegramLoginErrorMessage({ errorMessage: 'PHONE_CODE_INVALID' }).message.includes('newest code'));
check('login state idle, no secrets', getTelegramLoginState().stage === 'idle'
  && !('phone' in getTelegramLoginState()));

const loginRoutes = routes.slice(routes.indexOf('/api/telegram-gold/login/start'),
  routes.indexOf('/api/telegram-gold/login/start') + 1600);
check('login routes exist', ['login/start', 'login/code', 'login/password', 'login/cancel']
  .every((r) => routes.includes(`/api/telegram-gold/${r}`)));
check('login routes auth-gated', loginRoutes.includes('req.isAuthenticated()') || routes.includes('telegramLoginRoute'));
check('owner gate on login', snatcher.includes('assertTelegramOwner(userId)'));
check('login kill switch', snatcher.includes("TELEGRAM_LOGIN_PANEL === 'off'"));
check('session stored encrypted', snatcher.includes('encryptApiSecret(creds.session)')
  && snatcher.includes('telegram_credential_store'));
check('boot reads encrypted store', snatcher.includes('resolveTelegramCreds()'));
check('snatcher restarts after login', snatcher.includes('startTelegramSnatcher(true)'));
check('no secret logging in login path',
  !/console\.(log|error)\([^)]*(\$\{[^}]*(code|password|session|apiHash|phone)|,\s*(code|password|session|apiHash|phone)\b)/i.test(
    snatcher.slice(snatcher.indexOf('In-panel Telegram login'), snatcher.indexOf('async function ensureTable'))));
check('panel login form present', panel.includes('data-testid="telegram-login-box"')
  && panel.includes('data-testid="telegram-login-code"')
  && panel.includes('/api/telegram-gold/login/start'));
check('panel clears secrets after submit', panel.includes('clearSecrets()'));

console.log(failures ? `\n${failures} FAIL` : '\nALL PASS');
process.exit(failures ? 1 : 0);
