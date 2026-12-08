/**
 * check-entry-variants.ts — Entry Variants (2026-12-08): the entry-side
 * half of the Win-Side Brain. Spec:
 * goals/continuous-learning-upgrade-across-all-engines-kalshi-perp-first/
 * files/ENTRY-VARIANTS-SPEC.md.
 *
 * A. Knob schema: the typed schema only — valid combos pass, off-schema
 *    AI proposals are discarded mechanically (wrong values, missing or
 *    extra keys, wrong types).
 * B. V0 reproduces the parent: the control filter accepts every signal
 *    and its trigger enters immediately at the touch — the control must
 *    equal reality or every ΔR is fiction (same discipline as R0).
 * C. Class F grading: counterfactual filters on seeded parent trades
 *    (strong-only threshold, htf filter, favor-only, best session) +
 *    the paired-subset bar math and its edges.
 * D. Class T triggers: V1 confirming closes, V3 pullback at 0.3×ATR,
 *    breakout_confirm, retest, entry delay, expiry — on synthetic bars.
 * E. Promotion bar: the recipe bar reused (n 49/50 edge, ΔR edge,
 *    WR-drop edge, drawdown edge).
 * F. Retirement / starvation: 50 resolved retires; 30 days + < 20
 *    resolved starves; the edges just short of each.
 * G. Kill switches: ENTRY_VARIANTS / WIN_SIDE_BRAIN each read live.
 * H. Source pins: variant_id column ensured; the lane creates pending
 *    rows off approved parent signals, activates them on their trigger,
 *    runs variant books at R0 management, and stamps variant trades
 *    excluded from parent stats; parent caps/cooldowns ignore variant
 *    rows; the defaults route exists; the loop carries the section;
 *    the panel renders it; sw vedd-v329; the core module imports no AI
 *    service (the proposer module is the single AI touchpoint).
 * I. Diff scope vs main 7569d0a0: the AI pool, judge, watch plans,
 *    small-account ladder, sibling lanes, and the parent entry gates
 *    are untouched.
 *
 * Run: DATABASE_URL unset → all sections (pure + source pins only).
 *   npx tsx scripts/check-entry-variants.ts
 */
import { execSync } from 'child_process';
import { readFileSync } from 'fs';
import path from 'path';

let pass = 0, fail = 0;
function check(name: string, cond: boolean, detail = '') {
  if (cond) { pass++; console.log(`  PASS ${name}`); }
  else { fail++; console.log(`  FAIL ${name}${detail ? ` — ${detail}` : ''}`); }
}
const near = (a: number, b: number, eps = 1e-9) => Math.abs(a - b) <= eps;
const read = (p: string) => readFileSync(path.join(process.cwd(), p), 'utf8');

