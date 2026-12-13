import { useEffect, useRef, useState } from 'react';
import { Download, Share2 } from 'lucide-react';
import logoUrl from '@assets/IMG_3645.png';
import { ensureSlideVisual } from '@shared/carousel-slide-visual';
import type { LessonVisual } from '@shared/academy-lesson-visuals';
import { subjectImageById, type SubjectImage } from '@shared/subject-images';

// Explainer carousel slides drawn on <canvas> in the veddbuild.com landing
// style (pages/landing.tsx palette: near-black bg, red eyebrow pill, big white
// headline, gold accent). Drawn in the browser so fonts always render (the
// old server-side bake depended on fonts the server doesn't have) and each
// slide downloads/shares as a ready-to-post PNG at a social size.

export interface ExplainerSlide {
  heading: string; body: string;
  /** Daily-deck slides carry their structured type/payload so the
   *  exporter draws the concept visual, not a plain text card. */
  type?: string; kicker?: string;
  payload?: Record<string, any>; disclaimer?: string;
  /** Make-a-carousel slides: subject diagram drawn on the slide —
   *  image OF the subject, never words alone (Dec 13, 2026). */
  visual?: LessonVisual;
}
export type CarouselSize = '4:5' | '1:1';

const C = { bg: '#0B0B0E', card: '#151619', tx: '#F4F5F6', tx2: '#9BA1A9', tx3: '#5B616B', red: '#FF3B34', gold: '#F5C451' };
const SANS = "Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, sans-serif";
const MONO = "ui-monospace, 'SF Mono', Menlo, Consolas, monospace";
const SIZE: Record<CarouselSize, [number, number]> = { '4:5': [1080, 1350], '1:1': [1080, 1080] };

let logoPromise: Promise<HTMLImageElement | null> | null = null;
function loadLogo() {
  return (logoPromise ??= new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = logoUrl;
  }));
}

function wrap(ctx: CanvasRenderingContext2D, text: string, maxW: number, maxLines: number): string[] {
  const words = String(text || '').split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w;
    if (ctx.measureText(next).width > maxW && cur) { lines.push(cur); cur = w; } else cur = next;
  }
  if (cur) lines.push(cur);
  if (lines.length > maxLines) {
    const kept = lines.slice(0, maxLines);
    kept[maxLines - 1] = kept[maxLines - 1].replace(/\s*\S*$/, '') + '…';
    return kept;
  }
  return lines;
}

/** Fits text by stepping the font size down until it fits in maxLines. */
function fit(ctx: CanvasRenderingContext2D, text: string, weight: number, start: number, min: number, maxW: number, maxLines: number) {
  for (let size = start; size >= min; size -= 4) {
    ctx.font = `${weight} ${size}px ${SANS}`;
    const lines = wrap(ctx, text, maxW, 99);
    if (lines.length <= maxLines) return { size, lines };
  }
  ctx.font = `${weight} ${min}px ${SANS}`;
  return { size: min, lines: wrap(ctx, text, maxW, maxLines) };
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

export async function drawSlide(
  canvas: HTMLCanvasElement, slide: ExplainerSlide, index: number, total: number,
  opts: { size: CarouselSize; eyebrow: string; referralCode?: string | null },
) {
  const [W, H] = SIZE[opts.size];
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  await document.fonts?.load?.(`800 80px Inter`).catch(() => {});
  const logo = await loadLogo();
  const pad = 88;
  const isCover = index === 0;
  const isLast = index === total - 1;

  // Background + the landing page's red/gold glows.
  ctx.fillStyle = C.bg; ctx.fillRect(0, 0, W, H);
  const g1 = ctx.createRadialGradient(W * 0.9, H * 0.05, 0, W * 0.9, H * 0.05, W * 0.8);
  g1.addColorStop(0, 'rgba(255,59,52,0.22)'); g1.addColorStop(1, 'rgba(255,59,52,0)');
  ctx.fillStyle = g1; ctx.fillRect(0, 0, W, H);
  const g2 = ctx.createRadialGradient(0, H, 0, 0, H, W * 0.7);
  g2.addColorStop(0, 'rgba(245,196,81,0.10)'); g2.addColorStop(1, 'rgba(245,196,81,0)');
  ctx.fillStyle = g2; ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = 'rgba(255,255,255,0.08)'; ctx.lineWidth = 2;
  roundRect(ctx, 24, 24, W - 48, H - 48, 36); ctx.stroke();

  // Header: logo + wordmark, slide counter.
  const top = 76;
  if (logo) ctx.drawImage(logo, pad, top - 34, 68, 68);
  ctx.fillStyle = C.tx; ctx.font = `800 34px ${SANS}`; ctx.textBaseline = 'middle';
  ctx.fillText('VEDD AI', pad + (logo ? 84 : 0), top);
  ctx.fillStyle = C.tx3; ctx.font = `600 28px ${MONO}`; ctx.textAlign = 'right';
  ctx.fillText(`${String(index + 1).padStart(2, '0')} / ${String(total).padStart(2, '0')}`, W - pad, top);
  ctx.textAlign = 'left';

  // Eyebrow pill (red mono, like the landing hero).
  let y = isCover ? H * 0.3 : H * 0.22;
  const eyebrow = (isCover ? opts.eyebrow : isLast ? 'Get started' : `Step ${index}`).toUpperCase();
  ctx.font = `600 26px ${MONO}`;
  const ew = ctx.measureText(eyebrow).width + 48;
  roundRect(ctx, pad, y - 30, ew, 60, 30);
  ctx.fillStyle = 'rgba(255,59,52,0.08)'; ctx.fill();
  ctx.strokeStyle = 'rgba(255,59,52,0.4)'; ctx.lineWidth = 2; ctx.stroke();
  ctx.fillStyle = C.red; ctx.fillText(eyebrow, pad + 24, y + 1);
  y += 80;

  // Headline.
  const maxW = W - pad * 2;
  const head = fit(ctx, slide.heading, 850, isCover ? 112 : 92, 56, maxW, isCover ? 4 : 3);
  ctx.textBaseline = 'top'; ctx.fillStyle = C.tx;
  ctx.font = `850 ${head.size}px ${SANS}`;
  for (const line of head.lines) { ctx.fillText(line, pad, y); y += head.size * 1.04; }

  // Gold rule.
  y += 28; ctx.fillStyle = C.gold; ctx.fillRect(pad, y, 96, 8); y += 52;

  // Body.
  const footerTop = H - (isLast ? 250 : 150);
  const bodyLinesMax = Math.max(2, Math.floor((footerTop - y) / 60));
  const body = fit(ctx, slide.body, 500, 46, 32, maxW, bodyLinesMax);
  ctx.fillStyle = C.tx2; ctx.font = `500 ${body.size}px ${SANS}`;
  for (const line of body.lines) { ctx.fillText(line, pad, y); y += body.size * 1.4; }

  // Last slide CTA.
  if (isLast) {
    const cta = 'Try VEDD AI free';
    ctx.font = `800 40px ${SANS}`;
    const cw = ctx.measureText(cta).width + 80;
    const cy = H - 230;
    roundRect(ctx, pad, cy, cw, 92, 46); ctx.fillStyle = C.red; ctx.fill();
    ctx.fillStyle = '#fff'; ctx.textBaseline = 'middle'; ctx.fillText(cta, pad + 40, cy + 47);
    if (opts.referralCode) {
      ctx.fillStyle = C.gold; ctx.font = `700 28px ${MONO}`;
      ctx.fillText(`Code ${opts.referralCode}`, pad + cw + 28, cy + 47);
    }
  }

  // Footer: site + progress dots / swipe cue.
  const fy = H - 82;
  ctx.textBaseline = 'middle';
  ctx.fillStyle = C.tx3; ctx.font = `600 26px ${MONO}`; ctx.fillText('veddbuild.com', pad, fy);
  const dot = 12, gap = 14, dotsW = total * dot + (total - 1) * gap;
  let dx = W - pad - dotsW - (isLast ? 0 : 150);
  for (let i = 0; i < total; i++) {
    ctx.fillStyle = i === index ? C.gold : 'rgba(255,255,255,0.18)';
    ctx.beginPath(); ctx.arc(dx + dot / 2, fy, dot / 2, 0, Math.PI * 2); ctx.fill();
    dx += dot + gap;
  }
  if (!isLast) { ctx.fillStyle = C.tx2; ctx.font = `700 28px ${SANS}`; ctx.textAlign = 'right'; ctx.fillText('Swipe →', W - pad, fy); ctx.textAlign = 'left'; }
}

function toBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('export failed'))), 'image/png'));
}


