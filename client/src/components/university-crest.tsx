/* VEDD University crest — designed SVG (exact text, no AI-generated text).
   Gold shield, crown, banner, and THREE gold lions in the middle
   (Chris, Dec 15, 2026) drawn as old medieval heraldic lions passant —
   side profile, spiked mane, raised foreleg, curled tufted tail —
   one crown lion up top, two guard lions below: learn, practice, teach. */

import { useId } from "react";

const LION_PATH =
  "M14 6 L20 12 L13 15 C10 22 14 30 22 33 L34 28 C46 23 62 23 72 28 " +
  "L76 18 L80 26 L86 16 L88 25 L96 18 L94 27 L103 24 L97 31 L105 33 " +
  "L97 37 L103 42 L94 42 C93 47 88 50 83 48 L90 58 L98 56 L99 62 " +
  "L86 64 L76 50 C66 54 54 54 45 51 L44 66 L52 67 L51 72 L37 72 " +
  "L36 50 C28 47 22 41 21 34 C13 30 9 20 12 12 Z";

function Lion({ x, y, s = 1, gold }: { x: number; y: number; s?: number; gold: string }) {
  // Medieval heraldic lion passant, all gold with dark-cut detail lines.
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      <path d={LION_PATH} fill={gold} stroke="#8a6410" strokeWidth="1.1" strokeLinejoin="round" />
      {/* eye + jaw */}
      <circle cx="90" cy="33" r="1.8" fill="#241a04" />
      <path d="M94 42 L88 40" stroke="#8a6410" strokeWidth="1.2" strokeLinecap="round" />
      {/* mane cuts */}
      <path d="M80 30 L84 38 M86 28 L88 37" stroke="#8a6410" strokeWidth="1.1" strokeLinecap="round" />
      {/* shoulder + haunch lines, second hind leg */}
      <path d="M72 34 C70 40 70 45 72 50 M38 36 C36 41 36 46 37 50" stroke="#8a6410" strokeWidth="1.1" fill="none" strokeLinecap="round" />
      <path d="M46 52 L50 64 L57 64" stroke="#8a6410" strokeWidth="2.4" fill="none" strokeLinecap="round" />
    </g>
  );
}

export function UniversityCrest({ size = 120, className = "" }: { size?: number; className?: string }) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const gold = `url(#vu-gold-${uid})`;
  const field = `url(#vu-field-${uid})`;
  return (
    <svg
      width={size}
      height={size * 1.18}
      viewBox="0 0 200 236"
      className={className}
      role="img"
      aria-label="VEDD University gold crest with three medieval heraldic gold lions"
    >
      <defs>
        <linearGradient id={`vu-gold-${uid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#f7d774" />
          <stop offset="55%" stopColor="#d9a521" />
          <stop offset="100%" stopColor="#9a6f12" />
        </linearGradient>
        <linearGradient id={`vu-field-${uid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#1a1408" />
          <stop offset="100%" stopColor="#070604" />
        </linearGradient>
      </defs>
      {/* shield */}
      <path d="M100 6 L182 30 V112 C182 168 146 206 100 230 C54 206 18 168 18 112 V30 Z" fill={gold} />
      <path d="M100 16 L172 37 V112 C172 161 140 195 100 218 C60 195 28 161 28 112 V37 Z" fill={field} stroke="#f7d774" strokeWidth="1.6" />
      {/* crown */}
      <path d="M76 44 L86 30 L96 42 L100 27 L104 42 L114 30 L124 44 L120 52 H80 Z" fill={gold} stroke="#8a6410" strokeWidth="1.2" />
      {/* three medieval gold lions in the middle */}
      <Lion x={42} y={52} s={0.95} gold={gold} />
      <Lion x={30} y={124} s={0.62} gold={gold} />
      <Lion x={102} y={124} s={0.62} gold={gold} />
      {/* open book */}
      <path d="M100 182 C88 174 70 172 56 176 V193 C70 189 88 191 100 199 C112 191 130 189 144 193 V176 C130 172 112 174 100 182 Z" fill="#f5cf6b" stroke="#8a6410" strokeWidth="1.4" />
      <path d="M100 182 V199" stroke="#8a6410" strokeWidth="1.4" />
      {/* banner */}
      <path d="M40 204 H160 L152 218 H48 Z" fill={gold} />
      <text x="100" y="214.5" textAnchor="middle" fontFamily="Georgia, serif" fontWeight="bold" fontSize="8" letterSpacing="0.8" fill="#241a04">
        LEARN · TEACH · LEAD
      </text>
    </svg>
  );
}

/** Small crest icon for menu shortcuts (header dropdown, mobile tiles). */
export function UniversityCrestIcon({ className = "", style }: { className?: string; style?: React.CSSProperties }) {
  return (
    <span className={`inline-flex items-center justify-center ${className}`} style={style} aria-hidden="true">
      <UniversityCrest size={18} />
    </span>
  );
}
