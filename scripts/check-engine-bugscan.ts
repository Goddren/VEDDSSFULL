import { readFileSync } from 'fs';
const checks:[string,string,string][]=[
['sol gate','server/services/sol-engine.ts','confirmingStrats.length === 0) continue'],
['brain sort','server/services/brain-shadow.ts','sort((a,b)=>a.timestamp-b.timestamp)'],
['fx sanity','server/services/fx-decision-shadow.ts',"outcome='unpriced'"],
['mae cols','server/index.ts','mae_pnl double precision'],
['paper restore','server/index.ts','row.isPaperMode === true'],
['aes variant','server/services/all-engine-strategies.ts',"'aes') RETURNING"],
['order_flow paused','server/services/cryptocom-scanner.ts','order_flow paused'],
['esm fix','server/services/polymarket-us-engine.ts',"import('./kalshi-performance')"],
['heartbeat','server/services/live-trading-engine.ts','fx-scan-heartbeat'],
];
let fail=0; for(const [n,p,s] of checks){const ok=readFileSync(p,'utf8').includes(s); console.log(ok?'PASS':'FAIL',n); if(!ok)fail++;}
console.log(fail?`${fail} FAILED`:'ALL PASSED'); process.exit(fail?1:0);
