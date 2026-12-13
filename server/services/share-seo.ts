// ── Social-card meta for shared carousels + lessons (Dec 12, 2026) ────
// Same pattern as injectBlogSeoMeta / injectJoinSeoMeta: unfurl bots
// never run the SPA, so the static HTML for a shared link carries the
// lesson as its title/description. /carousel/:date reads the published
// deck (Word, principle, Scripture, hook); /lesson/... carries the
// free-lesson pitch plus og:audio pointing at the lesson's existing
// Listen narration (staged /lesson-media mp3s, never fabricated).
// Copy: no profit promises, risk line in every description.

import { pool } from '../db';
import { SHARE_ORIGIN, SHARE_RISK_LINE, lessonAudioPath, devotionalAudioPath } from '@shared/share-links';

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

interface ShareOg { title: string; description: string; url: string; audio?: string; image?: string }

function applyOg(html: string, og: ShareOg): string {
  const title = esc(og.title);
  const description = esc(og.description);
  const url = esc(og.url);
  let out = html;
  out = out.replace(/<title>.*?<\/title>/, `<title>${title}</title>`);
  const set = (re: RegExp, tag: string) => {
    out = re.test(out) ? out.replace(re, tag) : out.replace('</head>', `${tag}\n</head>`);
  };
  set(/<meta name="description" content=".*?"\s*\/>/, `<meta name="description" content="${description}" />`);
  set(/<link rel="canonical" href=".*?"\s*\/>/, `<link rel="canonical" href="${url}" />`);
  set(/<meta property="og:url" content=".*?"\s*\/>/, `<meta property="og:url" content="${url}" />`);
  set(/<meta property="og:title" content=".*?"\s*\/>/, `<meta property="og:title" content="${title}" />`);
  set(/<meta property="og:description" content=".*?"\s*\/>/, `<meta property="og:description" content="${description}" />`);
  set(/<meta name="twitter:url" content=".*?"\s*\/>/, `<meta name="twitter:url" content="${url}" />`);
  set(/<meta name="twitter:title" content=".*?"\s*\/>/, `<meta name="twitter:title" content="${title}" />`);
  set(/<meta name="twitter:description" content=".*?"\s*\/>/, `<meta name="twitter:description" content="${description}" />`);
  if (og.image) {
    set(/<meta property="og:image" content=".*?"\s*\/>/,
      `<meta property="og:image" content="${esc(og.image)}" />`);
    set(/<meta name="twitter:image" content=".*?"\s*\/>/,
      `<meta name="twitter:image" content="${esc(og.image)}" />`);
  }
  if (og.audio) {
    set(/<meta property="og:audio" content=".*?"\s*\/>/,
      `<meta property="og:audio" content="${esc(og.audio)}" />\n<meta property="og:audio:type" content="audio/mpeg" />`);
  }
  return out;
}

export async function injectShareSeoMeta(html: string, url: string): Promise<string> {
  try {
    const carousel = url.match(/^\/carousel\/(\d{4}-\d{2}-\d{2})(\?|$)/);
    if (carousel) {
      const date = carousel[1];
      let og: ShareOg = {
        title: "Today's Carousel — the daily Word + lesson | VEDD AI Trading Vault",
        description: `The daily Word, Supreme Mathematics lesson, sentiment, and signals — free at veddbuild.xyz. ${SHARE_RISK_LINE}`,
        url: `${SHARE_ORIGIN}/carousel/${date}`,
      };
      if (process.env.TODAYS_CAROUSEL !== 'off') {
        const r = await pool.query(
          `SELECT lesson_number, word, principle, scripture, hook FROM daily_carousels
            WHERE status = 'published' AND carousel_date = $1::date LIMIT 1`,
          [date],
        ).catch(() => null);
        const row = r?.rows?.[0];
        if (row) {
          og = {
            title: `Lesson ${row.lesson_number} — ${row.principle}: ${row.word} | VEDD Today's Carousel`,
            description: `${row.hook} ${row.scripture} Free at veddbuild.xyz. ${SHARE_RISK_LINE}`,
            url: og.url,
          };
        }
      }
      return applyOg(html, og);
    }


    const devotional = url.match(/^\/devotional\/(\d{4}-\d{2}-\d{2}|today)(\?|$)/);
    if (devotional) {
      const date = devotional[1];
      let og: ShareOg = {
        title: "Today's Devotional | VEDD AI Trading Vault",
        description: `Scripture, reflection, and trading wisdom — free daily at veddbuild.xyz. ${SHARE_RISK_LINE}`,
        url: `${SHARE_ORIGIN}/devotional/${date}`,
        image: `${SHARE_ORIGIN}/og-image.png`,
      };
      const r = await pool.query(
        date === 'today'
          ? `SELECT date, title, scripture, scripture_text, trading_tie_in, hero_image FROM devotionals
              WHERE is_published = true AND date <= CURRENT_DATE ORDER BY date DESC LIMIT 1`
          : `SELECT date, title, scripture, scripture_text, trading_tie_in, hero_image FROM devotionals
              WHERE is_published = true AND date = $1::date LIMIT 1`,
        date === 'today' ? [] : [date],
      ).catch(() => null);
      const row = r?.rows?.[0];
      if (row) {
        const rowDate = row.date instanceof Date ? row.date.toISOString().slice(0, 10) : String(row.date).slice(0, 10);
        og = {
          title: `${row.title} — ${row.scripture} | VEDD Daily Devotional`,
          description: `"${row.scripture_text}" ${row.trading_tie_in ?? ''} Free at veddbuild.xyz. ${SHARE_RISK_LINE}`,
          url: `${SHARE_ORIGIN}/devotional/${rowDate}`,
          image: row.hero_image || og.image,
          audio: `${SHARE_ORIGIN}${devotionalAudioPath(rowDate)}`,
        };
      }
      return applyOg(html, og);
    }

    const academy = url.match(/^\/lesson\/academy\/(\d{1,2})\/(\d{1,3})(\?|$)/);
    const ambassador = url.match(/^\/lesson\/ambassador\/([\w-]+)(\?|$)/);
    const vault = url.match(/^\/lesson\/vault\/([\w-]+)(\?|$)/);
    if (academy || ambassador || vault) {
      const audioPath = academy
        ? lessonAudioPath('academy', academy[1], Number(academy[2]))
        : ambassador
          ? lessonAudioPath('ambassador', ambassador[1])
          : undefined;
      return applyOg(html, {
        title: 'Free VEDD lesson — read it or listen in G\u2019s voice | VEDD AI Trading Vault',
        description: `A free Workforce Academy / Ambassador Training lesson with narrated audio. Learn the words before you risk a dollar, free at veddbuild.xyz. ${SHARE_RISK_LINE}`,
        url: `${SHARE_ORIGIN}${url.split('?')[0]}`,
        audio: audioPath ? `${SHARE_ORIGIN}${audioPath}` : undefined,
      });
    }
  } catch (err: any) {
    console.error('[share-seo]', err?.message ?? err);
  }
  return html;
}
