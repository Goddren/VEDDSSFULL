// ─────────────────────────────────────────────────────────────────────────────
// ABBA ASK-TO-SHADOW + SHARED CONTENT IMPORT (2026-12-28, Chris's tap).
//
// User asks ABBA a question/idea ("trade Asian session?") or shares content
// (reel/link/text/screenshot description) → ABBA extracts strategy rules
// (pair/session/entry/exit/risk), flags marketing/no-record claims, maps
// concepts already in the brain vs gaps, plain street summary → user
// confirms rules → Start shadow study creates a SHADOW-ONLY lane. The study
// board grades real candidate-stamps tape matching the confirmed scope
// (entered vs blocked, deduped at stamp birth) toward the proof bar.
//
// ABBA never flips live/auto/gates/88/sizing/AI pool. Promote stays locked:
// screen pass + 50 fresh forward + owner tap, outside this module. No profit
// promises — a shared claim is a claim until the tape grades it.
// Kill switch: ABBA_SHADOW_STUDIES=off. AI parsing is capped per user/day
// and always falls back to the deterministic parser.
// ─────────────────────────────────────────────────────────────────────────────
import { pool } from '../db';

export const abbaShadowOn = (): boolean => process.env.ABBA_SHADOW_STUDIES !== 'off';
export const STUDY_MIN_ARM = 50;
export const STUDY_AI_PARSE_CAP_PER_DAY = 20;
export const STUDY_MAX_ACTIVE = 10;

export interface StudyRules {
  pairs: string[];
  sessions: string[]; // asian | london | new_york | overlap
  direction: 'long' | 'short' | 'both';
  entry: string[];
  exit: string[];
  risk: string[];
  concepts: string[];
  timeframe: string | null;
}

export interface StudyDraft {
  title: string;
  sourceType: 'ask' | 'shared';
  sourceUrl: string | null;
  rules: StudyRules;
  flags: string[];
  brainMap: { alreadyInBrain: string[]; gaps: string[] };
  summary: string;
  parsedBy: 'deterministic' | 'ai+deterministic';
}

// Concepts the brain already stamps/runs (shadow packs + core brains).
const IN_BRAIN: Record<string, string> = {
  fvg: 'Fair value gap — SMC pack stamps it',
  order_block: 'Order block — SMC pack stamps it',
  choch: 'CHoCH/BOS label — SMC pack stamps it',
  bos: 'Break of structure — SMC pack stamps it',
  liquidity_sweep: 'Liquidity sweep — SMC/London Macro stamp it',
  vwap: 'VWAP bands — VWAP pack stamps it',
  volume_profile: 'Volume profile POC/VAH/VAL — Volume+Delta stamps it',
  delta: 'Delta/absorption — Volume+Delta stamps it',
  lvn: 'LVN/HVN nodes — LVN pack stamps it',
  tpo: 'TPO stacked zone — TPO pack stamps it',
  mtf: 'Multi-timeframe direction — MTF gate + Direction/Entry stamp it',
  support_resistance: 'Support/resistance zones — zone logic in brains',
  breakout: 'Breakout — breakout brains stamp it',
  pullback: 'Pullback timing — Direction/Entry stamps it',
  rsi: 'RSI — indicator brains read it',
  ema: 'EMA trend — indicator brains read it',
  doji: 'Doji/indecision candle — candle logic reads it',
  engulfing: 'Engulfing candle — candle logic reads it',
  amd: 'AMD accumulation/manipulation/distribution — AMD logic stamps it',
  opening_range: 'Opening range — London Macro stamps Asia range',
  session: 'Session windows — session gates stamp it',
};
const GAPS: Record<string, string> = {
  gamma: 'Dealer gamma — NO feed, reads unknown, never invented',
  options_flow: 'Options flow — no feed wired',
  news_sentiment: 'News sentiment — not a gate, warn only at best',
  order_book: 'Live order book depth — no feed wired',
};

