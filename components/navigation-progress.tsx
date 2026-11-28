"use client";

import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

/**
 * Immediate feedback for a route change.
 *
 * Every page is server-rendered inline (no streaming fallback), which is the
 * fastest possible first paint but means a slow navigation keeps the previous
 * screen on display. This paints a hairline progress bar and announces
 * "Loading reliability data…" the moment an internal link is followed, and
 * clears it as soon as the new pathname commits.
 */
export function NavigationProgress() {
  const pathname = usePathname();
  const [pending, setPending] = useState(false);

  useEffect(() => {
    setPending(false);
  }, [pathname]);

  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      ) {
        return;
      }
      const anchor = (event.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!anchor || anchor.target === "_blank" || anchor.hasAttribute("download")) return;

      const url = new URL(anchor.href, window.location.href);
      if (url.origin !== window.location.origin) return;
      if (url.pathname === window.location.pathname && url.search === window.location.search) return;
      setPending(true);
    };

    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, []);

  // Safety net: a cancelled navigation must not leave the bar on screen.
  useEffect(() => {
    if (!pending) return;
    const timer = setTimeout(() => setPending(false), 8000);
    return () => clearTimeout(timer);
  }, [pending]);

  return (
    <>
      <div className="pointer-events-none fixed inset-x-0 top-0 z-[60] h-0.5" aria-hidden>
        {pending ? <div className="h-full w-full animate-pulse bg-mint" /> : null}
      </div>
      <p role="status" className="sr-only">
        {pending ? "Loading reliability data…" : ""}
      </p>
    </>
  );
}
