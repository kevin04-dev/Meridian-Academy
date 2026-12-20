import { useEffect, useState } from "react";
import { Keyboard, X } from "lucide-react";

const GROUPS: { title: string; items: [string, string][] }[] = [
  {
    title: "General",
    items: [
      ["Ctrl K", "Open command palette"],
      ["/", "Quick search"],
      ["Esc", "Close dialog or palette"],
      ["?", "Show this help"],
      ["G then D", "Go to dashboard"],
      ["G then S", "Go to students"],
      ["G then L", "Go to library"],
    ],
  },
  {
    title: "Attendance register",
    items: [
      ["1 / P", "Mark present"],
      ["2 / A", "Mark absent"],
      ["3 / L", "Mark late"],
      ["4 / E", "Mark excused"],
      ["J / K", "Move between students"],
      ["Ctrl S", "Save register"],
    ],
  },
];

export function ShortcutsHelp() {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = ["INPUT", "TEXTAREA", "SELECT"].includes(
        (e.target as HTMLElement)?.tagName ?? "",
      );
      if (e.key === "?" && !typing) {
        e.preventDefault();
        setOpen((v) => !v);
      }
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-4">
      <div
        className="fixed inset-0 bg-[#0A1712]/50 backdrop-blur-sm animate-fade-in"
        onClick={() => setOpen(false)}
        aria-hidden
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Keyboard shortcuts"
        className="relative z-10 w-full max-w-2xl animate-scale-in overflow-hidden rounded-card border border-line bg-surface shadow-pop"
      >
        <div className="flex items-center justify-between border-b border-line px-5 py-4">
          <div className="flex items-center gap-2.5">
            <span className="grid h-9 w-9 place-items-center rounded-lg bg-brand-soft text-brand">
              <Keyboard size={18} />
            </span>
            <div>
              <h2 className="text-sm font-semibold text-ink">
                Keyboard shortcuts
              </h2>
              <p className="text-2xs text-ink-muted">
                Work faster without reaching for the mouse.
              </p>
            </div>
          </div>
          <button
            onClick={() => setOpen(false)}
            className="icon-btn"
            aria-label="Close"
          >
            <X size={17} />
          </button>
        </div>

        <div className="grid gap-6 p-5 sm:grid-cols-2">
          {GROUPS.map((group) => (
            <div key={group.title}>
              <p className="mb-2.5 text-2xs font-bold uppercase tracking-wider text-ink-faint">
                {group.title}
              </p>
              <ul className="space-y-1.5">
                {group.items.map(([keys, label]) => (
                  <li
                    key={keys}
                    className="flex items-center justify-between gap-3"
                  >
                    <span className="text-[13px] text-ink-muted">{label}</span>
                    <span className="flex shrink-0 gap-1">
                      {keys.split(" ").map((k, i) =>
                        k === "then" ? (
                          <span key={i} className="text-2xs text-ink-faint">
                            then
                          </span>
                        ) : (
                          <kbd key={i} className="kbd">
                            {k}
                          </kbd>
                        ),
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        <div className="border-t border-line bg-canvas/60 px-5 py-2.5 text-2xs text-ink-faint">
          Shortcuts are ignored while typing in a field.
        </div>
      </div>
    </div>
  );
}