const CONCEPT_PATTERNS: Array<[string, RegExp]> = [
  ['fvg', /\bfvg\b|fair value gap/i],
  ['order_block', /order block/i],
  ['choch', /choch|change of character/i],
  ['bos', /\bbos\b|break of structure/i],
  ['liquidity_sweep', /liquidity sweep|sweep(s|ed|ing)? (the )?(high|low|liquidity)|stop hunt/i],
  ['vwap', /\bvwap\b/i],
  ['volume_profile', /volume profile|\bpoc\b|value area/i],
  ['delta', /\bdelta\b|absorption|cvd/i],
  ['lvn', /\blvn\b|\bhvn\b|low volume node/i],
  ['tpo', /\btpo\b|single prints|stacked zone/i],
  ['gamma', /\bgamma\b/i],
  ['options_flow', /options flow|unusual options/i],
  ['news_sentiment', /news sentiment|headline/i],
  ['order_book', /order book|depth of market|\bdom\b/i],
  ['mtf', /multi.?timeframe|\bmtf\b|higher timeframe|big timeframe/i],
  ['support_resistance', /support (and|&|\/) resistance|support\/resistance|floor and ceiling|zones?\b/i],
  ['breakout', /breakout|break(s|ing)? (above|below|out)/i],
  ['pullback', /pullback|retest/i],
  ['rsi', /\brsi\b/i],
  ['ema', /\bema\b|moving average/i],
  ['doji', /doji/i],
  ['engulfing', /engulfing/i],
  ['amd', /\bamd\b|accumulation.{0,20}manipulation/i],
  ['opening_range', /opening range|asia(n)? (high|low|range)/i],
  ['session', /asian session|london session|new york session|\bny session\b/i],
];

const PAIRS = ['EURUSD', 'GBPUSD', 'USDJPY', 'AUDUSD', 'USDCAD', 'USDCHF', 'NZDUSD',
  'GBPJPY', 'EURJPY', 'AUDJPY', 'EURGBP', 'XAUUSD', 'XAGUSD', 'BTCUSD', 'ETHUSD',
  'US30', 'NAS100', 'SPX500', 'GER40'];
const PAIR_ALIASES: Array<[RegExp, string]> = [
  [/\bgold\b|\bxau\b/i, 'XAUUSD'], [/\bsilver\b|\bxag\b/i, 'XAGUSD'],
  [/\bbitcoin\b|\bbtc\b/i, 'BTCUSD'], [/\bethereum\b|\beth\b/i, 'ETHUSD'],
  [/\bjpy pairs?\b|yen pairs?/i, 'USDJPY'], [/\baud pairs?\b/i, 'AUDUSD'],
];

const MARKETING: Array<[RegExp, string]> = [
  [/high win.?rate|\d{2,3}\s?%\s*(win|accuracy|success)/i, 'Win-rate claim with no graded record attached — marketing until tape proves it'],
  [/guarantee|never lose|risk.?free|easy money|get rich/i, 'Guarantee language — no strategy can promise that'],
  [/\$\d[\d,]*\s*(per|\/)\s*(day|week|month)|made \$\d/i, 'Income claim — screenshot money is not a record'],
  [/signal(s| group| channel)?\b|course|mentorship|join (my|the)/i, 'Selling something (signals/course) — rules may be the ad, not the edge'],
  [/secret|hidden (trick|strategy)|banks don'?t want/i, 'Secret-strategy framing — treat as marketing'],
];

export function extractSourceUrl(text: string): string | null {
  const m = String(text || '').match(/https?:\/\/[^\s)]+/i);
  return m ? m[0].slice(0, 300) : null;
}

/** Deterministic parser — common asks (session/pair/concepts) always work,
 *  AI unavailable or not. Never invents a rule the text did not state. */
