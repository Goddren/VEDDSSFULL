/* The working brain (Dec 4, 2026) — the Cams Center's Brain panel mark
   and the share button's identity. An SVG brain outline (the lucide Brain
   paths, ISC — the same icon family the app already ships) with a node
   network inside that lights up in sequence. The TEMPO is data, not
   decoration: callers pass tempo="fast" only when the payload shows
   recent brain activity (lesson blocks / verdicts), "idle" otherwise —
   the mark slows down when the brain is actually quiet. All motion is
   CSS (index.css, "Cams Center pop pass" block) and flattens under
   prefers-reduced-motion. */

const NODES: { x: number; y: number }[] = [
  { x: 8.2, y: 7.5 },
  { x: 15.8, y: 7.5 },
  { x: 12, y: 10.5 },
  { x: 7, y: 12.5 },
  { x: 17, y: 12.5 },
  { x: 9.5, y: 16 },
  { x: 14.5, y: 16 },
];
const LINKS: [number, number][] = [
  [0, 2], [1, 2], [2, 3], [2, 4], [3, 5], [4, 6], [5, 6], [0, 3], [1, 4],
];

export default function BrainMark({
  size = 24,
  tempo = "idle",
  className = "",
}: {
  size?: number;
  tempo?: "fast" | "idle";
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={`brain-mark brain-tempo-${tempo} shrink-0 ${className}`}
    >
      <path d="M12 5a3 3 0 1 0-5.997.125 4 4 0 0 0-2.526 5.77 4 4 0 0 0 .556 6.588A4 4 0 1 0 12 18Z" />
      <path d="M12 5a3 3 0 1 1 5.997.125 4 4 0 0 1 2.526 5.77 4 4 0 0 1-.556 6.588A4 4 0 1 1 12 18Z" />
      <path d="M15 13a4.5 4.5 0 0 1-3-4 4.5 4.5 0 0 1-3 4" />
      {LINKS.map(([a, b], i) => (
        <line
          key={i}
          x1={NODES[a].x} y1={NODES[a].y} x2={NODES[b].x} y2={NODES[b].y}
          strokeWidth="0.7"
          className="brain-link"
          style={{ animationDelay: `${i * 0.18}s` }}
        />
      ))}
      {NODES.map((n, i) => (
        <circle
          key={i}
          cx={n.x} cy={n.y} r="1.15"
          fill="currentColor"
          stroke="none"
          className="brain-node"
          style={{ animationDelay: `${i * 0.32}s` }}
        />
      ))}
    </svg>
  );
}
