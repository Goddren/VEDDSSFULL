/* VEDD University crest — gold shield, crown, banner, and THREE gold lions
   stacked in the middle (Chris, Dec 15, 2026). The lions are Chris's own
   lion: gold lion passant guardant, front-facing mane/head, red tongue out,
   one foreleg raised, the other extended forward, curled tail over the back
   with tuft, gold fill with darker gold outline — cropped clean from his
   image to /university-lion.png (transparent) and stacked learn/practice/teach. */

import { useId } from "react";

function Lion({ x, y, w }: { x: number; y: number; w: number }) {
  // Chris's lion (640x309 source, ~2.07:1), scaled to width w.
  return <image href="/university-lion.png" x={x} y={y} width={w} height={w * 0.483} />;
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
      aria-label="VEDD University gold crest with three gold lions"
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
      {/* three of Chris's gold lions, stacked in the middle */}
      <Lion x={42} y={56} w={116} />
      <Lion x={42} y={97} w={116} />
      <Lion x={42} y={138} w={116} />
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