export function parseStudyDeterministic(rawText: string, sourceType: 'ask' | 'shared'): StudyDraft {
  const text = String(rawText || '').slice(0, 4000);
  const upper = text.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const pairs = PAIRS.filter((p) => upper.includes(p));
  for (const [re, p] of PAIR_ALIASES) if (re.test(text) && !pairs.includes(p)) pairs.push(p);

  const sessions: string[] = [];
  if (/asian|asia session|tokyo/i.test(text)) sessions.push('asian');
  if (/london/i.test(text)) sessions.push('london');
  if (/new york|\bny session\b|newyork/i.test(text)) sessions.push('new_york');
  if (/overlap/i.test(text)) sessions.push('overlap');

  const direction: StudyRules['direction'] =
    /\b(only )?(buy|long)s?\b/i.test(text) && !/\b(sell|short)s?\b/i.test(text) ? 'long'
    : /\b(only )?(sell|short)s?\b/i.test(text) && !/\b(buy|long)s?\b/i.test(text) ? 'short'
    : 'both';

  const concepts = CONCEPT_PATTERNS.filter(([, re]) => re.test(text)).map(([c]) => c);
  const entry: string[] = [];
  const exit: string[] = [];
  const risk: string[] = [];
  const grab = (re: RegExp, into: string[], label: string) => {
    const m = text.match(re);
    if (m) into.push(`${label}: ${m[0].trim().slice(0, 90)}`);
  };
  grab(/enter (when|after|on)[^.!?\n]{3,80}/i, entry, 'Entry');
  grab(/wait for[^.!?\n]{3,80}/i, entry, 'Entry');
  grab(/target[^.!?\n]{0,60}/i, exit, 'Target');
  grab(/take profit[^.!?\n]{0,60}/i, exit, 'Take profit');
  grab(/stop ?loss[^.!?\n]{0,60}/i, risk, 'Stop');
  grab(/\d+(\.\d+)?\s*:\s*1\s*(r:?r|risk)/i, risk, 'R:R');
  grab(/risk\s*\d+(\.\d+)?\s*%/i, risk, 'Risk');
  if (!entry.length && concepts.length) entry.push(`Entry trigger to confirm: ${concepts.slice(0, 3).join(' + ')}`);
  if (!risk.length) risk.push('Risk not stated — study grades in R, stop defined per candidate tape');
  if (!exit.length) exit.push('Exit not stated — graded on candidate outcome R');

  const tf = text.match(/\b(m1|m5|m15|m30|h1|h4|d1|1m|5m|15m|1h|4h|daily)\b/i);
  const flags = MARKETING.filter(([re]) => re.test(text)).map(([, f]) => f);
  if (sourceType === 'shared' && !/\b(record|graded|verified|myfxbook|statement|journal)\b/i.test(text)) {
    flags.push('Shared content with no graded record — shadow study is the record-builder');
  }
  const alreadyInBrain = concepts.filter((c) => IN_BRAIN[c]).map((c) => IN_BRAIN[c]);
  const gaps = concepts.filter((c) => GAPS[c]).map((c) => GAPS[c]);

  const scope = [
    pairs.length ? pairs.join(', ') : 'pairs to confirm',
    sessions.length ? `${sessions.join('/')} session` : 'session to confirm',
    direction !== 'both' ? `${direction} only` : 'both directions',
  ].join(' · ');
  const title = (sessions.includes('asian') && pairs.length <= 3
    ? `Asian session study${pairs.length ? ` — ${pairs.join('/')}` : ''}`
    : concepts.length ? `${concepts.slice(0, 2).join(' + ')} study`
    : sourceType === 'shared' ? 'Shared strategy study' : 'ABBA shadow study').slice(0, 90);

  return {
    title, sourceType, sourceUrl: extractSourceUrl(text),
    rules: { pairs: pairs.slice(0, 8), sessions, direction, entry, exit, risk, concepts, timeframe: tf ? tf[1].toUpperCase() : null },
    flags, brainMap: { alreadyInBrain, gaps },
    summary: `Shadow study: ${scope}. ${entry[0]}. Tape grades it — no live money, no promise.`,
    parsedBy: 'deterministic',
  };
}

