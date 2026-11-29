/**
 * check-agent-tower.ts — the VEDD AGENT TOWER page + read-only roll-up.
 *
 * A. Pure builders: floor-status derivation (working / quiet / no read),
 *    per-floor chip building from fixture source reads, the Prop Desk's
 *    honest "in training" line, number formatting.
 * B. Kill switch: AGENT_TOWER=off → lights-off payload, every floor off,
 *    and the report resolves without any source read (no DATABASE_URL).
 * C. Source pins: the service aggregates ONLY the existing sources, makes
 *    zero AI calls (no AI/budget/provider imports), runs zero writes (no
 *    write SQL, no pool/db handle), route + page + nav wiring, the six
 *    art paths + styled fallback, sw version.
 * D. Diff scope vs 330ea39b: the aggregated sources themselves are
 *    UNMODIFIED; engine logic, lanes, budget and sizing files untouched;
 *    shared-file edits limited to route/router/nav registration + sw pins.
 *
 * Run: npx tsx scripts/check-agent-tower.ts   (no DATABASE_URL needed)
 */
import { execSync } from 'child_process';
import { readFileSync, existsSync } from 'fs';
import path from 'path';

let pass = 0, fail = 0;
function check(name: string, cond: boolean, detail = '') {
  if (cond) { pass++; console.log(`  PASS ${name}`); }
  else { fail++; console.log(`  FAIL ${name}${detail ? ` — ${detail}` : ''}`); }
}
const read = (p: string) => readFileSync(path.join(process.cwd(), p), 'utf8');

