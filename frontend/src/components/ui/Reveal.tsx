import type { ReactNode } from "react";
import { ArrowUp } from "lucide-react";
import { cn } from "../../lib/utils";
import { useReveal, useScrolled } from "../../lib/scroll";

/**
 * Wraps content so it fades and lifts into place the first time it enters the
 * viewport. Long dashboards benefit most: the page arrives in sequence rather
 * than all at once.
 */
export function Reveal({
  children,
  delay = 0,
  className,
  as: Tag = "div",
}: {
  children: ReactNode;
  /** Stagger in milliseconds. */
  delay?: number;
  className?: string;
  as?: "div" | "section" | "article";
}) {
  const { ref, visible } = useReveal<HTMLDivElement>();

  return (
    <Tag
      ref={ref as React.RefObject<HTMLDivElement>}
      className={cn("reveal", visible && "reveal-in", className)}
      style={delay ? { transitionDelay: `${delay}ms` } : undefined}
    >
      {children}
    </Tag>
  );
}

/** Floating button that appears once the user has scrolled down. */
export function BackToTop() {
  const visible = useScrolled(400);

  if (!visible) return null;

  return (
    <button
      onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
      className="no-print fixed bottom-5 right-5 z-30 grid h-10 w-10 place-items-center rounded-full border border-line bg-surface text-ink-muted shadow-lift transition hover:-translate-y-0.5 hover:border-brand/30 hover:text-brand focus-visible:ring-2 focus-visible:ring-gold"
      aria-label="Back to top"
      title="Back to top"
    >
      <ArrowUp size={17} />
    </button>
  );
}