/* ── Daily-deck slides (Dec 12, 2026): ONE deck, every surface ──────
   The Today tab exports the same daily_carousels deck Vault Home
   shows — locked style (white/cream, heavy black type, red accents,
   real logo, disclaimer footer) with the concept visual drawn on
   canvas per slide type: guardrail, dials, sentiment gauge, chart
   levels, chase-vs-rule paths. Counts come from the deck itself. */
const D = { bg: '#FFFDF7', ink: '#111111', red: '#E63B32', green: '#1F9D63', gray: '#55585c', faint: '#8b8e93', card: '#F1F1F3', line: '#ECECE6' };

function dText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, size: number,
  col: string, weight = 900, align: CanvasTextAlign = 'left', italic = false) {
  ctx.font = `${italic ? 'italic ' : ''}${weight} ${size}px ${SANS}`;
  ctx.fillStyle = col; ctx.textAlign = align; ctx.textBaseline = 'top';
  ctx.fillText(text, x, y); ctx.textAlign = 'left';
}
function dWrap(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, maxW: number,
  size: number, col: string, weight = 500, maxLines = 6, lh = 1.35): number {
  const f = fit(ctx, text, weight, size, Math.max(24, size - 14), maxW, maxLines);
  ctx.font = `${weight} ${f.size}px ${SANS}`; ctx.fillStyle = col; ctx.textBaseline = 'top';
  for (const line of f.lines) { ctx.fillText(line, x, y); y += f.size * lh; }
  return y;
}
function dCard(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, fill = D.card) {
  roundRect(ctx, x, y, w, h, 28); ctx.fillStyle = fill; ctx.fill();
}

function drawGuardrail(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, labels: any) {
  const G = y + h * 0.68, cliffX = x + w * 0.69;
  ctx.fillStyle = 'rgba(230,59,50,0.10)'; ctx.fillRect(cliffX, G, x + w - cliffX, y + h - G);
  ctx.fillStyle = '#EFEFE9'; ctx.beginPath();
  ctx.moveTo(x, G); ctx.lineTo(cliffX, G); ctx.lineTo(cliffX, y + h); ctx.lineTo(x, y + h); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = D.ink; ctx.lineWidth = 6;
  ctx.beginPath(); ctx.moveTo(x, G); ctx.lineTo(cliffX, G); ctx.lineTo(cliffX, y + h); ctx.stroke();
  const figure = (cx: number, col: string) => {
    ctx.strokeStyle = col; ctx.lineCap = 'round';
    ctx.fillStyle = col; ctx.beginPath(); ctx.arc(cx, G - 118, 24, 0, Math.PI * 2); ctx.fill();
    ctx.lineWidth = 13; ctx.beginPath(); ctx.moveTo(cx, G - 92); ctx.lineTo(cx, G - 38); ctx.stroke();
    ctx.lineWidth = 12;
    ctx.beginPath(); ctx.moveTo(cx, G - 38); ctx.lineTo(cx - 26, G); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(cx, G - 38); ctx.lineTo(cx + 28, G); ctx.stroke();
    ctx.lineWidth = 11; ctx.beginPath(); ctx.moveTo(cx, G - 80); ctx.lineTo(cx + 44, G - 58); ctx.stroke();
  };
  [0.54, 0.61, 0.68].forEach((f) => { ctx.fillStyle = D.ink; ctx.fillRect(x + w * f - 7, G - 128, 14, 128); });
  ctx.fillStyle = D.red; roundRect(ctx, x + w * 0.525, G - 140, w * 0.175, 26, 13); ctx.fill();
  ctx.globalAlpha = 0.65; roundRect(ctx, x + w * 0.525, G - 88, w * 0.175, 18, 9); ctx.fill(); ctx.globalAlpha = 1;
  dText(ctx, labels?.rail ?? 'YOUR RISK LINE', cliffX, G - 216, 30, D.red, 900, 'right');
  dText(ctx, labels?.railNote ?? 'the guardrail', cliffX, G - 248, 24, D.gray, 600, 'right');
  figure(x + w * 0.16, D.green);
  dText(ctx, labels?.calm ?? 'CALM YOU', x + w * 0.16, G - 216, 30, D.green, 900, 'center');
  dText(ctx, labels?.calmNote ?? 'sets the line', x + w * 0.16, G - 182, 24, D.gray, 600, 'center');
  figure(x + w * 0.37, D.ink);
  dText(ctx, labels?.scared ?? 'SCARED YOU', x + w * 0.37, G - 186, 30, D.ink, 900, 'center');
  dText(ctx, labels?.scaredNote ?? 'honors it', x + w * 0.37, G - 152, 24, D.gray, 600, 'center');
  dText(ctx, labels?.drop ?? 'THE DROP', x + w * 0.845, G + 36, 32, D.red, 900, 'center');
  (labels?.dropNotes ?? ['revenge trades', 'blown account']).forEach((n: string, i: number) =>
    dText(ctx, n, x + w * 0.845, G + 82 + i * 34, 24, D.gray, 600, 'center'));
  dText(ctx, labels?.ground ?? 'solid ground: your plan', x + 16, y + h - 40, 24, D.gray, 600);
}

function dWrapC(ctx: CanvasRenderingContext2D, text: string, cx: number, y: number, maxW: number,
  size: number, col: string, weight = 500, maxLines = 3, lh = 1.2): number {
  const f = fit(ctx, text, weight, size, Math.max(20, size - 12), maxW, maxLines);
  ctx.font = `${weight} ${f.size}px ${SANS}`; ctx.fillStyle = col; ctx.textBaseline = 'top'; ctx.textAlign = 'center';
  for (const line of f.lines) { ctx.fillText(line, cx, y); y += f.size * lh; }
  ctx.textAlign = 'left';
  return y;
}

