"use client";

import type { ReactNode } from "react";
import { Children, useEffect, useRef, useState } from "react";

interface StaggerRevealProps {
  children: ReactNode;
  stepMs?: number;
}

/**
 * M-04 Staggered scroll: reveals up to 8 items sequentially (40-60ms apart), once only.
 * Visible at rest without JS (hidden initial state gated under html.js).
 */
export function StaggerReveal({ children, stepMs = 50 }: StaggerRevealProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [revealed, setRevealed] = useState(false);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      setRevealed(true);
      return;
    }
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setRevealed(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setRevealed(true);
          observer.disconnect();
        }
      },
      { threshold: 0.12 }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const items = Children.toArray(children);
  return (
    <div ref={containerRef}>
      {items.map((child, idx) => {
        const cappedIdx = Math.min(idx, 7);
        return (
          <div
            key={idx}
            className="ca-reveal-item"
            data-revealed={revealed ? "true" : "false"}
            style={{
              transitionDelay: revealed ? `${cappedIdx * stepMs}ms` : "0ms",
            }}
          >
            {child}
          </div>
        );
      })}
    </div>
  );
}
