/**
 * check-devotional-share.ts — Devotional full social-network share
 * (Dec 13, 2026). Public /devotional/:date landing + OG card +
 * ShareButton with public link, matching carousel/lesson share.
 */
import { readFileSync } from 'fs';
import {
  devotionalAudioPath,
  devotionalSharePath,
  devotionalShareText,
  devotionalShareUrl,
  SHARE_RISK_LINE,
} from '../shared/share-links';

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean) => {
  if (cond) { pass++; } else { fail++; console.error(`FAIL: ${name}`); }
};
const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

// A. Share builders
ok('path', devotionalSharePath('2026-12-13') === '/devotional/2026-12-13');
ok('url', devotionalShareUrl('2026-12-13') === 'https://veddbuild.xyz/devotional/2026-12-13');
ok('audio path', devotionalAudioPath('2026-12-13') === '/lesson-media/audio/devotional/2026-12-13.mp3');
const text = devotionalShareText({
  date: '2026-12-13', title: 'Count the Cost', scripture: 'Luke 14:28',
  scriptureText: 'counteth the cost', tradingTieIn: 'Size before you enter.',
});
ok('text scripture', text.includes('Luke 14:28') && text.includes('counteth the cost'));
ok('text tie-in + hashtags', text.includes('Size before you enter.') && text.includes('#VEDDDevotional'));
ok('text risk line', text.includes(SHARE_RISK_LINE));
ok('text no profit promise', !/guaranteed profit|will profit/i.test(text));

// B. Public API: published-only, no generation, no token pay
const routes = read('server/routes.ts');
ok('public endpoint', routes.includes('"/api/devotionals/public/:date"'));
const pub = routes.slice(routes.indexOf('/api/devotionals/public/:date'), routes.indexOf('/api/devotionals/public/:date') + 1600);
ok('published only', pub.includes('is_published = true'));
ok('no generation on public', !pub.includes('generateDailyDevotional'));
ok('date validated', pub.includes("date !== 'today'"));

// C. OG meta
const seo = read('server/services/share-seo.ts');
ok('seo devotional branch', seo.includes('\\/devotional\\/') || seo.includes('/devotional/'));
ok('seo og audio', seo.includes('devotionalAudioPath'));
ok('seo hero image', seo.includes('hero_image'));
ok('seo og:image setter', seo.includes('og:image'));

// D. Client: public page + route + share button upgrade
const app = read('client/src/App.tsx');
ok('public route', app.includes('path="/devotional/:date"') && app.includes('PublicDevotionalPage'));
const page = read('client/src/pages/public-devotional.tsx');
ok('public page share', page.includes('ShareButton') && page.includes('devotionalShareUrl'));
ok('public page listen', page.includes('ListenButton') && page.includes('devotionalAudioPath'));
ok('public page risk line', page.includes('SHARE_RISK_LINE'));
const dev = read('client/src/pages/devotional.tsx');
ok('devotional share upgraded', dev.includes('devotionalShareUrl(devotional.date)'));
ok('old text-only share gone', !dev.includes("navigator.share({ text: shareText })"));

// E. SW bumped
ok('sw v342', read('client/public/sw.js').includes("vedd-v342"));

console.log(`check-devotional-share: ${pass}/${pass + fail} passed`);
if (fail) process.exit(1);