function drawDials(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, payload: any): number {
  const dials: any[] = Array.isArray(payload.dials) ? payload.dials : [];
  const cols = [D.green, D.red, D.ink];
  const gap = 20, cw = (w - gap * (dials.length - 1)) / Math.max(1, dials.length);
  // Measure first: value may wrap to 2 lines — note starts BELOW the
  // measured value block, never at a fixed offset (overlap bug Dec 13).
  const measured = dials.map((d) => {
    const vf = fit(ctx, String(d.value ?? ''), 900, 32, 22, cw - 36, 2);
    const nf = fit(ctx, String(d.note ?? ''), 600, 25, 19, cw - 36, 3);
    return { vf, nf, h: 212 + vf.lines.length * vf.size * 1.15 + 12 + nf.lines.length * nf.size * 1.25 + 24 };
  });
  const ch = Math.max(330, ...measured.map((m) => m.h));
  dials.forEach((d, i) => {
    const cx0 = x + i * (cw + gap);
    dCard(ctx, cx0, y, cw, ch, '#FAFAF7');
    ctx.strokeStyle = D.line; ctx.lineWidth = 3; roundRect(ctx, cx0, y, cw, ch, 28); ctx.stroke();
    const cx = cx0 + cw / 2, cy = y + 128, r = Math.min(88, cw / 2 - 24);
    ctx.lineWidth = 20; ctx.lineCap = 'round';
    ctx.strokeStyle = '#E1E1E5'; ctx.beginPath(); ctx.arc(cx, cy, r, Math.PI, 0); ctx.stroke();
    ctx.strokeStyle = cols[i % 3]; ctx.beginPath(); ctx.arc(cx, cy, r, Math.PI, Math.PI * 1.5); ctx.stroke();
    const a = ((180 - Number(d.needleDeg ?? 90)) * Math.PI) / 180;
    ctx.strokeStyle = D.ink; ctx.lineWidth = 9;
    ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + (r - 26) * Math.cos(a), cy - (r - 26) * Math.sin(a)); ctx.stroke();
    ctx.fillStyle = D.ink; ctx.beginPath(); ctx.arc(cx, cy, 13, 0, Math.PI * 2); ctx.fill();
    dText(ctx, String(d.step ?? ''), cx, y + 168, 30, D.ink, 900, 'center');
    const afterValue = dWrapC(ctx, String(d.value ?? ''), cx, y + 212, cw - 36, 32, D.red, 900, 2, 1.15);
    dWrapC(ctx, String(d.note ?? ''), cx, afterValue + 12, cw - 36, 25, D.gray, 600, 3, 1.25);
  });
  let yy = y + ch + 24;
  if (payload.lockTitle) {
    dCard(ctx, x, yy, w, 118, D.ink);
    dText(ctx, payload.lockTitle, x + 36, yy + 24, 34, '#fff', 900);
    dWrap(ctx, payload.lockBody ?? '', x + 36, yy + 68, w - 72, 27, '#c9ccd1', 600, 1);
    yy += 142;
  }
  if (payload.closing) yy = dWrap(ctx, payload.closing, x, yy + 8, w, 34, '#33373b', 500, 3) + 8;
  return yy;
}


/* Real subject picture on canvas (Dec 13, 2026) — same specs the
   SVG viewer draws (shared/subject-images.ts): actual candlestick
   pattern OHLC shapes, chart-pattern price paths, indicator lines. */
function drawSubjectImage(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, img: SubjectImage) {
  const padX = 44, top = y + 58, bot = y + h - 40;
  const Y = (p: number) => top + ((100 - p) / 100) * (bot - top);
  const X = (f: number) => x + padX + f * (w - padX * 2);
  const title = img.kind === 'candlestick' ? `${img.name} · ${img.bias}` : img.name;
  dText(ctx, title, x + w / 2, y + 6, 32, D.ink, 900, 'center');
  const label = (text: string, lx: number, ly: number, col = D.ink) =>
    dText(ctx, text, Math.min(x + w - 210, Math.max(x + 210, lx)), ly, 25, col, 800, 'center');

  if (img.kind === 'candlestick') {
    const n = img.candles.length;
    const slot = (w - padX * 2) / Math.max(n, 3);
    const bw = Math.min(92, slot * 0.52);
    const cx = (i: number) => x + padX + slot * (i + 0.5) + (n < 3 ? (slot * (3 - n)) / 2 : 0);
    img.candles.forEach(([o, hi, lo, c], i) => {
      const hot = img.highlight.includes(i);
      const col = c >= o ? D.green : D.red;
      ctx.globalAlpha = hot ? 1 : 0.45;
      if (hot) {
        ctx.fillStyle = col; ctx.globalAlpha = 0.08;
        roundRect(ctx, cx(i) - slot / 2 + 6, top - 24, slot - 12, bot - top + 48, 18); ctx.fill();
        ctx.globalAlpha = 1; ctx.strokeStyle = col; ctx.lineWidth = 3; ctx.setLineDash([8, 7]);
        roundRect(ctx, cx(i) - slot / 2 + 6, top - 24, slot - 12, bot - top + 48, 18); ctx.stroke();
        ctx.setLineDash([]);
      }
      ctx.strokeStyle = col; ctx.lineWidth = hot ? 7 : 5;
      ctx.beginPath(); ctx.moveTo(cx(i), Y(hi)); ctx.lineTo(cx(i), Y(lo)); ctx.stroke();
      ctx.fillStyle = col;
      ctx.fillRect(cx(i) - bw / 2, Y(Math.max(o, c)), bw, Math.max(7, Math.abs(Y(o) - Y(c))));
      ctx.globalAlpha = 1;
    });
    img.labels.forEach((l) => {
      const [o, hi, lo, c] = img.candles[l.at] ?? img.candles[0];
      const price = l.anchor === 'high' ? hi : l.anchor === 'low' ? lo : l.anchor === 'open' ? o : c;
      const above = l.anchor === 'high' || l.anchor === 'close';
      label(l.text, cx(l.at), Y(price) + (above ? -52 : 34));
    });
  } else if (img.kind === 'chart-pattern') {
    if (img.neckline != null) {
      ctx.strokeStyle = D.red; ctx.lineWidth = 4; ctx.setLineDash([12, 9]);
      ctx.beginPath(); ctx.moveTo(x + padX, Y(img.neckline)); ctx.lineTo(x + w - padX, Y(img.neckline)); ctx.stroke();
      ctx.setLineDash([]);
      dText(ctx, 'NECKLINE', x + w - padX, Y(img.neckline) - 40, 25, D.red, 900, 'right');
    }
    ctx.strokeStyle = D.ink; ctx.lineWidth = 8; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.beginPath();
    img.points.forEach(([f, p], i) => (i ? ctx.lineTo(X(f), Y(p)) : ctx.moveTo(X(f), Y(p))));
    ctx.stroke();
    img.points.forEach(([f, p], i) => {
      ctx.fillStyle = i % 2 ? D.red : D.green;
      ctx.beginPath(); ctx.arc(X(f), Y(p), 9, 0, Math.PI * 2); ctx.fill();
    });
    img.labels.forEach((l) => label(l.text, X(l.at), Y(l.y ?? 50) + ((l.y ?? 50) >= 55 ? -48 : 26)));
  } else if (img.kind === 'indicator') {
    const hasPanel = !!img.panel;
    const priceBot = hasPanel ? y + h * 0.6 : bot;
    const all = [...img.price, ...(img.overlays ?? []).flatMap((o) => o.values),
      ...(img.levels ?? []).map((l) => l.y)];
    const lo = Math.min(...all) - 6, hi = Math.max(...all) + 6;
    const PY = (p: number) => top + ((hi - p) / (hi - lo)) * (priceBot - top);
    const line = (values: number[], col: string, width: number, dash?: number[],
      yTop = top, yBot = priceBot, vLo = lo, vHi = hi) => {
      ctx.strokeStyle = col; ctx.lineWidth = width; ctx.lineJoin = 'round';
      ctx.setLineDash(dash ?? []);
      ctx.beginPath();
      values.forEach((v, i) => {
        const px = x + padX + (i / Math.max(1, values.length - 1)) * (w - padX * 2);
        const py = yTop + ((vHi - v) / (vHi - vLo)) * (yBot - yTop);
        i ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
      });
      ctx.stroke(); ctx.setLineDash([]);
    };
    (img.levels ?? []).forEach((l, i) => {
      ctx.strokeStyle = i === 3 ? D.red : D.gray; ctx.lineWidth = 3; ctx.setLineDash([10, 8]);
      ctx.beginPath(); ctx.moveTo(x + padX, PY(l.y)); ctx.lineTo(x + w - padX, PY(l.y)); ctx.stroke();
      ctx.setLineDash([]);
      dText(ctx, l.label, x + w - padX, PY(l.y) - 34, 23, i === 3 ? D.red : D.gray, 800, 'right');
    });
    const cols = ['#F08A4B', D.red, D.ink];
    (img.overlays ?? []).forEach((o, i) => {
      line(o.values, cols[i % 3], 5, o.dashed ? [12, 8] : undefined);
      dText(ctx, o.name.toUpperCase(), x + padX + 6, top + i * 32, 23, cols[i % 3], 900);
    });
    line(img.price, D.ink, 7);
    if (img.panel) {
      const pTop = y + h * 0.68, pBot = bot;
      const vals = img.panel.values;
      const pLo = img.panel.zero ? -Math.max(...vals.map(Math.abs)) - 6 : 0;
      const pHi = img.panel.guides ? 100 : Math.max(...vals) + 8;
      const YY = (v: number) => pTop + ((pHi - v) / (pHi - pLo)) * (pBot - pTop);
      ctx.strokeStyle = D.line; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.moveTo(x + padX, pTop - 16); ctx.lineTo(x + w - padX, pTop - 16); ctx.stroke();
      dText(ctx, img.panel.name, x + padX + 6, pTop, 23, D.gray, 900);
      (img.panel.guides ?? []).forEach(([g, gl]) => {
        ctx.strokeStyle = D.red; ctx.lineWidth = 3; ctx.setLineDash([10, 8]);
        ctx.beginPath(); ctx.moveTo(x + padX, YY(g)); ctx.lineTo(x + w - padX, YY(g)); ctx.stroke();
        ctx.setLineDash([]);
        dText(ctx, gl, x + w - padX, YY(g) - 34, 22, D.red, 800, 'right');
      });
      if (img.panel.zero) {
        ctx.strokeStyle = D.gray; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.moveTo(x + padX, YY(0)); ctx.lineTo(x + w - padX, YY(0)); ctx.stroke();
      }
      if (img.panel.bars) {
        const bw = (w - padX * 2) / vals.length;
        const base = img.panel.zero ? YY(0) : pBot;
        vals.forEach((v, i) => {
          ctx.fillStyle = v >= 0 ? D.green : D.red;
          ctx.fillRect(x + padX + i * bw + bw * 0.18, Math.min(YY(v), base),
            bw * 0.64, Math.max(4, Math.abs(base - YY(v))));
        });
      } else line(vals, D.red, 6, undefined, pTop, pBot, pLo, pHi);
    }
    img.labels.forEach((l) => label(l.text, X(l.at),
      (l.y ?? 50) <= 30 && hasPanel ? bot - 6 : Math.max(y + 44, PY(Math.min(hi, (l.y ?? 60) + 14)) - 30)));
  } else {
    const cols = [D.green, D.red, D.ink];
    ctx.strokeStyle = D.gray; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(x + padX, top - 16); ctx.lineTo(x + padX, bot); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x + padX, bot); ctx.lineTo(x + w - padX, bot); ctx.stroke();
    dText(ctx, img.yLabel, x + padX + 10, top - 48, 23, D.gray, 800);
    dText(ctx, img.xLabel, x + w - padX, bot + 8, 23, D.gray, 800, 'right');
    img.series.forEach((s, i) => {
      ctx.strokeStyle = cols[i % 3]; ctx.lineWidth = 8; ctx.lineJoin = 'round';
      ctx.setLineDash(s.dashed ? [14, 9] : []);
      ctx.beginPath();
      s.points.forEach(([f, p], j) => (j ? ctx.lineTo(X(f), Y(p)) : ctx.moveTo(X(f), Y(p))));
      ctx.stroke(); ctx.setLineDash([]);
      const last = s.points[s.points.length - 1];
      dText(ctx, s.name, X(last[0]) - 8, Y(last[1]) - 44, 26, cols[i % 3], 900, 'right');
    });
    img.labels.forEach((l) => label(l.text, X(l.at), Y(l.y ?? 50) - 12));
  }
  dText(ctx, 'Example illustration of the pattern — not a live signal.',
    x + w / 2, y + h - 30, 22, D.faint, 600, 'center');
}