let _ensured: Promise<void> | null = null;
export function ensureStudyTables(): Promise<void> {
  if (!_ensured) {
    _ensured = pool.query(`
      CREATE TABLE IF NOT EXISTS abba_shadow_studies (
        id serial PRIMARY KEY,
        user_id integer NOT NULL,
        title text NOT NULL,
        source_type text NOT NULL DEFAULT 'ask',
        source_text text,
        source_url text,
        rules jsonb NOT NULL DEFAULT '{}'::jsonb,
        flags jsonb NOT NULL DEFAULT '[]'::jsonb,
        brain_map jsonb NOT NULL DEFAULT '{}'::jsonb,
        summary text,
        status text NOT NULL DEFAULT 'shadow',
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS abba_shadow_studies_user ON abba_shadow_studies (user_id, status, created_at DESC);
      CREATE TABLE IF NOT EXISTS abba_shadow_parse_log (
        id serial PRIMARY KEY,
        user_id integer NOT NULL,
        parsed_by text NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS abba_shadow_parse_user_day ON abba_shadow_parse_log (user_id, created_at DESC);
    `).then(() => undefined).catch((e) => { _ensured = null; throw e; });
  }
  return _ensured;
}

/** AI enhancement, capped + fail-open to deterministic. AI may only fill
 *  entry/exit wording; pairs/sessions/concepts stay deterministic-grounded. */
export async function parseStudy(userId: number, text: string, sourceType: 'ask' | 'shared'): Promise<StudyDraft> {
  const base = parseStudyDeterministic(text, sourceType);
  if (!abbaShadowOn() || process.env.ABBA_SHADOW_AI === 'off') return base;
  try {
    await ensureStudyTables();
    const { rows } = await pool.query(
      `SELECT count(*)::int n FROM abba_shadow_parse_log
        WHERE user_id=$1 AND parsed_by='ai' AND created_at > date_trunc('day', now())`, [userId]);
    if ((rows[0]?.n || 0) >= STUDY_AI_PARSE_CAP_PER_DAY) return base;
    const { getPlatformOpenAIClient } = await import('../openai');
    const client = getPlatformOpenAIClient();
    const resp: any = await Promise.race([
      client.chat.completions.create({
        model: process.env.ABBA_SHADOW_MODEL || 'gpt-4o-mini',
        max_tokens: 400, temperature: 0,
        messages: [
          { role: 'system', content: 'Extract trading strategy rules as JSON only: {"entry":[],"exit":[],"risk":[],"title":""}. Only rules stated in the text. Never invent pairs, sessions, win rates or promises. Empty arrays if unstated.' },
          { role: 'user', content: String(text).slice(0, 3000) },
        ],
      } as any),
      new Promise((_, rej) => setTimeout(() => rej(new Error('ai parse timeout')), 20000)),
    ]);
    const raw = resp?.choices?.[0]?.message?.content || '';
    const json = JSON.parse(raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1));
    const clean = (v: any) => (Array.isArray(v) ? v.map((x: any) => String(x).slice(0, 120)).filter(Boolean).slice(0, 5) : []);
    if (clean(json.entry).length) base.rules.entry = clean(json.entry);
    if (clean(json.exit).length) base.rules.exit = clean(json.exit);
    if (clean(json.risk).length) base.rules.risk = clean(json.risk);
    if (json.title) base.title = String(json.title).slice(0, 90);
    base.parsedBy = 'ai+deterministic';
    await pool.query(`INSERT INTO abba_shadow_parse_log (user_id, parsed_by) VALUES ($1,'ai')`, [userId]).catch(() => {});
  } catch { /* deterministic fallback stands */ }
  return base;
}

