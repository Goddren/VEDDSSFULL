// check-devotional-hero-backfill.ts — Dec 17, 2026 hero backfill guards.
// Dec 17 devotional hero stayed null after #218 because backfill only
// fired on /today + admin generate, and /today had flipped to Dec 18.
import { readFileSync } from 'fs';
let pass = 0, fail = 0;
const check = (n: string, c: boolean) => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'} ${n}`); };
const routes = readFileSync('server/routes.ts', 'utf8');
const pub = routes.slice(routes.indexOf('/api/devotionals/public/:date'), routes.indexOf('/api/devotionals/:date/narration'));
check('public by-date route exists', pub.length > 0);
check('public past row heals hero on view', pub.includes('if (!d.hero_image && !d.heroImage) ensureDevotionalAssets(rowDate, d)'));
check('public route normalizes row date', pub.includes('const rowDate = d.date instanceof Date'));
check('public route still 404s unknown date', pub.includes("return res.status(404).json({ error: 'No devotional for that date' })"));
check('public route still validates date shape', pub.includes("date must be YYYY-MM-DD or today"));
const list = routes.slice(routes.indexOf('app.get("/api/devotionals",'), routes.indexOf('/api/devotionals/public/:date'));
check('history list heals one hero-less row', list.includes('rows.find((r: any) => !r.hero_image && !r.heroImage)'));
check('history list bounded to one heal', list.includes('ensureDevotionalAssets(d, heroLess)') && !list.includes('rows.forEach'));
check('today backfill unchanged', routes.includes('ensureDevotionalAssets(today, existing[0])'));
check('admin generate backfill unchanged', routes.includes('ensureDevotionalAssets(targetDate, inserted[0] || generated)'));
check('attempt cooldown bounds public-trigger cost', routes.includes('devotionalAssetAttempts') && routes.includes('60 * 60 * 1000'));
check('in-flight dedupe kept', routes.includes('devotionalAssetJobs.has(date)'));
check('hero update only fills null (never overwrites)', routes.includes('WHERE date = ${date} AND hero_image IS NULL'));
check('hero never nulled on conflict', routes.includes('COALESCE(EXCLUDED.hero_image, devotionals.hero_image)'));
const sw = readFileSync('client/public/sw.js', 'utf8');
check('SW v396', sw.includes('vedd-v396'));
console.log(`\ncheck-devotional-hero-backfill: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