/* Subject-specific lesson visuals on canvas (Dec 13, 2026): each
   lesson's own metaphor — chart anatomy, ledger, timeline, split,
   scale, governor hub, guard funnel, blueprint, audit wheel. */
function drawLessonVisual(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, visual: any) {
  const img = subjectImageById(visual?.imageId);
  if (img) { drawSubjectImage(ctx, x, y, w, h, img); return; }
  const items: any[] = Array.isArray(visual?.items) ? visual.items : [];
  const cols = [D.green, D.red, D.ink, '#F08A4B'];
  const type = visual?.type ?? 'flow';
  if (type === 'guardrail') {
    drawGuardrail(ctx, x, y, w, h, {
      calm: items[0]?.label, calmNote: items[0]?.note,
      rail: items[1]?.label, railNote: items[1]?.note,
      scared: 'SCARED YOU', scaredNote: 'honors it',
      drop: items[2]?.label, dropNotes: [items[2]?.note ?? ''].filter(Boolean),
      ground: 'solid ground: your plan',
    });
    return;
  }
  if (type === 'dials') {
    drawDials(ctx, x, y, w, {
      dials: items.slice(0, 3).map((it, i) => ({
        step: it.label, value: it.value ?? '', note: it.note, needleDeg: [50, 90, 130][i] ?? 90,
      })),
    });
    return;
  }
  if (type === 'gauge') {
    const raw = Number(String(items[0]?.value ?? '').replace(/[^0-9.]/g, ''));
    drawGauge(ctx, x, y, w, {
      needlePct: Number.isFinite(raw) && raw > 0 ? raw : 18,
      signals: items.map((it) => ({ value: it.value ?? it.label, label: it.note })),
      caption: visual.caption,
    });
    return;
  }
  const box = (bx: number, by: number, bw: number, bh: number, item: any, i: number, fill = '#fff') => {
    dCard(ctx, bx, by, bw, bh, fill);
    ctx.strokeStyle = D.line; ctx.lineWidth = 3; roundRect(ctx, bx, by, bw, bh, 22); ctx.stroke();
    let ty = dWrapC(ctx, String(item.label ?? ''), bx + bw / 2, by + 16, bw - 28, 27, cols[i % 4], 900, 2, 1.12);
    if (item.value && type !== 'split') ty = dWrapC(ctx, String(item.value), bx + bw / 2, ty + 2, bw - 28, 26, D.red, 900, 1);
    dWrapC(ctx, String(item.note ?? ''), bx + bw / 2, ty + 6, bw - 28, 22, D.gray, 600, 3, 1.22);
  };
  if (type === 'flow' || type === 'timeline') {
    const gap = 34, cw = (w - gap * (items.length - 1)) / Math.max(1, items.length);
    if (type === 'timeline') {
      ctx.strokeStyle = D.line; ctx.lineWidth = 8; ctx.beginPath();
      ctx.moveTo(x + 10, y + 44); ctx.lineTo(x + w - 10, y + 44); ctx.stroke();
      items.forEach((_, i) => {
        ctx.fillStyle = cols[i % 4]; ctx.beginPath();
        ctx.arc(x + i * (cw + gap) + cw / 2, y + 44, 17, 0, Math.PI * 2); ctx.fill();
      });
    }
    items.forEach((item, i) => {
      const bx = x + i * (cw + gap);
      box(bx, y + (type === 'timeline' ? 92 : h / 2 - 150), cw, 300, item, i);
      if (type === 'flow' && i < items.length - 1)
        dText(ctx, '→', bx + cw + gap / 2, y + h / 2 - 26, 40, D.red, 900, 'center');
    });
    return;
  }
  if (type === 'anatomy') {
    const rh = Math.min(96, (h - 16) / Math.max(1, items.length));
    items.forEach((item, i) => {
      const by = y + 8 + i * rh;
      dCard(ctx, x + i * 18, by, w - i * 18, rh - 12, '#fff');
      ctx.strokeStyle = D.line; ctx.lineWidth = 3; roundRect(ctx, x + i * 18, by, w - i * 18, rh - 12, 20); ctx.stroke();
      ctx.fillStyle = cols[i % 4]; ctx.beginPath(); ctx.arc(x + i * 18 + 44, by + (rh - 12) / 2, 24, 0, Math.PI * 2); ctx.fill();
      dText(ctx, String(i + 1), x + i * 18 + 44, by + (rh - 12) / 2 - 17, 28, '#fff', 900, 'center');
      dText(ctx, String(item.label ?? ''), x + i * 18 + 88, by + 14, 28, D.ink, 900);
      dWrap(ctx, String(item.note ?? ''), x + i * 18 + 88, by + 50, w - i * 18 - 116, 23, D.gray, 600, 1);
    });
    return;
  }
  if (type === 'contrast') {
    const gap = 24, cw = (w - gap) / 2;
    items.slice(0, 2).forEach((item, i) => {
      const bx = x + i * (cw + gap);
      dCard(ctx, bx, y + 30, cw, h - 60, i === 0 ? '#FDF0EF' : '#EDF7F1');
      ctx.strokeStyle = i === 0 ? D.red : D.green; ctx.lineWidth = 4;
      roundRect(ctx, bx, y + 30, cw, h - 60, 24); ctx.stroke();
      dText(ctx, i === 0 ? '✕' : '✓', bx + cw / 2, y + 66, 54, i === 0 ? D.red : D.green, 900, 'center');
      const ty = dWrapC(ctx, String(item.label ?? ''), bx + cw / 2, y + 150, cw - 44, 32, D.ink, 900, 2, 1.15);
      dWrapC(ctx, String(item.note ?? ''), bx + cw / 2, ty + 14, cw - 44, 25, D.gray, 600, 4, 1.3);
    });
    return;
  }
  if (type === 'cycle' || type === 'network') {
    const cx = x + w / 2, cy = y + h / 2, R = Math.min(h / 2 - 78, w / 2 - 130);
    ctx.strokeStyle = D.line; ctx.lineWidth = 10;
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = D.ink; ctx.beginPath(); ctx.arc(cx, cy, 66, 0, Math.PI * 2); ctx.fill();
    dWrapC(ctx, String(visual.center ?? 'LOOP'), cx, cy - 20, 124, 25, '#fff', 900, 2, 1.1);
    items.forEach((item, i) => {
      const a = (i / items.length) * Math.PI * 2 - Math.PI / 2;
      const nx = cx + R * Math.cos(a), ny = cy + R * Math.sin(a);
      if (type === 'network') {
        ctx.strokeStyle = D.line; ctx.lineWidth = 6;
        ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(nx, ny); ctx.stroke();
      }
      ctx.fillStyle = cols[i % 4]; ctx.beginPath(); ctx.arc(nx, ny, 40, 0, Math.PI * 2); ctx.fill();
      dText(ctx, String(i + 1), nx, ny - 18, 30, '#fff', 900, 'center');
      dWrapC(ctx, String(item.label ?? ''), nx, ny + (ny > cy ? 52 : -92), 190, 24, D.ink, 900, 2, 1.1);
    });
    return;
  }
  if (type === 'scale') {
    const cx = x + w / 2;
    ctx.strokeStyle = D.ink; ctx.lineWidth = 10; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(cx, y + 70); ctx.lineTo(cx, y + h - 90); ctx.stroke();
    ctx.lineWidth = 9; ctx.beginPath(); ctx.moveTo(x + 130, y + 110); ctx.lineTo(x + w - 130, y + 110); ctx.stroke();
    ctx.fillStyle = D.red; ctx.beginPath(); ctx.arc(cx, y + 70, 17, 0, Math.PI * 2); ctx.fill();
    [x + 130, x + w - 130].forEach((px, i) => {
      ctx.strokeStyle = D.gray; ctx.lineWidth = 5;
      ctx.beginPath(); ctx.moveTo(px, y + 110); ctx.lineTo(px - 62, y + 220); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(px, y + 110); ctx.lineTo(px + 62, y + 220); ctx.stroke();
      ctx.fillStyle = i === 0 ? D.red : D.green;
      ctx.beginPath(); ctx.ellipse(px, y + 222, 78, 30, 0, 0, Math.PI); ctx.fill();
      const item = items[i];
      if (item) {
        const ty = dWrapC(ctx, String(item.label ?? ''), px, y + 282, 300, 28, i === 0 ? D.red : D.green, 900, 2, 1.12);
        dWrapC(ctx, String(item.note ?? ''), px, ty + 8, 300, 23, D.gray, 600, 3, 1.25);
      }
    });
    ctx.fillStyle = D.ink; roundRect(ctx, cx - 90, y + h - 84, 180, 20, 10); ctx.fill();
    return;
  }
  if (type === 'funnel' || type === 'layers') {
    const rh = Math.min(104, (h - 20) / Math.max(1, items.length));
    items.forEach((item, i) => {
      const frac = type === 'funnel'
        ? 1 - i * (0.52 / Math.max(1, items.length - 1))
        : 0.68 + i * (0.32 / Math.max(1, items.length - 1));
      const bw = w * frac, bx = x + (w - bw) / 2, by = y + 10 + i * rh;
      const last = i === items.length - 1;
      dCard(ctx, bx, by, bw, rh - 14, type === 'funnel' ? cols[i % 4] : last ? D.ink : '#fff');
      if (type === 'layers') { ctx.strokeStyle = cols[i % 4]; ctx.lineWidth = 4; roundRect(ctx, bx, by, bw, rh - 14, 22); ctx.stroke(); }
      const fg = type === 'funnel' || last ? '#fff' : D.ink;
      const ty = dWrapC(ctx, String(item.label ?? ''), bx + bw / 2, by + 14, bw - 40, 28, fg, 900, 1);
      dWrapC(ctx, String(item.note ?? ''), bx + bw / 2, ty + 4, bw - 40, 22,
        type === 'funnel' || last ? 'rgba(255,255,255,0.88)' : D.gray, 600, 2, 1.2);
    });
    return;
  }
  if (type === 'split') {
    let bx = x;
    items.forEach((item, i) => {
      const bw = (w * Number(item.value ?? 0)) / 100;
      ctx.fillStyle = cols[i % 4]; ctx.fillRect(bx, y + 60, Math.max(bw, 4), 110);
      if (bw > 90) dText(ctx, `${item.value}%`, bx + bw / 2, y + 96, 36, '#fff', 900, 'center');
      bx += bw;
    });
    const gap = 22, cw = (w - gap * (items.length - 1)) / Math.max(1, items.length);
    items.forEach((item, i) => box(x + i * (cw + gap), y + 220, cw, 230, item, i));
    return;
  }
  if (type === 'chart') {
    drawChart(ctx, x, y + 10, w, h - 90, {
      closes: [62, 58, 64, 55, 50, 57, 52, 60, 66, 61, 68, 72].map((v) => v * 100),
      top: 8400, bottom: 3800, resistance: 7700, support: 5000, riskLine: 4300,
      price: 7200, priceLabel: items[1]?.label ?? 'PRICE NOW', priceNote: items[1]?.note ?? '',
      scriptNote: 'example — not a signal',
    });
    dText(ctx, 'Example illustration, approximate levels — not a live signal.', x + 8, y + h - 52, 23, D.gray, 600);
    return;
  }
  // fallback: item cards row
  const gap = 20, cw = (w - gap * (items.length - 1)) / Math.max(1, items.length);
  items.forEach((item, i) => box(x + i * (cw + gap), y + 40, cw, h - 80, item, i));
}

