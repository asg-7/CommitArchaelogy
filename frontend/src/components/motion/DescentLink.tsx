"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import type { AnchorHTMLAttributes, ReactNode } from "react";

interface DescentLinkProps extends AnchorHTMLAttributes<HTMLAnchorElement> {
  href: string;
  children: ReactNode;
  cursorLabel?: string;
}

/**
 * M-05 Descent transition: triggers browser View Transitions API when moving from
 * marketing to the repository workspace; falls back to standard navigation immediately.
 */
export function DescentLink({ href, children, cursorLabel, onClick, ...rest }: DescentLinkProps) {
  const router = useRouter();

  const handleClick = (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (onClick) onClick(e);
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;

    const doc = document as Document & {
      startViewTransition?: (cb: () => void) => { finished: Promise<void> };
    };
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!reduced && typeof doc.startViewTransition === "function") {
      e.preventDefault();
      doc.startViewTransition(() => {
        router.push(href);
      });
    }
  };

  return (
    <Link href={href} onClick={handleClick} data-cursor={cursorLabel} {...rest}>
      {children}
    </Link>
  );
}
