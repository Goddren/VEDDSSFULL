/**
 * check-sales-brain.ts — Sales Brain + DM automation + voice learning
 * + lead-touch post (Dec 13, 2026).
 * A. Compliance: warm triggers only; cold/comment-others blocked;
 *    opt-out stops; cap; off-script owner-send.
 * B. Interest routing + sections complete (discovery/script/voice/
 *    follow-ups/scale/lesson), no profit promises.
 * C. Learning: section scoring, not-working detection, suggestions
 *    pending approval only, opener A/B, coach notes.
 * D. Lead score + day 1/3/7 cadence stops on opt-out/signup.
 * E. Lead-touch post pack: keyword CTA, caption, DM script.
 * F. Wiring pins: routes, page, voice match, SW v359.
 * Run: npx tsx scripts/check-sales-brain.ts
 */
import { readFileSync } from 'fs';
import {
  INTEREST_SECTIONS, LEAD_TOUCH_POST, SALES_DAILY_CAP, coachNotes,
  decideAutoSend, detectInterest, dueFollowUps, isOptOut, isWarmTrigger,
  leadScore, scoreOpeners, scoreSections, suggestTweaks, type TouchRecord,
} from '../shared/sales-brain';

let pass = 0, fail = 0;
function check(name: string, ok: boolean, detail = '') {
  if (ok) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; console.log(`  ✗ ${name} ${detail}`); }
}
const read = (p: string) => readFileSync(p, 'utf8');

console.log('A. Compliance gate');
check('A1 own-post keyword is warm', isWarmTrigger('own_post_keyword'));
check('A2 cold list is not warm', !isWarmTrigger('cold_list'));
check('A3 commenting on others is not warm', !isWarmTrigger('comment_on_others'));
check('A4 cold DM blocked', decideAutoSend({ trigger: 'cold_list', scriptApproved: true, channelSupportsAuto: true }).mode === 'blocked');
check('A5 opt-out blocked even when warm', decideAutoSend({ trigger: 'inbound_dm', optedOut: true, scriptApproved: true, channelSupportsAuto: true }).mode === 'blocked');
check('A6 cap forces owner-send', decideAutoSend({ trigger: 'own_post_keyword', scriptApproved: true, sentToday: SALES_DAILY_CAP, channelSupportsAuto: true }).mode === 'owner_send');
check('A7 off-script owner-send', decideAutoSend({ trigger: 'story_reply', scriptApproved: false, channelSupportsAuto: true }).mode === 'owner_send');
check('A8 warm+approved+auto channel queues', decideAutoSend({ trigger: 'own_post_keyword', scriptApproved: true, sentToday: 3, channelSupportsAuto: true }).mode === 'auto_queue');
check('A9 no auto channel = owner tap-send draft', decideAutoSend({ trigger: 'own_post_keyword', scriptApproved: true, sentToday: 3, channelSupportsAuto: false }).mode === 'owner_send');
check('A10 opt-out words detected', isOptOut('stop, not interested') && isOptOut("don't message me") && !isOptOut('tell me more'));
check('A11 cap is 20/day', SALES_DAILY_CAP === 20);

console.log('B. Interest sections');
check('B1 seven sections', INTEREST_SECTIONS.length === 7);
for (const s of INTEREST_SECTIONS) {
  check(`B-${s.id} complete`, !!s.discovery && !!s.dmScript && !!s.voiceScript
    && s.followUps.map((f) => f.day).join(',') === '1,3,7' && !!s.scalePath && !!s.lesson);
}
const allCopy = INTEREST_SECTIONS.map((s) => [s.dmScript, s.voiceScript, ...s.followUps.map((f) => f.text)].join(' ')).join(' ')
  + LEAD_TOUCH_POST.caption + LEAD_TOUCH_POST.dmScript;
check('B2 no profit promises', !/(guaranteed|guarantee you|will make you \$|risk.free|easy money|get rich)/i.test(allCopy));
check('B3 risk honesty present', /lose money|controls, not guarantees|paper first/i.test(allCopy));
check('B4 routes ambassador', detectInterest('I want commission bringing people in') === 'ambassador');
check('B5 routes academy', detectInterest('I need a certification course') === 'academy');
check('B6 routes chart', detectInterest('help me read this candlestick chart') === 'chart-analysis');
check('B7 routes brain', detectInterest('tell me about the brain that learns') === 'brain');
check('B8 default ai-trading', detectInterest('VEDD') === 'ai-trading');