function drawPaths(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, labels: any) {
  const sx = w / 880, sy = h / 560;
  const P = (px: number, py: number): [number, number] => [x + px * sx, y + py * sy];
  dText(ctx, labels?.chase ?? 'THE CHASE — no line', x + 8, y + 8, 30, D.red);
  ctx.strokeStyle = D.red; ctx.lineWidth = 7; ctx.setLineDash([14, 10]); ctx.lineCap = 'round';
  ctx.beginPath();
  let [ax, ay] = P(20, 190); ctx.moveTo(ax, ay);
  let [c1x, c1y] = P(220, 120); let [c2x, c2y] = P(420, 84); let [ex, ey] = P(600, 96);
  ctx.bezierCurveTo(c1x, c1y, c2x, c2y, ex, ey);
  [c1x, c1y] = P(720, 104); [c2x, c2y] = P(800, 190); [ex, ey] = P(838, 300);
  ctx.bezierCurveTo(c1x, c1y, c2x, c2y, ex, ey); ctx.stroke(); ctx.setLineDash([]);
  const [fx, fy] = P(300, 112);
  ctx.fillStyle = D.red; ctx.beginPath(); ctx.arc(fx, fy, 12, 0, Math.PI * 2); ctx.fill();
  dText(ctx, labels?.chaseNote ?? 'FOMO buys the bounce', fx, fy - 52, 24, D.gray, 600, 'center');
  const [xx, xy] = P(832, 312);
  ctx.strokeStyle = D.red; ctx.lineWidth = 9;
  ctx.beginPath(); ctx.moveTo(xx - 20, xy - 20); ctx.lineTo(xx + 20, xy + 20);
  ctx.moveTo(xx + 20, xy - 20); ctx.lineTo(xx - 20, xy + 20); ctx.stroke();
  dText(ctx, labels?.chaseEnd ?? 'praying', xx, xy + 44, 26, D.red, 800, 'center', true);
  const [, midY] = P(0, 408);
  ctx.strokeStyle = '#E1E1E5'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(x, midY); ctx.lineTo(x + w, midY); ctx.stroke();
  dText(ctx, labels?.rule ?? 'THE RULE — line holds', x + 8, midY + 22, 30, D.green);
  const [rx, ry] = P(620, 452);
  ctx.fillStyle = D.ink; ctx.fillRect(rx - 8, ry, 16, 92 * sy);
  dText(ctx, labels?.rail ?? 'RISK LINE', rx, ry - 40, 24, D.ink, 900, 'center');
  ctx.strokeStyle = D.green; ctx.lineWidth = 7;
  ctx.beginPath(); [ax, ay] = P(20, 540); ctx.moveTo(ax, ay);
  [c1x, c1y] = P(220, 500); [c2x, c2y] = P(420, 486); [ex, ey] = P(560, 512);
  ctx.bezierCurveTo(c1x, c1y, c2x, c2y, ex, ey);
  const [gx, gy] = P(604, 522); ctx.lineTo(gx, gy); ctx.stroke();
  ctx.fillStyle = D.green; ctx.beginPath(); ctx.arc(gx, gy, 12, 0, Math.PI * 2); ctx.fill();
  (labels?.ruleEnd ?? ['small loss,', 'still in the game']).forEach((n: string, i: number) => {
    const [tx, ty] = P(656, 488 + i * 36); dText(ctx, n, tx, ty, 26, D.ink, 800);
  });
}

