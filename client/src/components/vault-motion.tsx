import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { useLocation } from "wouter";

/* Vault motion kit (Dec 4, 2026) — the shared transition pieces for
   Vault Home v3. CSS does the moving (client/src/index.css, the
   "Vault Home v3 transitions" block); these components only decide
   WHEN. Everything honors prefers-reduced-motion, and Vault Home can
   switch the whole kit off via the VAULT_TRANSITIONS kill switch
   (data-transitions="off" on the page root + the `disabled` props).
   No animation library, no layout shift: number slots are fixed-size
   (tabular-nums) and reveals animate transform/opacity only. */

export function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState<boolean>(
    () => typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
  );
  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onChange = () => setReduced(mq.matches);
    mq.addEventListener?.("change", onChange);
    return () => mq.removeEventListener?.("change", onChange);
  }, []);
  return reduced;
}

/** Fire-once "is this on screen yet" for a section. */
export function useInView<T extends HTMLElement>(rootMargin = "0px 0px -8% 0px"): [RefObject<T>, boolean] {
  const ref = useRef<T | null>(null) as RefObject<T>;
  const [inView, setInView] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (typeof IntersectionObserver === "undefined") { setInView(true); return; }
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setInView(true);
          obs.disconnect();
        }
      },
      { rootMargin, threshold: 0.12 }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [rootMargin]);
  return [ref, inView];
}

/** Page-to-page transition: a fade + slight rise whenever the route
 *  changes. One shared wrapper — Vault Home and /join use it today;
 *  other Vault surfaces adopt it by wrapping their root. */
export function PageTransition({ children, disabled }: { children: ReactNode; disabled?: boolean }) {
  const [location] = useLocation();
  const reduced = usePrefersReducedMotion();
  if (disabled || reduced) return <>{children}</>;
  return (
    <div key={location} className="page-transition">
      {children}
    </div>
  );
}

export type RevealVariant = "fade-rise" | "slide" | "stagger" | "pop";

/** Section-to-section transition: each Vault Home section gets its OWN
 *  entrance (variant), triggered once when it scrolls into view.
 *  `defer` additionally holds the children back until the section is
 *  near the viewport — the below-fold lazy render. */
export function RevealSection({
  variant = "fade-rise",
  children,
  className = "",
  defer = false,
  disabled = false,
}: {
  variant?: RevealVariant;
  children: ReactNode;
  className?: string;
  defer?: boolean;
  disabled?: boolean;
}) {
  const [ref, inView] = useInView<HTMLDivElement>("0px 0px -4% 0px");
  const reduced = usePrefersReducedMotion();
  const off = disabled || reduced;
  const show = !defer || inView;
  return (
    <div
      ref={ref}
      className={`${off ? "" : `vault-reveal vault-reveal-${variant}`} ${inView || off ? "is-in" : ""} ${className}`}
    >
      {show ? children : null}
    </div>
  );
}

/** Animated counter: eases from the previous value to the target when
 *  `active` (usually = the section is in view). Jumps straight to the
 *  value under reduced motion or when disabled. Returns a float —
 *  format at render. */
export function useCountUp(target: number, active: boolean, duration = 900): number {
  const reduced = usePrefersReducedMotion();
  const [value, setValue] = useState(0);
  const fromRef = useRef(0);
  const rafRef = useRef<number>(0);

  useEffect(() => {
    if (!active) return;
    if (reduced) {
      fromRef.current = target;
      setValue(target);
      return;
    }
    const from = fromRef.current;
    if (from === target) { setValue(target); return; }
    const start = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      const current = from + (target - from) * eased;
      setValue(current);
      if (t < 1) {
        rafRef.current = requestAnimationFrame(tick);
      } else {
        fromRef.current = target;
      }
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafRef.current);
  }, [target, active, reduced, duration]);

  return value;
}