export function sanitizeStudyRules(r: any): StudyRules | null {
  if (!r || typeof r !== 'object') return null;
  const arr = (v: any, max: number) => (Array.isArray(v) ? v.map((x: any) => String(x).slice(0, 120)).filter(Boolean).slice(0, max) : []);
  const rules: StudyRules = {
    pairs: arr(r.pairs, 8).map((p) => p.toUpperCase().replace(/[^A-Z0-9]/g, '')).filter((p) => PAIRS.includes(p)),
    sessions: arr(r.sessions, 4).filter((s) => ['asian', 'london', 'new_york', 'overlap'].includes(s)),
    direction: r.direction === 'long' || r.direction === 'short' ? r.direction : 'both',
    entry: arr(r.entry, 5), exit: arr(r.exit, 5), risk: arr(r.risk, 5),
    concepts: arr(r.concepts, 12),
    timeframe: r.timeframe ? String(r.timeframe).slice(0, 8) : null,
  };
  if (!rules.pairs.length && !rules.sessions.length && !rules.concepts.length) return null;
  return rules;
}

export async function startStudy(userId: number, draft: StudyDraft, sourceText: string) {
  await ensureStudyTables();
  const { rows: active } = await pool.query(
    `SELECT count(*)::int n FROM abba_shadow_studies WHERE user_id=$1 AND status='shadow'`, [userId]);
  if ((active[0]?.n || 0) >= STUDY_MAX_ACTIVE) {
    throw new Error(`Study board full (${STUDY_MAX_ACTIVE} active). Pause or retire one first.`);
  }
  const { rows } = await pool.query(
    `INSERT INTO abba_shadow_studies (user_id, title, source_type, source_text, source_url, rules, flags, brain_map, summary)
     VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7::jsonb,$8::jsonb,$9)
     RETURNING id, title, source_type, source_url, rules, flags, brain_map, summary, status, created_at`,
    [userId, draft.title.slice(0, 90), draft.sourceType, String(sourceText || '').slice(0, 4000),
     draft.sourceUrl, JSON.stringify(draft.rules), JSON.stringify(draft.flags),
     JSON.stringify(draft.brainMap), draft.summary.slice(0, 400)]);
  return rows[0];
}

export async function setStudyStatus(userId: number, id: number, status: 'shadow' | 'paused' | 'retired') {
  await ensureStudyTables();
  const { rowCount } = await pool.query(
    `UPDATE abba_shadow_studies SET status=$3, updated_at=now() WHERE id=$1 AND user_id=$2`,
    [id, userId, status]);
  return (rowCount || 0) > 0;
}

/** Study board: real candidate-stamps tape matching confirmed scope since
 *  study start. Entered vs blocked both graded; honest zero until tape. */