function drawGauge(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, payload: any): number {
  const needle = Math.min(98, Math.max(2, Number(payload.needlePct ?? 50)));
  dCard(ctx, x, y, w, 190, '#FAFAF7');
  ctx.strokeStyle = D.line; ctx.lineWidth = 3; roundRect(ctx, x, y, w, 190, 28); ctx.stroke();
  const gx = x + 40, gw = w - 80, gy = y + 78;
  dText(ctx, '▼ WE ARE HERE', gx + (gw * needle) / 100, y + 22, 30, D.red, 900, 'center');
  const segs = [D.red, '#F08A4B', '#F2C94C', '#7BC47F', D.green];
  segs.forEach((c, i) => { ctx.fillStyle = c; ctx.fillRect(gx + (gw / 5) * i, gy, gw / 5, 48); });
  ['EXTREME FEAR', 'FEAR', 'NEUTRAL', 'GREED', 'EXTREME GREED'].forEach((l, i) =>
    dText(ctx, l, gx + (gw / 5) * (i + 0.5), gy + 66, 21, D.faint, 700, 'center'));
  let yy = y + 190 + 28;
  const signals: any[] = Array.isArray(payload.signals) ? payload.signals : [];
  if (signals.length) {
    const gap = 22, cw = (w - gap * (signals.length - 1)) / signals.length;
    signals.forEach((s, i) => {
      const cx0 = x + i * (cw + gap);
      dCard(ctx, cx0, yy, cw, 210);
      dWrap(ctx, String(s.value ?? ''), cx0 + 30, yy + 28, cw - 60, 42, D.ink, 900, 2, 1.1);
      dWrap(ctx, String(s.label ?? ''), cx0 + 30, yy + 118, cw - 60, 26, D.gray, 600, 3, 1.3);
    });
    yy += 238;
  }
  if (payload.caption) yy = dWrap(ctx, payload.caption, x, yy + 4, w, 26, D.faint, 600, 4) + 8;
  return yy;
}