async function main() {
  for (const k of Object.keys(process.env)) if (k.startsWith('ENTRY_VARIANTS') || k.startsWith('WIN_SIDE')) delete process.env[k];

  const ev = await import('../server/services/entry-variants');
  type Knobs = import('../server/services/entry-variants').EntryVariantKnobs;
  const C: Knobs = { ...ev.CONTROL_KNOBS };

  // ── A. knob schema ──────────────────────────────────────────────
  console.log('A. knob schema');
  {
    check('A1 control validates', ev.validateVariantKnobs({ ...C }));
    check('A2 every starter menu entry validates', ev.STARTER_MENU.every((v: any) => ev.validateVariantKnobs(v.knobs)));
    check('A3 V1/V2/V3/V4 are the spec menu', ev.STARTER_MENU.map((v: any) => v.id).join(',') === 'V0,V1,V2,V3,V4');
    check('A4 unknown trigger_style rejected', !ev.validateVariantKnobs({ ...C, trigger_style: 'moon' }));
    check('A5 confirm_bars=3 rejected', !ev.validateVariantKnobs({ ...C, confirm_bars: 3 }));
    check('A6 min_strength=2.0 rejected', !ev.validateVariantKnobs({ ...C, min_strength: 2.0 }));
    check('A7 unknown context_filter rejected', !ev.validateVariantKnobs({ ...C, context_filter: 'everywhere' }));
    check('A8 entry_delay_min=30 rejected', !ev.validateVariantKnobs({ ...C, entry_delay_min: 30 }));
    check('A9 missing key rejected', !ev.validateVariantKnobs({ trigger_style: 'as_is', confirm_bars: 0, min_strength: 1.0, context_filter: 'none' }));
    check('A10 extra key rejected', !ev.validateVariantKnobs({ ...C, side_quest: true }));
    check('A11 wrong type rejected', !ev.validateVariantKnobs({ ...C, confirm_bars: '1' }));
    check('A12 null / array / string rejected', !ev.validateVariantKnobs(null) && !ev.validateVariantKnobs([1]) && !ev.validateVariantKnobs('V1'));
    check('A13 parseVariantKnobs returns null off-schema, copy on-schema', ev.parseVariantKnobs({ ...C, trigger_style: 'nope' }) === null && ev.parseVariantKnobs({ ...C })?.trigger_style === 'as_is');
    check('A14 classes: V0/V2/V4 are F, V1/V3 are T', ev.variantClass(ev.STARTER_MENU[0].knobs) === 'F' && ev.variantClass(ev.STARTER_MENU[2].knobs) === 'F' && ev.variantClass(ev.STARTER_MENU[4].knobs) === 'F' && ev.variantClass(ev.STARTER_MENU[1].knobs) === 'T' && ev.variantClass(ev.STARTER_MENU[3].knobs) === 'T');
    check('A15 a mixed filter+trigger variant is Class T (needs its own book)', ev.variantClass({ ...C, min_strength: 1.25, trigger_style: 'pullback' }) === 'T');
    check('A16 concurrency cap is 3; initial set is V1+V2+V4, V3 queued', ev.MAX_ACTIVE_VARIANTS_PER_STRATEGY === 3 && ev.INITIAL_ACTIVE_VARIANTS.join(',') === 'V1,V2,V4' && ev.INITIAL_QUEUED_VARIANTS.join(',') === 'V3');
    check('A17 knob descriptions are plain language', ev.describeKnobs(C) === 'exactly as the parent trades' && ev.describeKnobs(ev.STARTER_MENU[3].knobs).includes('0.3×ATR'));
  }

  // ── B. V0 reproduces the parent ──────────────────────────────────
  console.log('B. V0 reproduces the parent');
  {
    const ctx = { parentThreshold: 70, favorBuckets: [], bestSession: null };
    const cands = [
      { score: null, htfAligned: null, session: null, buckets: {} },
      { score: 50, htfAligned: false, session: 'overnight', buckets: { htf: 'against' } },
      { score: 95, htfAligned: true, session: 'regular', buckets: { htf: 'aligned' } },
    ];
    check('B1 V0 accepts every signal (nulls included)', cands.every((c) => ev.filterAccepts(C, c, ctx, 's')));
    const bars: import('../server/services/entry-variants').Bar15[] = [];
    const trig = ev.evaluateVariantTrigger(
      { knobs: C, direction: 'long', signalPrice: 100, atrPrice: 1, signalAtMs: 0, expiresAtMs: 4 * 3_600_000, touchPrice: 100.5 },
      bars, 1000);
    check('B2 V0 enters immediately at the touch', trig.action === 'enter' && trig.entryPrice === 100.5);
    check('B3 V0 is the baseline, never a challenger', ev.STARTER_MENU[0].id === 'V0' && ev.STARTER_MENU[0].blurb.includes('Control'));
  }

  // ── C. Class F grading ──────────────────────────────────────────
  console.log('C. Class F grading');
  {
    const ctx = { parentThreshold: 70, favorBuckets: [], bestSession: 'regular' };
    const cand = (over: any) => ({ score: 80, htfAligned: true, session: 'regular', buckets: { htf: 'aligned', session: 'regular' }, ...over });
    check('C1 V2 strong-only: 87.5 is the line (70 × 1.25)', ev.filterAccepts(ev.STARTER_MENU[2].knobs, cand({ score: 88 }), ctx, 's') && !ev.filterAccepts(ev.STARTER_MENU[2].knobs, cand({ score: 87 }), ctx, 's'));
    check('C2 V2 cannot judge a signal with no score (null ≠ strong)', !ev.filterAccepts(ev.STARTER_MENU[2].knobs, cand({ score: null }), ctx, 's'));
    check('C3 V4 aligned: htf true only', ev.filterAccepts(ev.STARTER_MENU[4].knobs, cand({}), ctx, 's') && !ev.filterAccepts(ev.STARTER_MENU[4].knobs, cand({ htfAligned: false }), ctx, 's') && !ev.filterAccepts(ev.STARTER_MENU[4].knobs, cand({ htfAligned: null }), ctx, 's'));
    check('C4 best_session: only the parent\u2019s best session', ev.filterAccepts({ ...C, context_filter: 'best_session' }, cand({}), ctx, 's') && !ev.filterAccepts({ ...C, context_filter: 'best_session' }, cand({ session: 'overnight' }), ctx, 's') && !ev.filterAccepts({ ...C, context_filter: 'best_session' }, cand({}), { ...ctx, bestSession: null }, 's'));
    const sess = [
      ...Array.from({ length: 12 }, () => ({ session: 'regular', rMultiple: 1 })),
      ...Array.from({ length: 12 }, () => ({ session: 'overnight', rMultiple: -1 })),
      ...Array.from({ length: 5 }, () => ({ session: 'premarket', rMultiple: 3 })),
    ];
    check('C5 bestSessionOf: best avgR among sessions with n ≥ 10', ev.bestSessionOf(sess) === 'regular');
    check('C6 bestSessionOf: no session qualifies → null', ev.bestSessionOf(sess.slice(0, 5)) === null);
    // Paired standings: variant takes the 50 winners, parent is 50/50.
    const parentRs = [...Array(50).fill(1), ...Array(50).fill(-1)];
    const variantRs = Array(50).fill(1);
    const st = ev.gradeVariantStanding('V2', 'F', variantRs, parentRs);
    check('C7 paired math: variant avg +1, parent 0, ΔR +1, WR 100% vs 50%', st.avgR === 1 && st.deltaR === 1 && st.winRate === 1 && st.deltaWinRate === 0.5);
    check('C8 bar clears at exactly 50 resolved', st.clearsBar === true && st.n === 50);
    const st49 = ev.gradeVariantStanding('V2', 'F', Array(49).fill(1), parentRs);
    check('C9 bar refuses at 49 (reason names the count)', st49.clearsBar === false && st49.barReasons.some((x) => x.includes('50')));
    const flat = ev.gradeVariantStanding('V2', 'F', [...Array(25).fill(1), ...Array(25).fill(-1)], parentRs);
    check('C10 no free bar: a filter that adds nothing does not clear', flat.clearsBar === false && flat.deltaR === 0);
    const wrDrop = ev.gradeVariantStanding('V2', 'F', [...Array(30).fill(0.5), ...Array(30).fill(-1)], [...Array(60).fill(1)]);
    check('C11 WR drop > 3 pts blocks the bar', wrDrop.clearsBar === false && wrDrop.barReasons.some((x) => x.includes('win rate')));
    const ddWorse = ev.gradeVariantStanding('V1', 'T', [1, 1, 1, -5, 1, 1], [1, 1, 1, -1, 1, 1]);
    check('C12 drawdown worse than parent blocks the bar', ddWorse.clearsBar === false && ddWorse.barReasons.some((x) => x.includes('drawdown')));
  }

  // ── D. Class T triggers ──────────────────────────────────────────
  console.log('D. Class T triggers');
  {
    const M = 15 * 60_000;
    const bar = (i: number, o: number, h: number, l: number, c: number) => ({ t: i * M, o, h, l, c });
    const base = { direction: 'long' as const, signalPrice: 100, atrPrice: 2, signalAtMs: 0, expiresAtMs: 4 * 3_600_000, touchPrice: 100.4 };
    // V1: one closed bar beyond the signal level confirms.
    const v1 = ev.STARTER_MENU[1].knobs;
    const noConfirm = ev.evaluateVariantTrigger({ knobs: v1, ...base }, [bar(0, 99, 100, 99, 99.5)], M);
    check('D1 V1 waits when no bar closed beyond the level', noConfirm.action === 'wait');
    const confirmed = ev.evaluateVariantTrigger({ knobs: v1, ...base }, [bar(0, 99, 101, 99, 100.8)], 2 * M);
    check('D2 V1 enters at the touch after 1 confirming close', confirmed.action === 'enter' && confirmed.entryPrice === 100.4);
    // V3: pullback to 100 − 0.3×2 = 99.4.
    const v3 = ev.STARTER_MENU[3].knobs;
    const noPull = ev.evaluateVariantTrigger({ knobs: v3, ...base }, [bar(0, 100, 101, 100, 100.5)], 2 * M);
    check('D3 V3 waits until price pulls back 0.3×ATR', noPull.action === 'wait');
    const pulled = ev.evaluateVariantTrigger({ knobs: v3, ...base }, [bar(0, 100, 101, 99.2, 99.8)], 2 * M);
    check('D4 V3 fills at the retrace level (99.4)', pulled.action === 'enter' && near(pulled.entryPrice, 99.4));
    // Short side mirrors: pullback level is 100 + 0.6 = 100.6.
    const pulledShort = ev.evaluateVariantTrigger({ knobs: v3, ...base, direction: 'short', touchPrice: 99.6 }, [bar(0, 100, 100.8, 99, 100.2)], 2 * M);
    check('D5 V3 short fills at signal + 0.3×ATR', pulledShort.action === 'enter' && near(pulledShort.entryPrice, 100.6));
    // breakout_confirm: first close beyond the level fills at the close.
    const bc = ev.evaluateVariantTrigger({ knobs: { ...C, trigger_style: 'breakout_confirm' }, ...base }, [bar(0, 99, 100, 99, 99.5), bar(1, 99.5, 101.5, 99.5, 101.2)], 3 * M);
    check('D6 breakout_confirm fills at the breaking close', bc.action === 'enter' && bc.entryPrice === 101.2);
    // retest: break, then a bar whose range touches the level again.
    const rt = ev.evaluateVariantTrigger({ knobs: { ...C, trigger_style: 'retest' }, ...base },
      [bar(0, 99, 101, 99, 100.8), bar(1, 100.8, 101.5, 100.0, 101.0)], 3 * M);
    check('D7 retest fills at the level after the break', rt.action === 'enter' && rt.entryPrice === 100);
    const rtNoBreak = ev.evaluateVariantTrigger({ knobs: { ...C, trigger_style: 'retest' }, ...base },
      [bar(0, 99, 100, 99, 99.5)], 2 * M);
    check('D8 retest waits when the level never broke', rtNoBreak.action === 'wait');
    // Delay + expiry.
    const delayed = ev.evaluateVariantTrigger({ knobs: { ...C, entry_delay_min: 15 }, ...base }, [], 5 * 60_000);
    check('D9 entry_delay holds the trigger for 15 min', delayed.action === 'wait');
    const delayedDone = ev.evaluateVariantTrigger({ knobs: { ...C, entry_delay_min: 15 }, ...base }, [], 16 * 60_000);
    check('D10 after the delay, as_is enters at the touch', delayedDone.action === 'enter');
    const stale = ev.evaluateVariantTrigger({ knobs: v3, ...base }, [], 4 * 3_600_000 + 1);
    check('D11 a signal with no trigger in 4h expires', stale.action === 'expire');
    // Confirm bars stack on a trigger: pullback + 1 confirm needs the bounce close.
    const pbConf = ev.evaluateVariantTrigger({ knobs: { ...C, trigger_style: 'pullback', confirm_bars: 1 }, ...base },
      [bar(0, 100, 101, 99.2, 99.8), bar(1, 99.8, 100.5, 99.8, 100.2)], 3 * M);
    check('D12 pullback + confirm needs the bounce close beyond the level', pbConf.action === 'enter' && pbConf.entryPrice === 100.4);
    const pbNoConf = ev.evaluateVariantTrigger({ knobs: { ...C, trigger_style: 'pullback', confirm_bars: 1 }, ...base },
      [bar(0, 100, 101, 99.2, 99.8), bar(1, 99.8, 99.9, 99.3, 99.3)], 3 * M);
    check('D13 pullback + confirm waits without the bounce', pbNoConf.action === 'wait');
  }

  // ── E. promotion bar (recipe bar reused) ─────────────────────────
  console.log('E. promotion bar');
  {
    check('E1 the bar IS the recipe bar', ev.gradeVariantStanding('V2', 'F', Array(50).fill(1), [...Array(50).fill(1), ...Array(50).fill(-1)]).clearsBar === true);
    const edge = ev.gradeVariantStanding('V2', 'F', Array(50).fill(0.15), Array(50).fill(0));
    check('E2 ΔR exactly +0.15 clears', near(edge.deltaR ?? 0, 0.15) && edge.clearsBar === true);
    const under = ev.gradeVariantStanding('V2', 'F', Array(50).fill(0.14), Array(50).fill(0));
    check('E3 ΔR +0.14 does not clear', under.clearsBar === false);
    const wrEdge = ev.gradeVariantStanding('V2', 'F', [...Array(97).fill(1), ...Array(3).fill(-1)], [...Array(100).fill(1)]);
    check('E4 WR drop of exactly 3 pts is allowed (no win-rate reason)', near(wrEdge.deltaWinRate ?? 0, -0.03) && !wrEdge.barReasons.some((x) => x.includes('win rate')));
    const wrOver = ev.gradeVariantStanding('V2', 'F', [...Array(96).fill(1), ...Array(4).fill(-1)], [...Array(100).fill(1)]);
    check('E4b WR drop past 3 pts blocks the bar', near(wrOver.deltaWinRate ?? 0, -0.04) && wrOver.barReasons.some((x) => x.includes('win rate')));
  }

  // ── F. retirement / starvation ───────────────────────────────────
  console.log('F. retirement / starvation');
  {
    const now = Date.now();
    const day = 86_400_000;
    check('F1 50 resolved retires', ev.variantLifecycle(50, now - 5 * day, now) === 'retired');
    check('F2 49 resolved still races', ev.variantLifecycle(49, now - 5 * day, now) === 'racing');
    check('F3 31 days + 19 resolved starves', ev.variantLifecycle(19, now - 31 * day, now) === 'starved');
    check('F4 31 days + 20 resolved does not starve', ev.variantLifecycle(20, now - 31 * day, now) === 'racing');
    check('F5 29 days + 0 resolved does not starve yet', ev.variantLifecycle(0, now - 29 * day, now) === 'racing');
    check('F6 retirement beats starvation (50 resolved at 40 days)', ev.variantLifecycle(50, now - 40 * day, now) === 'retired');
  }

  // ── G. kill switches ─────────────────────────────────────────────
  console.log('G. kill switches');
  {
    check('G1 defaults: variants on', ev.entryVariantsOn());
    process.env.ENTRY_VARIANTS = 'off';
    check('G2 ENTRY_VARIANTS=off is the master', !ev.entryVariantsOn());
    delete process.env.ENTRY_VARIANTS;
    process.env.WIN_SIDE_BRAIN = 'off';
    check('G3 WIN_SIDE_BRAIN=off covers variants too', !ev.entryVariantsOn());
    delete process.env.WIN_SIDE_BRAIN;
    check('G4 both back on', ev.entryVariantsOn());
  }

  // ── H. source pins ───────────────────────────────────────────────
  console.log('H. source pins');
  {
    const ensure = read('server/services/ensure-kalshi-perp-shadow-tables.ts');
    check('H1 variant_id column ensured on the trades row', ensure.includes('variant_id text'));
    const mod = read('server/services/entry-variants.ts');
    check('H2 proposals + pending tables ensured in the module', mod.includes('entry_variant_proposals') && mod.includes('entry_variant_pending'));
    const lane = read('server/services/kalshi-stock-shadow.ts');
    check('H3 the lane processes pending entries once per cycle', lane.includes('processEntryVariantPending(userId)'));
    check('H4 the lane opens Class T books off approved parent signals', lane.includes('createEntryVariantPending(userId') && lane.includes("variantClass(v.knobs) !== 'T'"));
    check('H5 variant trades are stamped variant_id + excluded from parent stats', lane.includes('variant_id, exclude_from_stats') && lane.includes('isParent ? false : true') && lane.includes('isParent ? null : String(p.variant_id)'));
    check('H6 variant books run R0 management (no recipe default, no trail brain)', lane.includes('t.variant_id ? undefined') && lane.includes('t.variant_id ? null : await trailBrainConsult'));
    check('H7 parent caps/cooldowns ignore variant rows', lane.includes("status='open' AND variant_id IS NULL") && lane.includes("status='closed' AND variant_id IS NULL"));
    check('H8 the report carries the variants section', lane.includes('getEntryVariantPanelReport') && lane.includes('entryVariants'));
    check('H9 open positions carry the variant stamp for the panel', lane.includes('variant_id, ticker, underlying, direction, entry_price, stop_loss'));
    const routes = read('server/routes.ts');
    check('H10 Chris\u2019s tap route exists and validates the variant', routes.includes('/api/kalshi-entry-variants/variant-default') && routes.includes('knownVariants'));
    const loop = read('server/services/improvement-loop.ts');
    check('H11 the improvement loop snapshot carries the variants section', loop.includes('buildEntryVariantLoopSection') && loop.includes('entryVariants'));
    const panel = read('client/src/components/kalshi-shadow-panel.tsx');
    check('H12 the panel renders the variants section + the tap', panel.includes('EntryVariantsSection') && panel.includes('/api/kalshi-entry-variants/variant-default'));
    check('H13 sw bumped to vedd-v329', read('client/public/sw.js').includes("const CACHE_VERSION = 'vedd-v329';"));
    check('H14 zero new AI calls at trade time: the core module imports no AI service and no lane', !/from '\.\/(kalshi-perp-ai-judge|kalshi-perp-watch-plans|ai-|engine-ai|kalshi-stock-shadow|entry-variant-proposals)/.test(mod) && !mod.includes('openai') && !mod.includes('anthropic'));
    let proposer = '';
    try { proposer = read('server/services/entry-variant-proposals.ts'); } catch { /* not landed yet */ }
    check('H15 the proposer is the single AI touchpoint (study-time only)', proposer.includes('maybeProposeEntryVariants'));
  }

  // ── I. diff scope ────────────────────────────────────────────────
  console.log('I. diff scope vs main 7569d0a0');
  {
    let changed: string[] = [];
    try {
      changed = execSync('git diff --name-only 7569d0a0 -- server client/src scripts shared', { encoding: 'utf8' }).split('\n').filter(Boolean);
    } catch { check('I0 git diff available', false, 'could not run git diff'); }
    const untouchable = [
      'server/services/ai-engine-budget.ts', 'server/services/ai-budget-degrade.ts',
      'server/services/kalshi-perp-ai-judge.ts', 'server/services/kalshi-perp-watch-plans.ts',
      'server/services/kalshi-perp-small-account.ts', 'server/services/crypto-shadow.ts',
      'server/services/sol-engine.ts', 'server/services/kalshi-perp-brain.ts',
      'server/services/win-side-brain.ts', 'server/services/win-side-lanes.ts',
      'server/services/kalshi-perp-live.ts',
    ];
    check('I1 AI pool, judge, plans, ladder, sibling lanes, win-side, live lane untouched', untouchable.every((f) => !changed.includes(f)), changed.join(','));
    const allowed = [
      'server/services/entry-variants.ts', 'server/services/entry-variant-proposals.ts',
      'server/services/kalshi-stock-shadow.ts', 'server/services/improvement-loop.ts',
      'server/services/ensure-kalshi-perp-shadow-tables.ts',
      'server/routes.ts', 'server/build-info.ts', 'client/src/components/kalshi-shadow-panel.tsx',
      'client/public/sw.js',
      'scripts/check-entry-variants.ts',
      'scripts/check-academy-visuals.ts', 'scripts/check-ambassador-visuals.ts',
      'scripts/check-lesson-practice.ts', 'scripts/check-listen-option.ts',
    ];
    check('I2 changes are exactly the entry-variants scope (+ sw pins)', changed.every((f) => allowed.includes(f)), changed.join(','));
  }

  console.log(`\ncheck-entry-variants: ${pass} passed, ${fail} failed`);
  if (fail) process.exit(1);
}

main().catch((e) => { console.error(e); process.exit(1); });
