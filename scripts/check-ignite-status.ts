import { readFileSync } from 'fs';
import { serializeEngineState } from '../server/services/engine-state-serialize';

let fail = 0;
const ok = (name: string, cond: boolean) => { console.log(cond ? 'PASS' : 'FAIL', name); if (!cond) fail++; };

// Reproduce Dec 15: state carrying a setInterval Timeout + Set + cycle.
const timer = setInterval(() => {}, 300000);
const state: any = {
  status: 'running',
  scanCount: 3,
  config: { pairs: ['XAUUSD'], scanIntervalMs: 30000 },
  mindState: { blockedStrategies: new Set(['orb']) },
  _scanHeartbeat: timer,
  _lastMarketAnalysis: { big: true },
};
state.self = state;
let json = '';
try { json = JSON.stringify(serializeEngineState(state)); } catch { /* fail below */ }
clearInterval(timer);
ok('circular timer state serializes', json.length > 0);
const parsed = json ? JSON.parse(json) : {};
ok('status running preserved', parsed.status === 'running');
ok('heartbeat stripped', !('_scanHeartbeat' in parsed));
ok('internal cache stripped', !('_lastMarketAnalysis' in parsed));
ok('Set becomes array', Array.isArray(parsed.mindState?.blockedStrategies));
ok('null state', serializeEngineState(null) === null);

const engine = readFileSync('server/services/live-trading-engine.ts', 'utf8');
ok('heartbeat not stored on state', !engine.includes('_scanHeartbeat'));
ok('heartbeat in module map', engine.includes('scanHeartbeatIntervals[userId]'));
const routes = readFileSync('server/routes.ts', 'utf8');
ok('status route serializes', routes.includes('...serializeEngineState(state), weeklyProgress'));
ok('start route serializes', routes.includes('state: serializeEngineState(state)'));
const client = readFileSync('client/src/pages/weekly-strategy.tsx', 'utf8');
ok('client flips from start response', client.includes("queryClient.setQueryData(['/api/vedd-live-engine/status'], data.state)"));
ok('client honest when not running', client.includes('Engine did not confirm running'));

console.log(fail ? `${fail} FAILED` : 'ALL PASSED');
process.exit(fail ? 1 : 0);
