/* VEDD University crest — clean old family-crest badge style (Chris,
   Dec 15, 2026): cream full-fit shield, double gold border + inner gold
   border around the center, motto ring outside it, VEDD UNIVERSITY across the top, VOUS ETES down the left
   inside, DES at the bottom right close to DIEUX up the right inside, TWO gold lions passant guardant (red tongues) + open book
   in the center.
   Artwork: /university-crest.png (transparent shield crop); small menu
   icon uses /university-crest-shield.png. */

export function UniversityCrest({ size = 120, className = "" }: { size?: number; className?: string }) {
  return (
    <img
      src="/university-crest.png"
      alt="VEDD University crest — cream shield, two gold lions, open book, Vous Etes Des Dieux"
      width={size}
      height={Math.round(size * 1.166)}
      className={className}
      style={{ width: size, height: "auto" }}
      loading="eager"
    />
  );
}

/** Small crest icon for menu shortcuts (header dropdown, mobile tiles). */
export function UniversityCrestIcon({ className = "", style }: { className?: string; style?: React.CSSProperties }) {
  return (
    <span className={`inline-flex items-center justify-center ${className}`} style={style} aria-hidden="true">
      <img src="/university-crest-shield.png" alt="" width={18} height={21} style={{ width: 18, height: "auto" }} />
    </span>
  );
}
