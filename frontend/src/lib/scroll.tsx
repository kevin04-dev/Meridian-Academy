import { useEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";

/**
 * Resets scroll to the top on every route change.
 *
 * Without this, navigating from a scrolled page leaves the next page halfway
 * down — one of the most disorienting issues in a long-form admin app. A URL
 * hash (e.g. `#fees`) is honoured instead, scrolling to that anchor smoothly.
 */
export function ScrollToTop() {
  const { pathname, hash } = useLocation();

  useEffect(() => {
    // Let the new route paint before trying to measure the anchor.
    const frame = requestAnimationFrame(() => {
      if (hash) {
        const target = document.querySelector(hash);
        if (target) {
          target.scrollIntoView({ behavior: "smooth", block: "start" });
          return;
        }
      }
      window.scrollTo({ top: 0, left: 0, behavior: "auto" });
    });

    return () => cancelAnimationFrame(frame);
  }, [pathname, hash]);

  return null;
}

/**
 * Reveals an element when it scrolls into view.
 *
 * Returns a ref to attach and a boolean for callers that need to branch on it.
 * The observer disconnects after the first reveal so elements do not re-animate
 * every time the user scrolls back up.
 */
export function useReveal<T extends HTMLElement = HTMLDivElement>(
  threshold = 0.12,
) {
  const ref = useRef<T>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    // No IntersectionObserver (or reduced motion) — show immediately.
    if (
      typeof IntersectionObserver === "undefined" ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      setVisible(true);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setVisible(true);
            observer.disconnect();
          }
        }
      },
      { threshold, rootMargin: "0px 0px -40px 0px" },
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, [threshold]);

  return { ref, visible };
}

/** Tracks whether the page has scrolled past a threshold. */
export function useScrolled(offset = 320) {
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > offset);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [offset]);

  return scrolled;
}

/**
 * Smoothly scrolls to an element by id, accounting for the sticky topbar.
 * Falls back silently if the target does not exist.
 */
export function scrollToId(id: string) {
  const el = document.getElementById(id);
  if (!el) return;
  el.scrollIntoView({ behavior: "smooth", block: "start" });
}
