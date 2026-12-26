"use client";

import Link, { useLinkStatus } from "next/link";
import { ArrowUpRight } from "lucide-react";
import { useRef, type PointerEvent, type ReactNode } from "react";
import styles from "./InvestigationNavigation.module.css";

function LinkIndicator() {
  const { pending } = useLinkStatus();
  return (
    <span className={styles.indicator} aria-hidden="true">
      {pending ? <span className={styles.spinner} /> : <ArrowUpRight size={14} strokeWidth={1.8} />}
    </span>
  );
}

export function InvestigationLink({ href, children }: { href: string; children: ReactNode }) {
  const link = useRef<HTMLAnchorElement>(null);

  function move(event: PointerEvent<HTMLAnchorElement>) {
    const el = link.current;
    if (!el || event.pointerType !== "mouse" ||
        window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const rect = el.getBoundingClientRect();
    const x = (event.clientX - rect.left) / rect.width;
    const y = (event.clientY - rect.top) / rect.height;
    el.style.setProperty("--pull-x", `${(x - 0.5) * 12}px`);
    el.style.setProperty("--pull-y", `${(y - 0.5) * 8}px`);
    el.style.setProperty("--pointer-x", `${x * 100}%`);
    el.style.setProperty("--pointer-y", `${y * 100}%`);
  }

  function reset() {
    const el = link.current;
    if (!el) return;
    for (const name of ["--pull-x", "--pull-y", "--pointer-x", "--pointer-y"]) {
      el.style.removeProperty(name);
    }
  }

  return (
    <Link ref={link} href={href} className={styles.pill}
      onPointerMove={move} onPointerLeave={reset} onBlur={reset}>
      <span className={styles.pillContent}>{children}<LinkIndicator /></span>
    </Link>
  );
}