export async function listStudiesWithBoard(userId: number) {
  await ensureStudyTables();
  const { rows: studies } = await pool.query(
    `SELECT id, title, source_type, source_url, rules, flags, brain_map, summary, status, created_at
       FROM abba_shadow_studies WHERE user_id=$1 AND status <> 'retired'
      ORDER BY created_at DESC LIMIT 20`, [userId]);
  const out = [];
  for (const st of studies) {
    const rules: StudyRules = st.rules || { pairs: [], sessions: [], direction: 'both' } as any;
    const sessionMap: Record<string, string[]> = {
      asian: ['asia', 'asian', 'pre_london'], london: ['london'],
      new_york: ['new_york'], overlap: ['london', 'new_york'],
    };
    const stampSessions = Array.from(new Set((rules.sessions || []).flatMap((s) => sessionMap[s] || [])));
    let board: any = { candidates: 0, entered: 0, blocked: 0, graded: 0, wins: 0, winRate: null, avgR: null,
      enteredAvgR: null, blockedAvgR: null, known: 0, floor: STUDY_MIN_ARM, progressPct: 0,
      proofDistance: STUDY_MIN_ARM, etaDays: null, verdict: 'No tape yet — honest zero. Candidates matching ur rules stamp at birth; board moves as sessions run.' };
    try {
      const { gradeCandidateStamps } = await import('./candidate-stamps');
      await gradeCandidateStamps(userId, 90).catch(() => 0);
      const { rows } = await pool.query(
        `SELECT count(*)::int candidates,
                count(*) FILTER (WHERE disposition='entered')::int entered,
                count(*) FILTER (WHERE disposition='blocked')::int blocked,
                count(*) FILTER (WHERE outcome_r IS NOT NULL)::int graded,
                count(*) FILTER (WHERE outcome_r > 0)::int wins,
                avg(outcome_r)::float AS "avgR",
                avg(outcome_r) FILTER (WHERE disposition='entered')::float AS "enteredAvgR",
                avg(outcome_r) FILTER (WHERE disposition='blocked')::float AS "blockedAvgR"
           FROM candidate_stamps
          WHERE user_id=$1 AND stamped_at >= $2
            AND ($3::text[] IS NULL OR symbol = ANY($3))
            AND ($4::text[] IS NULL OR session = ANY($4))
            AND ($5::text IS NULL OR direction = $5)`,
        [userId, st.created_at,
         rules.pairs?.length ? rules.pairs : null,
         stampSessions.length ? stampSessions : null,
         rules.direction !== 'both' ? rules.direction : null]);
      const r = rows[0] || {};
      const graded = Number(r.graded || 0);
      const ageDays = Math.max(1 / 24, (Date.now() - new Date(st.created_at).getTime()) / 86400000);
      const rate = graded / ageDays;
      board = {
        candidates: Number(r.candidates || 0), entered: Number(r.entered || 0),
        blocked: Number(r.blocked || 0), graded, wins: Number(r.wins || 0),
        winRate: graded ? Math.round((Number(r.wins) / graded) * 1000) / 10 : null,
        avgR: r.avgR == null ? null : Math.round(Number(r.avgR) * 1000) / 1000,
        enteredAvgR: r.enteredAvgR == null ? null : Math.round(Number(r.enteredAvgR) * 1000) / 1000,
        blockedAvgR: r.blockedAvgR == null ? null : Math.round(Number(r.blockedAvgR) * 1000) / 1000,
        known: graded, floor: STUDY_MIN_ARM,
        progressPct: Math.min(100, Math.round((graded / STUDY_MIN_ARM) * 100)),
        proofDistance: Math.max(0, STUDY_MIN_ARM - graded),
        etaDays: graded >= STUDY_MIN_ARM ? 0 : rate > 0 ? Math.ceil((STUDY_MIN_ARM - graded) / rate) : null,
        verdict: graded === 0 ? board.verdict
          : graded < STUDY_MIN_ARM
            ? `${graded}/${STUDY_MIN_ARM} graded — measuring, not proof. Avg ${board.avgR ?? '—'}R so far means nothing until floor fills.`
            : `Floor filled: ${graded} graded, avg ${board.avgR}R, wins ${board.winRate}%. Screen bar avg ≥ +0.2R + wins ≥ 40%, then 50 fresh forward + owner tap before anything live.`,
      };
      if (graded > 0 && graded < STUDY_MIN_ARM) {
        board.verdict = `${graded}/${STUDY_MIN_ARM} graded — measuring, not proof yet.`;
      }
    } catch { /* honest zero board */ }
    out.push({ ...st, board, promoteLocked: true,
      promoteNote: 'Locked: screen pass (50 graded, avg ≥ +0.2R, wins ≥ 40%) + 50 fresh forward + owner tap. ABBA never flips live.' });
  }
  return out;
}

export function abbaShadowHealth() {
  return {
    enabled: abbaShadowOn(),
    floor: STUDY_MIN_ARM,
    aiParseCapPerDay: STUDY_AI_PARSE_CAP_PER_DAY,
    maxActive: STUDY_MAX_ACTIVE,
    note: 'ABBA ask-to-shadow + shared content import: extract rules, flag marketing/no-record, brain-map gaps, user confirms, shadow-only study graded on candidate-stamps tape. Never flips live/auto/gates/88/sizing/AI pool. ABBA_SHADOW_STUDIES=off kills',
  };
}
