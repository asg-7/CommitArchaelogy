"use client";

import type { ButtonHTMLAttributes, ReactNode } from "react";
import { useEffect, useRef, useState } from "react";

interface MagneticButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  children: ReactNode;
  variant?: "primary" | "secondary";
  cursorLabel?: string;
}

/**
 * M-02 Magnetic button: 80px pull radius, max 8px displacement on the label layer only.
 * The real hit area never moves. Disabled on coarse pointers, keyboard focus, and reduced motion.
 */
export function MagneticButton({
  children,
  variant = "primary",
  cursorLabel,
  className = "",
  disabled,
  ...rest
}: MagneticButtonProps) {
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const [offset, setOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [allowMagnet, setAllowMagnet] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const coarse = window.matchMedia("(pointer: coarse)").matches;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    setAllowMagnet(!coarse && !reduced);
  }, []);

  const handlePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!allowMagnet || disabled || !btnRef.current) return;
    if (document.activeElement === btnRef.current) return;
    const rect = btnRef.current.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const dx = e.clientX - cx;
    const dy = e.clientY - cy;
    const dist = Math.hypot(dx, dy);
    if (dist > 80) {
      setOffset({ x: 0, y: 0 });
      return;
    }
    const maxShift = 8;
    const scale = Math.min(1, (80 - dist) / 80 + 0.35);
    const nx = Math.max(-maxShift, Math.min(maxShift, (dx / (rect.width / 2)) * maxShift * scale));
    const ny = Math.max(-maxShift, Math.min(maxShift, (dy / (rect.height / 2)) * maxShift * scale));
    setOffset({ x: nx, y: ny });
  };

  const reset = () => setOffset({ x: 0, y: 0 });

  return (
    <button
      ref={btnRef}
      disabled={disabled}
      onPointerMove={handlePointerMove}
      onPointerLeave={reset}
      onFocus={reset}
      data-cursor={cursorLabel}
      className={`ca-btn ${variant === "primary" ? "ca-btn-primary" : "ca-btn-secondary"} ${className}`}
      {...rest}
    >
      <span
        style={{
          display: "inline-flex",
          alignItems: "center",
          gap: "8px",
          transform: `translate3d(${offset.x.toFixed(2)}px, ${offset.y.toFixed(2)}px, 0)`,
          transition: offset.x === 0 && offset.y === 0 ? "transform 240ms var(--ease-out)" : "none",
        }}
      >
        {children}
      </span>
    </button>
  );
}
