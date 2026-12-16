/* VEDD University crest — designed SVG (exact text, no AI-generated text).
   Gold shield, THREE gold lions in the middle (Chris, Dec 15, 2026):
   one crown lion up top, two guard lions below — learn, practice, teach. */

function Lion({ x, y, s = 1 }: { x: number; y: number; s?: number }) {
  // Stylized lion head: rayed mane, ears, face, muzzle — all gold tones.
  const rays = Array.from({ length: 12 }, (_, i) => (i * 30 * Math.PI) / 180);
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      {rays.map((a, i) => (
        <path
          key={i}
          d={`M ${Math.cos(a) * 13} ${Math.sin(a) * 13} L ${Math.cos(a + 0.16) * 21} ${Math.sin(a + 0.16) * 21} L ${Math.cos(a + 0.32) * 13} ${Math.sin(a + 0.32) * 13} Z`}
          fill="#c9971f"
        />
      ))}
      <circle r="15.5" fill="#e8b73a" stroke="#8a6410" strokeWidth="1.4" />
      <circle cx="-10" cy="-11" r="4" fill="#e8b73a" stroke="#8a6410" strokeWidth="1.2" />
      <circle cx="10" cy="-11" r="4" fill="#e8b73a" stroke="#8a6410" strokeWidth="1.2" />
      <ellipse cy="1" rx="10.5" ry="11" fill="#f5cf6b" />
      <circle cx="-4" cy="-2.5" r="1.7" fill="#3a2a05" />
      <circle cx="4" cy="-2.5" r="1.7" fill="#3a2a05" />
      <path d="M -6 -6.5 Q -4 -8 -2 -6.5 M 2 -6.5 Q 4 -8 6 -6.5" stroke="#8a6410" strokeWidth="1.3" fill="none" strokeLinecap="round" />
      <ellipse cy="5.5" rx="5.5" ry="4.2" fill="#fbe3a1" />
      <path d="M -2.4 3.4 L 2.4 3.4 L 0 6 Z" fill="#8a6410" />
      <path d="M 0 6 L 0 8 M 0 8 Q -2.6 10 -4.4 8.4 M 0 8 Q 2.6 10 4.4 8.4" stroke="#8a6410" strokeWidth="1.2" fill="none" strokeLinecap="round" />
    </g>
  );
}

export function UniversityCrest({ size = 120, className = "" }: { size?: number; className?: string }) {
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
        <linearGradient id="vu-gold" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#f7d774" />
          <stop offset="55%" stopColor="#d9a521" />
          <stop offset="100%" stopColor="#9a6f12" />
        </linearGradient>
        <linearGradient id="vu-field" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#1a1408" />
          <stop offset="100%" stopColor="#070604" />
        </linearGradient>
      </defs>
      {/* shield */}
      <path d="M100 6 L182 30 V112 C182 168 146 206 100 230 C54 206 18 168 18 112 V30 Z" fill="url(#vu-gold)" />
      <path d="M100 16 L172 37 V112 C172 161 140 195 100 218 C60 195 28 161 28 112 V37 Z" fill="url(#vu-field)" stroke="#f7d774" strokeWidth="1.6" />
      {/* crown */}
      <path d="M76 44 L86 30 L96 42 L100 27 L104 42 L114 30 L124 44 L120 52 H80 Z" fill="url(#vu-gold)" stroke="#8a6410" strokeWidth="1.2" />
      {/* three gold lions in the middle */}
      <Lion x={100} y={88} s={1.15} />
      <Lion x={63} y={140} s={0.92} />
      <Lion x={137} y={140} s={0.92} />
      {/* open book */}
      <path d="M100 178 C88 170 70 168 56 172 V190 C70 186 88 188 100 196 C112 188 130 186 144 190 V172 C130 168 112 170 100 178 Z" fill="#f5cf6b" stroke="#8a6410" strokeWidth="1.4" />
      <path d="M100 178 V196" stroke="#8a6410" strokeWidth="1.4" />
      {/* banner */}
      <path d="M40 202 H160 L152 216 H48 Z" fill="url(#vu-gold)" />
      <text x="100" y="212.5" textAnchor="middle" fontFamily="Georgia, serif" fontWeight="bold" fontSize="10.5" letterSpacing="2.5" fill="#241a04">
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
