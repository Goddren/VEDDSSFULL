// check-wallet-connection.ts — the DeFi crypto-wallet connection layer.
// Bugs found in the Dec 4, 2026 audit (post Render→Vultr migration):
//  1. account-aggregator read defi_wallets with columns that don't exist
//     (wallet_address, chain) — the query threw, a bare catch swallowed it,
//     and connected DeFi wallets silently never reached ABBA's account
//     snapshots. defi_wallets is a raw-SQL-only table (not in the Drizzle
//     schema), so nothing type-checked the column names.
//  2. The hot-wallet snapshot route fell back to chain 'ethereum' when the
//     user had no engine-config row — contradicting the schema default
//     ('base') and the connect form's default (Base), so a Base hot wallet
//     showed $0 USDC / 0 gas.
//  3. Hot-wallet connect stored ANY chain string without verifying it —
//     a bad chain "connected" fine and only failed later at swap time.
//  4. GET /api/defi/hotwallet returned inactive rows, and the client shows
//     "connected" off the address alone — every other reader filters
//     is_active, this one didn't.
// Run: npx tsx scripts/check-wallet-connection.ts
import * as fs from 'fs';
import { DEFI_CHAINS, addressFromPrivateKey } from '../server/services/defi-swap';

let pass = 0, fail = 0;
function check(name: string, ok: boolean, extra = '') {
  if (ok) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; console.log(`  ✗ ${name} ${extra}`); }
}

const aggregator = fs.readFileSync('server/services/account-aggregator.ts', 'utf8');
const routes = fs.readFileSync('server/routes.ts', 'utf8');
const walletsDdl = fs.readFileSync('server/services/ensure-defi-wallets-table.ts', 'utf8');
const hotDdl = fs.readFileSync('server/services/ensure-defi-hotwallet-table.ts', 'utf8');
const index = fs.readFileSync('server/index.ts', 'utf8');
const enginePage = fs.readFileSync('client/src/pages/crypto-engine.tsx', 'utf8');

console.log('A. Persistence — both wallet tables live in raw-SQL ensure DDL (boot-safe)');
check('A1 defi_wallets ensured at boot', index.includes('ensureDefiWalletsTable()'));
check('A2 defi_hot_wallets ensured at boot', index.includes('ensureDefiHotWalletTable()'));
check('A3 defi_wallets DDL has the address column the readers use', walletsDdl.includes('"address" text NOT NULL'));
check('A4 defi_wallets DDL has NO wallet_address column (the phantom column)', !walletsDdl.includes('wallet_address'));
check('A5 defi_hot_wallets DDL stores chain + encrypted key only', hotDdl.includes('"encrypted_private_key"') && hotDdl.includes('"chain"'));

console.log('B. Aggregator reads the columns that actually exist');
check('B1 aggregator no longer selects wallet_address from defi_wallets', !/FROM defi_wallets[^`]*wallet_address/.test(aggregator) && !aggregator.includes('w.wallet_address'));
check('B2 aggregator selects the real address column', aggregator.includes('SELECT id, address FROM defi_wallets'));
check('B3 aggregator only counts active wallets', aggregator.includes('FROM defi_wallets WHERE user_id = $1 AND is_active = true'));
check('B4 aggregator label uses w.address, not the phantom fields', aggregator.includes('maskTail(w.address)') && !aggregator.includes('w.chain'));

console.log('C. Hot-wallet snapshot chain fallback matches the real defaults');
check('C1 no ethereum fallback left on the snapshot route', !routes.includes("cfg?.defi_chain || 'ethereum'"));
check('C2 snapshot falls back to the wallet’s own connected chain', routes.includes("cfg?.defi_chain || hw.chain || 'base'"));
check('C3 snapshot selects the wallet chain', routes.includes('SELECT address, chain FROM defi_hot_wallets'));

console.log('D. Hot-wallet connect verifies before it saves');
check('D1 connect validates the chain against DEFI_CHAINS', routes.includes('DEFI_CHAINS[chainKey]'));
check('D2 bad chain gets plain-words refusal', routes.includes("That chain isn't supported yet"));
check('D3 chain is normalized before it is stored', routes.includes("String(chain).trim().toLowerCase()"));
check('D4 address is still derived from the key at connect (key proves itself)', routes.includes('addressFromPrivateKey(String(privateKey))'));

console.log('E. Connection state can’t say connected when it isn’t');
check('E1 GET /api/defi/hotwallet only returns active rows', routes.includes('FROM defi_hot_wallets WHERE user_id=$1 AND is_active=true'));

console.log('F. Behavior — chain table and key derivation');
const formChains = ['base', 'arbitrum', 'optimism', 'polygon', 'ethereum'];
check('F1 every chain the connect form offers exists in DEFI_CHAINS', formChains.every(c => !!DEFI_CHAINS[c]), Object.keys(DEFI_CHAINS).join(','));
check('F2 the form still offers exactly the supported chains', formChains.every(c => enginePage.includes(`<option value="${c}">`)));
// Throwaway in-process test key (ethers random wallet) — never a user key,
// never printed. Proves the connect-time derivation path round-trips.
import { ethers } from 'ethers';
const testWallet = ethers.Wallet.createRandom();
let derived = '';
try { derived = addressFromPrivateKey(testWallet.privateKey); } catch { /* counted below */ }
check('F3 addressFromPrivateKey derives the wallet’s own address', derived === testWallet.address);
check('F4 an invalid key is rejected at connect-time derivation', (() => { try { addressFromPrivateKey('not-a-key'); return false; } catch { return true; } })());
check('F5 DEFI_CHAINS entries all carry chainId + rpc', Object.values(DEFI_CHAINS).every(c => c.chainId > 0 && c.rpc.startsWith('https://')));

console.log(`\ncheck-wallet-connection: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