function drawChart(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, payload: any) {
  const closes: number[] = Array.isArray(payload.closes) ? payload.closes.map(Number) : [];
  if (!closes.length) return;
  const top = Number(payload.top ?? Math.max(...closes));
  const bottom = Number(payload.bottom ?? Math.min(...closes));
  const Y = (p: number) => y + ((top - p) / (top - bottom)) * h;
  const fmt = (n: number) => `$${Math.round(n).toLocaleString('en-US')}`;
  if (payload.resistance != null) {
    ctx.fillStyle = 'rgba(230,59,50,0.08)';
    ctx.fillRect(x, Y(Number(payload.resistance) + 200), w, Y(Number(payload.resistance) - 200) - Y(Number(payload.resistance) + 200));
  }
  if (payload.support != null) {
    ctx.fillStyle = 'rgba(31,157,99,0.10)';
    ctx.fillRect(x, Y(Number(payload.support) + 300), w, Y(Number(payload.support) - 300) - Y(Number(payload.support) + 300));
  }
  const opens = [closes[0] + 150, ...closes.slice(0, -1)];
  const cw = w / closes.length, bw = cw * 0.58;
  closes.forEach((c, i) => {
    const o = opens[i], cx = x + i * cw + cw / 2, col = c >= o ? D.green : D.red;
    ctx.strokeStyle = col; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(cx, Y(Math.max(o, c) + 90)); ctx.lineTo(cx, Y(Math.min(o, c) - 90)); ctx.stroke();
    ctx.fillStyle = col;
    ctx.fillRect(cx - bw / 2, Y(Math.max(o, c)), bw, Math.max(6, Math.abs(Y(o) - Y(c))));
  });
  const level = (p: number, col: string, label: string, ly: number, align: CanvasTextAlign = 'left', dash = [10, 8]) => {
    ctx.strokeStyle = col; ctx.lineWidth = 4; ctx.setLineDash(dash);
    ctx.beginPath(); ctx.moveTo(x, Y(p)); ctx.lineTo(x + w, Y(p)); ctx.stroke(); ctx.setLineDash([]);
    dText(ctx, label, align === 'right' ? x + w - 8 : x + 8, ly, 30, col, 900, align);
  };
  if (payload.resistance != null) level(Number(payload.resistance), D.red,
    `RESISTANCE ~${fmt(Number(payload.resistance))}`, Y(Number(payload.resistance)) - 44, 'right');
  if (payload.support != null) level(Number(payload.support), D.green,
    `SUPPORT ~${fmt(Number(payload.support))}`, Y(Number(payload.support)) + 14);
  const price = Number(payload.price ?? closes[closes.length - 1]);
  ctx.fillStyle = D.ink; ctx.beginPath(); ctx.arc(x + w - 30, Y(price), 11, 0, Math.PI * 2); ctx.fill();
  dText(ctx, payload.priceLabel ?? fmt(price), x + w - 30, Y(price) - 96, 32, D.ink, 900, 'right');
  if (payload.priceNote) dText(ctx, payload.priceNote, x + w - 30, Y(price) - 56, 23, D.gray, 600, 'right');
  if (payload.riskLine != null) {
    level(Number(payload.riskLine), D.ink,
      `YOUR RISK LINE (STOP) ~${fmt(Number(payload.riskLine))}`, Y(Number(payload.riskLine)) + 14, 'left', [2, 10]);
    if (payload.scriptNote) dText(ctx, payload.scriptNote, x + w - 8, Y(Number(payload.riskLine)) - 44, 28, D.red, 800, 'right', true);
  }
}

export async function drawDeckSlide(
  canvas: HTMLCanvasElement, slide: ExplainerSlide, index: number, total: number,
  opts: { size: CarouselSize; referralCode?: string | null },
) {
  const [W, H] = SIZE[opts.size];
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  await document.fonts?.load?.(`800 80px Inter`).catch(() => {});
  const logo = await loadLogo();
  const pad = 72, maxW = W - pad * 2, p = slide.payload ?? {};
  ctx.fillStyle = D.bg; ctx.fillRect(0, 0, W, H);
  const footerY = H - 78;
  const footer = () => {
    dText(ctx, slide.disclaimer ?? 'Not financial advice. Trading involves risk.', pad, footerY, 24, D.faint, 500);
    dText(ctx, `${String(index + 1).padStart(2, '0')} / ${String(total).padStart(2, '0')}`,
      W - pad, footerY, 24, D.faint, 600, 'right');
  };

  if (slide.type === 'cover' || slide.type === 'scripture-cta') {
    let y = H * 0.14;
    dText(ctx, (slide.kicker ?? '').toUpperCase(), W / 2, y, 27, D.ink, 700, 'center'); y += 90;
    const head = fit(ctx, slide.heading, 900, slide.type === 'cover' ? 104 : 62, 44, maxW, 5);
    ctx.font = `900 ${head.size}px ${SANS}`; ctx.fillStyle = D.ink; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    for (const line of head.lines) { ctx.fillText(line, W / 2, y); y += head.size * 1.08; }
    ctx.textAlign = 'left'; y += 36;
    if (p.reference) { dText(ctx, String(p.reference).toUpperCase(), W / 2, y, 32, D.red, 800, 'center'); y += 70; }
    // centered body
    const bf = fit(ctx, slide.body, 500, 40, 30, maxW - 60, 5);
    ctx.font = `500 ${bf.size}px ${SANS}`; ctx.fillStyle = '#3a3d40'; ctx.textAlign = 'center';
    for (const line of bf.lines) { ctx.fillText(line, W / 2, y); y += bf.size * 1.4; }
    ctx.textAlign = 'left';
    if (logo) ctx.drawImage(logo, W / 2 - 190, H - 430, 380, 380);
    if (p.cta) {
      ctx.font = `800 34px ${SANS}`;
      const cw = ctx.measureText(String(p.cta)).width + 72;
      roundRect(ctx, W / 2 - cw / 2, H - 240, cw, 84, 42); ctx.fillStyle = D.ink; ctx.fill();
      dText(ctx, String(p.cta), W / 2, H - 240 + 24, 34, '#fff', 800, 'center');
    }
    footer(); return;
  }

  // Header: real logo + kicker.
  if (logo) ctx.drawImage(logo, pad, 52, 150, 150);
  dText(ctx, (slide.kicker ?? '').toUpperCase(), W - pad, 92, 23, D.ink, 700, 'right');
  let y = 238;
  const head = fit(ctx, slide.heading, 900, 82, 48, maxW, 3);
  ctx.font = `900 ${head.size}px ${SANS}`; ctx.fillStyle = D.ink; ctx.textBaseline = 'top';
  for (const line of head.lines) { ctx.fillText(line, pad, y); y += head.size * 1.05; }
  y += 26;
  const bodyFirst = slide.type === 'word' || slide.type === 'stat-cards' ||
    (slide.type === 'concept-diagram' && p.variant === 'dials');
  if (bodyFirst && slide.body) y = dWrap(ctx, slide.body, pad, y, maxW, 38, '#33373b', 500, 5) + 18;

  if (slide.type === 'word') {
    if (p.cardTitle) {
      dCard(ctx, pad, y + 10, maxW, 230);
      dWrap(ctx, p.cardTitle, pad + 44, y + 44, maxW - 88, 42, D.ink, 800, 2, 1.2);
      if (p.cardBody) dWrap(ctx, p.cardBody, pad + 44, y + 140, maxW - 88, 30, D.gray, 500, 2, 1.3);
    }
  } else if (slide.type === 'concept-diagram' && p.variant === 'dials') {
    drawDials(ctx, pad, y, maxW, p);
  } else if (slide.type === 'concept-diagram') {
    const vh = Math.min(520, footerY - y - 260);
    dCard(ctx, pad, y, maxW, vh + 30, '#FAFAF7');
    ctx.strokeStyle = D.line; ctx.lineWidth = 3; roundRect(ctx, pad, y, maxW, vh + 30, 28); ctx.stroke();
    if (p.variant === 'lesson-visual' && p.visual) drawLessonVisual(ctx, pad + 30, y + 16, maxW - 60, vh, p.visual);
    else if (p.variant === 'guardrail') drawGuardrail(ctx, pad + 30, y + 16, maxW - 60, vh, p.labels ?? {});
    else drawPaths(ctx, pad + 30, y + 16, maxW - 60, vh, p.labels ?? {});
    y += vh + 58;
    if (p.caption) y = dWrap(ctx, p.caption, pad, y, maxW, 26, D.faint, 600, 3) + 14;
    if (slide.body) y = dWrap(ctx, slide.body, pad, y, maxW, 38, '#33373b', 500, 4) + 14;
    if (p.lockTitle) {
      dCard(ctx, pad, y, maxW, 118, D.ink);
      dText(ctx, p.lockTitle, pad + 36, y + 24, 34, '#fff', 900);
      dWrap(ctx, p.lockBody ?? '', pad + 36, y + 68, maxW - 72, 27, '#c9ccd1', 600, 1);
      y += 142;
      if (p.closing) y = dWrap(ctx, p.closing, pad, y + 4, maxW, 32, '#33373b', 500, 2) + 10;
    }
    if (p.cardTitle) {
      dCard(ctx, pad, y, maxW, 190);
      dWrap(ctx, p.cardTitle, pad + 44, y + 34, maxW - 88, 40, D.ink, 800, 2, 1.2);
      if (p.cardBody) dWrap(ctx, p.cardBody, pad + 44, y + 122, maxW - 88, 29, D.gray, 500, 2, 1.3);
    }
  } else if (slide.type === 'stat-cards') {
    const stats: any[] = Array.isArray(p.stats) ? p.stats : [];
    const gap = 22, cw = (maxW - gap * (stats.length - 1)) / Math.max(1, stats.length);
    stats.forEach((s, i) => {
      const cx0 = pad + i * (cw + gap);
      dCard(ctx, cx0, y, cw, 240);
      dWrap(ctx, String(s.value ?? ''), cx0 + 36, y + 40, cw - 72, 62, D.ink, 900, 1, 1.05);
      dWrap(ctx, String(s.label ?? ''), cx0 + 36, y + 128, cw - 72, 28, D.gray, 600, 3, 1.3);
    });
    y += 280;
    if (p.cardTitle) {
      dCard(ctx, pad, y, maxW, 170);
      dWrap(ctx, p.cardTitle, pad + 44, y + 40, maxW - 88, 40, D.ink, 800, 3, 1.25);
    }
  } else if (slide.type === 'sentiment-gauge') {
    y = drawGauge(ctx, pad, y, maxW, p);
    if (slide.body) dWrap(ctx, slide.body, pad, y + 10, maxW, 38, '#33373b', 500, 5);
  } else if (slide.type === 'chart-levels') {
    const vh = Math.min(500, footerY - y - 300);
    dCard(ctx, pad, y, maxW, vh + 30, '#FAFAF7');
    ctx.strokeStyle = D.line; ctx.lineWidth = 3; roundRect(ctx, pad, y, maxW, vh + 30, 28); ctx.stroke();
    drawChart(ctx, pad + 30, y + 16, maxW - 60, vh, p);
    y += vh + 58;
    if (p.caption) y = dWrap(ctx, p.caption, pad, y, maxW, 26, D.faint, 600, 4) + 14;
    if (slide.body) dWrap(ctx, slide.body, pad, y, maxW, 38, '#33373b', 500, 4);
  }
  footer();
}

