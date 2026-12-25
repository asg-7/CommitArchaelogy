"use client";

import type { AppRouterInstance } from "next/dist/shared/lib/app-router-context.shared-runtime";

/**
 * Navigates using the browser View Transitions API when supported and motion is allowed;
 * falls back to a short fade on the document root.
 */
export function navigateWithTransition(
  router: Pick<AppRouterInstance, "push">,
  href: string
): void {
  if (typeof window === "undefined") {
    router.push(href);
    return;
  }

  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const doc = document as Document & {
    startViewTransition?: (cb: () => void) => { finished: Promise<void> };
  };

  if (!reduced && typeof doc.startViewTransition === "function") {
    doc.startViewTransition(() => {
      router.push(href);
    });
    return;
  }

  if (!reduced) {
    const main = document.querySelector("main") || document.body;
    main.classList.remove("ca-route-fade");
    void (main as HTMLElement).offsetWidth;
    main.classList.add("ca-route-fade");
  }
  router.push(href);
}
