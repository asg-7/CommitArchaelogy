"use client";

import { useEffect, useRef, useState } from "react";

type CursorState = "hidden" | "idle" | "labelled" | "pressed";

/**
 * M-01 Context Cursor: passive pointer follower (0.15 lerp) over enabled regions.
 * Hidden on coarse/touch pointers and over `data-cursor-ignore` elements (inputs, source, tree).
 */
export function ContextCursor() {
  const followerRef = useRef<HTMLDivElement | null>(null);
  const [state, setState] = useState<CursorState>("hidden");
  const [label, setLabel] = useState<string>("");
  const [enabled, setEnabled] = useState<boolean>(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const coarse = window.matchMedia("(pointer: coarse)").matches;
    if (coarse) {
      setEnabled(false);
      return;
    }
    setEnabled(true);

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const lerp = reducedMotion ? 1 : 0.15;

    let targetX = -100;
    let targetY = -100;
    let curX = -100;
    let curY = -100;
    let rafId = 0;
    let running = false;

    const tick = () => {
      curX += (targetX - curX) * lerp;
      curY += (targetY - curY) * lerp;
      if (followerRef.current) {
        followerRef.current.style.transform = `translate3d(${curX}px, ${curY}px, 0)`;
      }
      if (Math.abs(targetX - curX) > 0.25 || Math.abs(targetY - curY) > 0.25) {
        rafId = window.requestAnimationFrame(tick);
      } else {
        curX = targetX;
        curY = targetY;
        if (followerRef.current) {
          followerRef.current.style.transform = `translate3d(${curX}px, ${curY}px, 0)`;
        }
        running = false;
      }
    };

    const startLoop = () => {
      if (!running) {
        running = true;
        rafId = window.requestAnimationFrame(tick);
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      targetX = e.clientX;
      targetY = e.clientY;
      startLoop();
    };

    const onPointerOver = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (target.closest("[data-cursor-ignore], input, textarea, select, pre, code")) {
        setState("hidden");
        setLabel("");
        return;
      }
      const region = target.closest<HTMLElement>("[data-cursor-region]");
      const tagged = target.closest<HTMLElement>("[data-cursor]");
      if (!region && !tagged) {
        setState("hidden");
        setLabel("");
        return;
      }
      if (tagged) {
        const text = tagged.getAttribute("data-cursor") || "";
        if (text) {
          setLabel(text);
          setState("labelled");
          return;
        }
      }
      setLabel("");
      setState("idle");
    };

    const onPointerOut = (e: PointerEvent) => {
      if (!e.relatedTarget) {
        setState("hidden");
      }
    };

    const onPointerDown = () => {
      setState((prev) => (prev === "labelled" ? "pressed" : prev));
    };

    const onPointerUp = () => {
      setState((prev) => (prev === "pressed" ? "labelled" : prev));
    };

    const onBlur = () => setState("hidden");

    document.addEventListener("pointermove", onPointerMove, { passive: true });
    document.addEventListener("pointerover", onPointerOver, { passive: true });
    document.addEventListener("pointerout", onPointerOut, { passive: true });
    document.addEventListener("pointerdown", onPointerDown, { passive: true });
    document.addEventListener("pointerup", onPointerUp, { passive: true });
    window.addEventListener("blur", onBlur);

    return () => {
      window.cancelAnimationFrame(rafId);
      document.removeEventListener("pointermove", onPointerMove);
      document.removeEventListener("pointerover", onPointerOver);
      document.removeEventListener("pointerout", onPointerOut);
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("blur", onBlur);
    };
  }, []);

  if (!enabled) return null;

  return (
    <div
      ref={followerRef}
      className="ca-context-cursor"
      data-state={state}
      data-visible={state !== "hidden" ? "true" : "false"}
      aria-hidden="true"
    >
      {state === "labelled" || state === "pressed" ? (
        <span className="ca-context-cursor-chip">{label}</span>
      ) : (
        <div className="ca-context-cursor-dot" />
      )}
    </div>
  );
}