export function ExplainerCarousel({ title, slides, eyebrow = 'Explainer', referralCode }: {
  title: string; slides: ExplainerSlide[]; eyebrow?: string; referralCode?: string | null;
}) {
  const [size, setSize] = useState<CarouselSize>('4:5');
  const [busy, setBusy] = useState(false);
  const isDeck = !!slides[0]?.type;
  // Make-a-carousel: locked educational style, subject diagram on
  // EVERY slide (ensureSlideVisual backfills any slide that arrived
  // without one — no text-only card can render or export).
  const all: ExplainerSlide[] = isDeck
    ? slides
    : slides.map((s, i) => {
        const visual = ensureSlideVisual(s, title, i, slides.length).visual;
        return {
          heading: s.heading, body: s.body, visual,
          type: 'concept-diagram', kicker: eyebrow,
          payload: { variant: 'lesson-visual', visual, caption: visual.caption },
          disclaimer: 'Not financial advice. Trading involves risk.',
        };
      });
  const refs = useRef<(HTMLCanvasElement | null)[]>([]);

  useEffect(() => {
    all.forEach((s, i) => { const c = refs.current[i]; if (!c) return;
      if (s.type) drawDeckSlide(c, s, i, all.length, { size, referralCode });
      else drawSlide(c, s, i, all.length, { size, eyebrow, referralCode }); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [title, slides, size, eyebrow, referralCode]);

  const fileName = (i: number) => `vedd-${title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40)}-${i + 1}.png`;
  const download = async (i: number) => {
    const c = refs.current[i]; if (!c) return;
    const url = URL.createObjectURL(await toBlob(c));
    const a = document.createElement('a'); a.href = url; a.download = fileName(i); a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };
  const downloadAll = async () => { setBusy(true); try { for (let i = 0; i < all.length; i++) { await download(i); await new Promise((r) => setTimeout(r, 350)); } } finally { setBusy(false); } };
  const files = async () => Promise.all(all.map(async (_, i) => new File([await toBlob(refs.current[i]!)], fileName(i), { type: 'image/png' })));
  const canShareFiles = typeof navigator !== 'undefined' && !!navigator.canShare;
  const share = async () => {
    setBusy(true);
    try {
      const f = await files();
      if (navigator.canShare?.({ files: f })) await navigator.share({ files: f, title });
      else await downloadAll();
    } catch { /* user cancelled */ } finally { setBusy(false); }
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {(['4:5', '1:1'] as const).map((s) => (
          <button key={s} onClick={() => setSize(s)} className="px-3 py-1.5 rounded-lg text-xs font-bold"
            style={{ background: size === s ? 'rgba(245,196,81,.18)' : 'rgba(255,255,255,.05)', border: `1px solid ${size === s ? 'rgba(245,196,81,.5)' : 'rgba(255,255,255,.1)'}`, color: size === s ? C.gold : '#9ca3af' }}>
            {s === '4:5' ? 'Portrait 4:5 · Instagram/Facebook' : 'Square 1:1 · LinkedIn/X'}
          </button>
        ))}
      </div>
      <div className="flex gap-3 overflow-x-auto pb-2 snap-x">
        {all.map((_, i) => (
          <div key={i} className="flex-shrink-0 snap-start space-y-1.5" style={{ width: 240 }}>
            <canvas ref={(el) => { refs.current[i] = el; }} className="w-full rounded-xl border border-white/10" />
            <button onClick={() => download(i)} className="w-full text-[11px] font-bold py-1.5 rounded-lg flex items-center justify-center gap-1"
              style={{ background: 'rgba(255,255,255,.05)', color: '#d1d5db', border: '1px solid rgba(255,255,255,.1)' }}>
              <Download className="w-3 h-3" /> Slide {i + 1}
            </button>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        {canShareFiles && (
          <button onClick={share} disabled={busy} className="px-4 py-2 rounded-xl text-sm font-bold flex items-center gap-2" style={{ background: C.red, color: '#fff' }}>
            <Share2 className="w-4 h-4" /> {busy ? 'Preparing…' : 'Share all slides'}
          </button>
        )}
        <button onClick={downloadAll} disabled={busy} className="px-4 py-2 rounded-xl text-sm font-bold flex items-center gap-2"
          style={{ background: 'rgba(245,196,81,.15)', color: C.gold, border: '1px solid rgba(245,196,81,.4)' }}>
          <Download className="w-4 h-4" /> {busy ? 'Saving…' : `Save all ${all.length} slides`}
        </button>
      </div>
    </div>
  );
}
