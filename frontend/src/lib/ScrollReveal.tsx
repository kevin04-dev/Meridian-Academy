import { useEffect, useRef } from "react";
import { useLocation } from "react-router-dom";

/**
 * Staggers the entrance of a page's direct content blocks as they scroll into
 * view.
 *
 * Rather than wrapping every card by hand across 134 pages, this observes the
 * children of the content region and adds a reveal class to each block the
 * first time it enters the viewport. Blocks already in view animate in with a
 * short sequence; everything below the fold animates on scroll.
 *
 * It is opt-out: an element with `data-no-reveal` (or a dialog/portal) is left
 * untouched.
 */
export function ScrollReveal({ rootId = "page-content" }: { rootId?: string }) {
  const { pathname } = useLocation();
  const cleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    // Respect users who prefer no motion.
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const root = document.getElementById(rootId);
    if (!root) return;

    // The route re-renders before this effect runs; wait a frame so the new
    // children exist before we observe them.
    let raf = requestAnimationFrame(() => {
      const blocks = Array.from(root.children) as HTMLElement[];

      const observer = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (!entry.isIntersecting) continue;
            const el = entry.target as HTMLElement;
            el.style.opacity = "1";
            el.style.transform = "none";
            observer.unobserve(el);
          }
        },
        { threshold: 0.05, rootMargin: "0px 0px -30px 0px" },
      );

      blocks.forEach((block, index) => {
        if (block.hasAttribute("data-no-reveal")) return;
        // Skip anything already visible above the fold — animate those immediately.
        block.style.transition =
          "opacity 0.4s cubic-bezier(0.16, 1, 0.3, 1), transform 0.4s cubic-bezier(0.16, 1, 0.3, 1)";

        const rect = block.getBoundingClientRect();
        const aboveFold = rect.top < window.innerHeight * 0.9;

        if (aboveFold) {
          block.style.transitionDelay = `${Math.min(index * 45, 180)}ms`;
          block.style.opacity = "1";
          block.style.transform = "none";
          return;
        }

        block.style.opacity = "0";
        block.style.transform = "translateY(14px)";
        observer.observe(block);
      });

      cleanupRef.current = () => {
        observer.disconnect();
        blocks.forEach((block) => {
          block.style.removeProperty("opacity");
          block.style.removeProperty("transform");
          block.style.removeProperty("transition");
          block.style.removeProperty("transition-delay");
        });
      };
    });

    return () => {
      cancelAnimationFrame(raf);
      cleanupRef.current?.();
      cleanupRef.current = null;
    };
  }, [pathname, rootId]);

  return null;
}