console.log('C. Learning');
const touches: TouchRecord[] = [
  ...Array.from({ length: 20 }, (_, i) => ({ sectionId: 'brain', outcome: i < 8 ? 'replied' as const : i < 11 ? 'signup' as const : 'no_reply' as const })),
  ...Array.from({ length: 20 }, () => ({ sectionId: 'academy', outcome: 'no_reply' as const })),
  ...Array.from({ length: 6 }, () => ({ sectionId: 'ai-trading', outcome: 'objection' as const, objectionId: 'price' })),
  ...Array.from({ length: 10 }, (_, i) => ({ sectionId: 'chart-analysis', outcome: i < 5 ? 'signup' as const : 'no_reply' as const, openerVariant: 'B' })),
  ...Array.from({ length: 10 }, () => ({ sectionId: 'chart-analysis', outcome: 'no_reply' as const, openerVariant: 'A' })),
];
const scores = scoreSections(touches);
check('C1 brain winning', scores.find((s) => s.sectionId === 'brain')?.verdict === 'winning');
check('C2 academy not working', scores.find((s) => s.sectionId === 'academy')?.verdict === 'not_working');
check('C3 thin data honest', scores.find((s) => s.sectionId === 'vault-tokens')?.verdict === 'not_enough_data');
const suggestions = suggestTweaks(touches);
check('C4 suggestions generated', suggestions.length >= 2);
check('C5 suggestions never auto-apply', suggestions.every((s) => s.status === 'pending_approval'));
check('C6 objection pattern flagged', suggestions.some((s) => s.kind === 'objection'));
const openers = scoreOpeners(touches);
check('C7 opener B beats A', openers[0]?.variant === 'B');
check('C8 coach notes name winner + dead section', coachNotes(touches).join(' ').includes('Brain') && coachNotes(touches).join(' ').includes('Academy'));
check('C9 empty log honest', coachNotes([])[0].includes('No touches logged'));

console.log('D. Lead score + cadence');
check('D1 keyword lead scores high', leadScore({ trigger: 'own_post_keyword', interestText: 'I want the brain', replied: true }) >= 80);
check('D2 cold scores zero-ish', leadScore({ trigger: 'cold_list' }) === 0);
check('D3 day1+3 due at day 4', dueFollowUps({ firstTouchAt: '2026-12-09T00:00:00Z', now: '2026-12-13T00:00:00Z', status: 'touched', sentDays: [] }).join(',') === '1,3');
check('D4 cadence stops on opt-out', dueFollowUps({ firstTouchAt: '2026-12-01T00:00:00Z', now: '2026-12-13T00:00:00Z', status: 'opted_out', sentDays: [] }).length === 0);
check('D5 cadence stops on signup', dueFollowUps({ firstTouchAt: '2026-12-01T00:00:00Z', now: '2026-12-13T00:00:00Z', status: 'signup', sentDays: [] }).length === 0);

console.log('E. Lead-touch post');
check('E1 keyword CTA in caption + slide', LEAD_TOUCH_POST.caption.includes('Comment VEDD') && LEAD_TOUCH_POST.slides.at(-1)!.heading.includes('VEDD'));
check('E2 five slides, disclaimer path', LEAD_TOUCH_POST.slides.length === 5 && LEAD_TOUCH_POST.caption.includes('not financial advice'));
check('E3 DM script does discovery', LEAD_TOUCH_POST.dmScript.includes('Quick question'));

console.log('F. Wiring');
const routes = read('server/routes/sales-brain.ts');
const page = read('client/src/pages/sales-brain.tsx');
check('F1 route mounted', read('server/routes.ts').includes("app.use('/api/sales-brain', salesBrainRouter)"));
check('F2 page routed + linked', read('client/src/App.tsx').includes('path="/sales-brain"') && read('client/src/pages/agent-center.tsx').includes('/sales-brain'));
check('F3 cold leads refused server-side', routes.includes('Only warm triggers enter the DM queue'));
check('F4 no external send in service', !/(fetch\(|axios|graph\.facebook|api\.instagram)/.test(routes));
check('F5 voice matched via presenter-voice', routes.includes('voiceForPresenterGender'));
check('F6 telephony gap honest', routes.includes('telephony') && routes.includes('not_connected'));
check('F7 suggestions admin-gated', routes.includes('Script changes need admin approval'));
check('F8 kill switch', routes.includes("SALES_BRAIN !== 'off'"));
check('F9 page states compliance', page.includes('No automated cold DMs'));
check('F10 SW v359', read('client/public/sw.js').includes('vedd-v359'));

console.log(`\n${pass}/${pass + fail} checks passed`);
if (fail) process.exit(1);