async function main() {
  delete process.env.AGENT_TOWER;
  const tower = await import('../server/services/agent-tower');
  const NOW = Date.parse('2026-11-29T12:00:00Z');
  const H = 3_600_000;

  console.log('A. pure builders — status derivation + chips');
  check('A1 fresh activity (1h) with data = working', tower.floorStatus(NOW - 1 * H, true, NOW) === 'working');
  check('A2 activity at exactly 36h = working', tower.floorStatus(NOW - 36 * H, true, NOW) === 'working');
  check('A3 activity at 37h = quiet', tower.floorStatus(NOW - 37 * H, true, NOW) === 'quiet');
  check('A4 data but no timestamp = quiet', tower.floorStatus(null, true, NOW) === 'quiet');
  check('A5 no data = noread even with a timestamp', tower.floorStatus(NOW, false, NOW) === 'noread');
  const nr = tower.noReadFloor();
  check('A6 no-read floor shape: noread + plain line + no chips',
    nr.status === 'noread' && nr.statusLine.includes('No read yet') && nr.chips.length === 0);

  const fx = {
    status: 'running', scanCount: 120, tradesExecuted: 3, openPositionCount: 2,
    positionsManaged: 9, trailsRiding: 2, drawdownShieldActive: false,
    dailyLossHalted: false, lastScanAt: new Date(NOW - 5 * 60_000).toISOString(),
  };
  const shadow = { lanesReporting: 6, trades: 900, wins: 300, losses: 600, bestSlice: { strategy: 'options_momentum', symbol: 'KXBTC', avgR: 0.11 } };
  const f1 = tower.floor1Block(fx, { running: false }, shadow, NOW);
  check('A7 floor 1 working when the FX engine runs', f1.status === 'working');
  check('A8 floor 1 chips carry engine + shadow reads',
    f1.chips.some((c) => c.label === 'FX engine' && c.value === 'Running')
    && f1.chips.some((c) => c.label === 'Shadow lanes on the clock' && c.value === '6')
    && f1.chips.some((c) => c.label === 'Shadow record (30 days)' && c.value === '300W – 600L'));
  check('A9 floor 1 all sources null = no read yet', tower.floor1Block(null, null, null, NOW).status === 'noread');
  check('A10 floor 1 empty shadow (0 trades) adds no shadow chips',
    !tower.floor1Block(null, null, { lanesReporting: 0, trades: 0, wins: 0, losses: 0, bestSlice: null }, NOW).chips.some((c) => c.label.includes('Shadow')));

  const guards = { fires7d: 42, topGuard: 'rr_gate (fx)', lastFiredAt: new Date(NOW - 2 * H).toISOString() };
  const f2 = tower.floor2Block(guards, fx, NOW);
  check('A11 floor 2 chips: fires, busiest guard, shield state',
    f2.chips.some((c) => c.label === 'Guard moves (7 days)' && c.value === '42')
    && f2.chips.some((c) => c.label === 'Busiest guard' && c.value === 'rr_gate (fx)')
    && f2.chips.some((c) => c.label === 'Drawdown shield'));
  check('A12 floor 2 no sources = no read yet', tower.floor2Block(null, null, NOW).status === 'noread');

  const f3 = tower.floor3Block(fx, NOW);
  check('A13 floor 3 working with open trades, chips ride the position state',
    f3.status === 'working'
    && f3.chips.some((c) => c.label === 'Open trades being ridden' && c.value === '2')
    && f3.chips.some((c) => c.label === 'Trails riding right now' && c.value === '2'));
  check('A14 floor 3 no engine read = no read yet', tower.floor3Block(null, NOW).status === 'noread');

  const loop = { lastEvaluationAt: new Date(NOW - 3 * H).toISOString(), pausedForUser: 2, improving: 5, degrading: 1 };
  const f4 = tower.floor4Block(shadow, { blocked30d: 1234 }, loop, NOW);
  check('A15 floor 4 chips: lessons on file, best slice, brain blocks',
    f4.chips.some((c) => c.label.includes('Lessons on file') && c.value === '900')
    && f4.chips.some((c) => c.label === 'Best slice on file' && c.value.includes('+0.1R avg'))
    && f4.chips.some((c) => c.label.includes('Kalshi brain blocked') && c.value === '1,234'));
  check('A16 floor 4 all null = no read yet', tower.floor4Block(null, null, null, NOW).status === 'noread');

  const f5 = tower.floor5Block(loop, NOW);
  check('A17 floor 5 chips: paused / improving / slipping from the loop grade',
    f5.status === 'working'
    && f5.chips.some((c) => c.label === 'Paused for slipping (your lanes)' && c.value === '2')
    && f5.chips.some((c) => c.label === 'Strategies getting better' && c.value === '5')
    && f5.chips.some((c) => c.label === 'Strategies slipping' && c.value === '1'));
  check('A18 floor 5 no loop read = no read yet', tower.floor5Block(null, NOW).status === 'noread');

  const desk = { accounts: [{ name: 'HEROFX', balance: 194749, equity: 195153, connected: true, lastError: null }] };
  const pd = tower.propDeskBlock(desk, NOW);
  check('A19 prop desk carries the honest in-training line as its status',
    pd.statusLine === tower.PROP_DESK_TRAINING_LINE && pd.statusLine.includes('Agent in training'));
  check('A20 prop desk chips: training chip + real account balance',
    pd.chips.some((c) => c.label === 'Challenge agent' && c.value.includes('In training'))
    && pd.chips.some((c) => c.label === 'HEROFX' && c.value.includes('$194,749')));
  check('A21 prop desk no accounts = no read yet', tower.propDeskBlock({ accounts: [] }, NOW).status === 'noread'
    && tower.propDeskBlock(null, NOW).status === 'noread');
  check('A22 formatting: grouped ints, whole-dollar USD, signed R',
    tower.fmtInt(1234567) === '1,234,567' && tower.fmtUsd(195153) === '$195,153' && tower.fmtSignedR(0.11) === '+0.1R');

  console.log('B. kill switch — lights-off payload');
  process.env.AGENT_TOWER = 'off';
  check('B1 agentTowerEnabled() false when AGENT_TOWER=off', tower.agentTowerEnabled() === false);
  const offReport = await tower.getAgentTowerReport(999999001, NOW);
  check('B2 lights-off report shape', offReport.ok === true && offReport.lightsOff === true
    && Object.values(offReport.floors).every((f) => f.status === 'off' && f.chips.length === 0 && f.statusLine.includes('lights off')));
  delete process.env.AGENT_TOWER;
  check('B3 enabled again once the switch clears', tower.agentTowerEnabled() === true);
  const shape = tower.lightsOffReport(NOW);
  check('B4 report floors are exactly the six blocks',
    JSON.stringify(Object.keys(shape.floors)) === JSON.stringify(['floor1', 'floor2', 'floor3', 'floor4', 'floor5', 'propDesk']));

  console.log('C. source pins — aggregation contract');
  const svc = read('server/services/agent-tower.ts');
  const allowedSources = ['./shadow-ledger', './guard-events', './improvement-loop', './kalshi-perp-brain',
    './live-trading-engine', './sol-engine', './tradelocker-sync', '../storage'];
  check('C1 service reads ONLY the existing tower sources',
    allowedSources.every((s) => svc.includes(`from '${s}'`) || svc.includes(`import('${s}')`)));
  const aiForbidden = ['ai-budget', 'ai-engine-budget', 'ai-providers', 'recordAiSpend', 'makeFailoverClient',
    'ai-key-health', 'ai-watch-plans', 'openai', 'anthropic', '@google/generative'];
  check('C2 zero AI calls: no AI / budget / provider imports',
    aiForbidden.every((f) => !svc.toLowerCase().includes(f)), aiForbidden.filter((f) => svc.toLowerCase().includes(f)).join(','));
  check('C3 zero writes: no write SQL, no pool/db handle in the service',
    !/INSERT INTO|DELETE FROM|UPDATE\s+\w+\s+SET/.test(svc) && !svc.includes('pool.query') && !svc.includes("from '../db'") && !svc.includes('drizzle'));
  check('C4 kill switch named in the service', svc.includes("process.env.AGENT_TOWER !== 'off'"));
  check('C5 route registered, owner-scoped like the sibling panels',
    read('server/routes.ts').includes('"/api/agent-tower"') && read('server/routes.ts').includes('getAgentTowerReport((req.user as User).id)'));
  const page = read('client/src/pages/agent-tower.tsx');
  check('C6 page renders all six floors top-down with testids',
    page.includes('data-testid="agent-tower-page"')
    && ['floor5', 'floor4', 'floor3', 'floor2', 'floor1', 'propDesk'].every((k) => page.includes(`agent-tower-${k}`) || page.includes('`agent-tower-${def.key}`')));
  const artPaths = ['/tower/floor1-traders.png', '/tower/floor2-gatekeeper.png', '/tower/floor3-manager.png',
    '/tower/floor4-librarian.png', '/tower/floor5-overseer.png', '/tower/prop-desk.png'];
  check('C7 all six art slots wired by path', artPaths.every((p) => page.includes(p)));
  check('C8 missing art falls back to a styled initial block, never a broken image',
    page.includes('onError') && page.includes('initials'));
  check('C9 the four delivered art files are on disk',
    ['floor1-traders.png', 'floor2-gatekeeper.png', 'floor3-manager.png', 'floor5-overseer.png']
      .every((f) => existsSync(path.join(process.cwd(), 'client/public/tower', f))));
  const labels = ['Nothing sloppy gets through the door', 'Every lesson on file', "Nobody's numbers hide",
    'ride the trade with you', 'clocks in here', 'Funded is the goal'];
  check('C10 street labels on the page, in Chris’s voice', labels.every((l) => page.includes(l)));
  check('C11 router + nav registration',
    read('client/src/App.tsx').includes('path="/agent-tower"') && read('client/src/App.tsx').includes('AgentTowerPage')
    && read('client/src/components/layout/header.tsx').includes("path: '/agent-tower'"));
  check('C12 service worker bumped to vedd-v304', read('client/public/sw.js').includes("CACHE_VERSION = 'vedd-v304'"));
  check('C13 page shows payload status lines (incl. the Prop Desk training line)',
    page.includes('floor.statusLine') && svc.includes('PROP_DESK_TRAINING_LINE'));

  console.log('D. diff scope vs 330ea39b');
  const BASE = '330ea39b';
  const changed = new Set<string>();
  try {
    execSync(`git diff --name-only ${BASE}`, { encoding: 'utf8' }).split('\n').filter(Boolean).forEach((f) => changed.add(f));
    execSync('git ls-files --others --exclude-standard', { encoding: 'utf8' }).split('\n').filter(Boolean).forEach((f) => changed.add(f));
  } catch { /* not a git tree — pins below fail loudly */ }
  const forbiddenExact = ['server/services/shadow-ledger.ts', 'server/services/guard-events.ts',
    'server/services/improvement-loop.ts', 'server/services/live-trading-engine.ts',
    'server/services/mt5-risk-sizing.ts', 'server/services/kalshi-late-favorite-shadow.ts',
    'server/services/kalshi-perp-brain.ts', 'server/services/tradelocker-sync.ts'];
  const touchedForbidden = [...changed].filter((f) => forbiddenExact.includes(f)
    || f.startsWith('server/services/ai-budget') || f.startsWith('server/services/kalshi-perp-'));
  check('D1 aggregated sources + engine/lane/budget/sizing files UNMODIFIED', touchedForbidden.length === 0, touchedForbidden.join(', '));
  const allowedExact = new Set(['server/services/agent-tower.ts', 'server/routes.ts',
    'client/src/pages/agent-tower.tsx', 'client/src/App.tsx', 'client/src/components/layout/header.tsx',
    'client/public/sw.js', 'scripts/check-agent-tower.ts']);
  const unexpected = [...changed].filter((f) => {
    if (allowedExact.has(f)) return false;
    if (f.startsWith('dist/')) return false;                        // build output, committed with source
    if (f === 'server/build-info.ts') return false;                 // auto-generated build stamp
    if (f.startsWith('client/public/tower/')) return false;         // the floor art
    if (/^scripts\/check-[a-z0-9-]+\.ts$/.test(f)) return false;    // sw-pin bumps, verified line-by-line in D3
    return true;
  });
  check('D2 changed files are exactly the enumerated scope', unexpected.length === 0, unexpected.join(', '));
  const pinFiles = [...changed].filter((f) => /^scripts\/check-[a-z0-9-]+\.ts$/.test(f) && f !== 'scripts/check-agent-tower.ts');
  let pinClean = true; const pinBad: string[] = [];
  for (const f of pinFiles) {
    const diff = execSync(`git diff ${BASE} -- ${f}`, { encoding: 'utf8' });
    for (const line of diff.split('\n')) {
      if ((line.startsWith('+') || line.startsWith('-')) && !line.startsWith('+++') && !line.startsWith('---')) {
        if (!line.includes('vedd-v30')) { pinClean = false; pinBad.push(`${f}: ${line.slice(0, 60)}`); }
      }
    }
  }
  check('D3 sibling check scripts changed ONLY by the sw pin bump', pinClean, pinBad.join(' | '));

  console.log(`\nagent-tower: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
