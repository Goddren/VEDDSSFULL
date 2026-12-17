/** Kalshi spread-explore (Dec 17 audit) — marginal band shadow explore.
 * Run: node --import tsx/esm scripts/check-kalshi-spread-explore.ts */
import { readFileSync } from 'node:fs';
import { spreadExploreEligible, selectiveGateDecision, spreadFlag } from '../server/services/win-mind';
let failures=0,total=0; const check=(n:string,c:boolean)=>{total++;console.log(`${c?'PASS':'FAIL'}  ${n}`);if(!c)failures++;};
const src=(p:string)=>readFileSync(p,'utf8');
// sl 1.5 targetR2 => target 3% ; cap 30bps, band 30-60bps
const base={slPct:1.5,targetR:2,htfAligned:true,confluence:2};
check('A1 41bps marginal eligible', spreadExploreEligible({...base,spreadBps:41}));
check('A2 60bps edge eligible', spreadExploreEligible({...base,spreadBps:60}));
check('A3 61bps over 20% no', !spreadExploreEligible({...base,spreadBps:61}));
check('A4 30bps at cap not blocked-band', !spreadExploreEligible({...base,spreadBps:30}));
check('A5 300bps overnight hard no', !spreadExploreEligible({...base,spreadBps:300}));
check('A6 101bps hard no even wide target', !spreadExploreEligible({spreadBps:101,slPct:4,targetR:2,htfAligned:true,confluence:3}));
check('A7 75bps ceiling eligible wide target', spreadExploreEligible({spreadBps:75,slPct:2.5,targetR:2,htfAligned:true,confluence:2}));
check('A8 76bps over ceiling no', !spreadExploreEligible({spreadBps:76,slPct:2.5,targetR:2,htfAligned:true,confluence:2}));
check('B1 HTF opposed no', !spreadExploreEligible({...base,spreadBps:41,htfAligned:false}));
check('B2 HTF null no', !spreadExploreEligible({...base,spreadBps:41,htfAligned:null}));
check('B3 conf1 no', !spreadExploreEligible({...base,spreadBps:41,confluence:1}));
check('B4 NaN spread no', !spreadExploreEligible({...base,spreadBps:NaN}));
process.env.KALSHI_SPREAD_EXPLORE='off';
check('B5 kill switch off', !spreadExploreEligible({...base,spreadBps:41}));
delete process.env.KALSHI_SPREAD_EXPLORE;
const d1=selectiveGateDecision({family:'momentum',regime:'range',htfAligned:true,confluence:2,spreadBlock:true,spreadExploreEligible:true});
check('C1 spread block explore-eligible in band', d1.action==='block'&&d1.reason==='winmind_spread'&&d1.exploreEligible);
const d2=selectiveGateDecision({family:'momentum',regime:'range',htfAligned:true,confluence:2,spreadBlock:true});
check('C2 spread block hard by default', d2.exploreEligible===false);
check('C3 normal cap unchanged flag', spreadFlag({spreadBps:41,slPct:1.5,targetR:2})===true && spreadFlag({spreadBps:20,slPct:1.5,targetR:2})===false);
const shadow=src('server/services/kalshi-stock-shadow.ts'), wm=src('server/services/win-mind.ts');
check('D1 lane wires eligibility', shadow.includes('spreadExploreEligible({ spreadBps, slPct'));
check('D2 spread_explore tag+log', shadow.includes("'spread_explore'") && src('server/services/kalshi-perp-brain.ts').includes("'spread_explore'"));
check('D3 shared explore cap lane', shadow.includes("lane: 'kalshi_perp_selective'"));
check('D4 spread_bps column+stamp', wm.includes('spread_bps DOUBLE PRECISION') && wm.includes('ADD COLUMN IF NOT EXISTS spread_bps') && shadow.includes('spreadBps, expectancyBucket'));
check('D5 SW v391', src('client/public/sw.js').includes('vedd-v391'));
console.log(`\n${total-failures}/${total} passed`); if(failures)process.exit(1);
