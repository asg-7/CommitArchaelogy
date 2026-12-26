"use client";

import { useEffect, useRef } from "react";

interface StrataBand {
  label: string;
  density: number; // 0..1 normalized real commit density
}

interface ParallaxStrataProps {
  bands: StrataBand[];
  caption?: string;
}

/**
 * M-03 Controlled parallax: 2-layer real commit-density hairline strata.
 * Speed differential capped at <= 6%; transform-only; static under prefers-reduced-motion.
 */
export function ParallaxStrata({ bands, caption }: ParallaxStrataProps) {
  const layerARef = useRef<HTMLDivElement | null>(null);
  const layerBRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    let rafId = 0;
    const onScroll = () => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(() => {
        const y = window.scrollY;
        // Max 6% differential between layers
        const shiftA = Math.min(24, y * 0.025);
        const shiftB = Math.min(36, y * 0.055);
        if (layerARef.current) {
          layerARef.current.style.transform = `translate3d(0, ${shiftA.toFixed(2)}px, 0)`;
        }
        if (layerBRef.current) {
          layerBRef.current.style.transform = `translate3d(0, ${shiftB.toFixed(2)}px, 0)`;
        }
        rafId = 0;
      });
    };

    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, []);

  const half = Math.ceil(bands.length / 2);
  const layerA = bands.slice(0, half);
  const layerB = bands.slice(half);

  return (
    <div
      aria-hidden="true"
      style={{
        position: "absolute",
        inset: 0,
        overflow: "hidden",
        pointerEvents: "none",
        zIndex: 0,
      }}
    >
      <div
        ref={layerARef}
        style={{
          position: "absolute",
          inset: "0 0 auto 0",
          display: "grid",
          gap: "22px",
          paddingTop: "48px",
          opacity: 0.35,
        }}
      >
        {layerA.slice(0, 3).map((b, i) => (
          <div
            key={`${b.label}-${i}`}
            style={{
              height: "1px",
              width: "100%",
              background: `radial-gradient(ellipse at 35% 50%, rgba(212, 154, 58, ${0.15 + b.density * 0.5}) 0%, rgba(212, 154, 58, 0.08) 45%, transparent 76%)`,
            }}
          />
        ))}
      </div>
      <div
        ref={layerBRef}
        style={{
          position: "absolute",
          inset: "auto 0 12px 0",
          display: "grid",
          gap: "18px",
          opacity: 0.28,
        }}
      >
        {layerB.slice(0, 3).map((b, i) => (
          <div
            key={`${b.label}-b-${i}`}
            style={{
              height: "1px",
              width: "100%",
              background: `radial-gradient(ellipse at 65% 50%, rgba(111, 184, 164, ${0.1 + b.density * 0.38}) 0%, rgba(111, 184, 164, 0.08) 42%, transparent 76%)`,
            }}
          />
        ))}
        {caption ? (
          <span
            className="mono"
            style={{
              fontSize: "0.7rem",
              color: "var(--silt)",
              paddingLeft: "clamp(16px, 4vw, 48px)",
            }}
          >
            {caption}
          </span>
        ) : null}
      </div>
    </div>
  );
}
