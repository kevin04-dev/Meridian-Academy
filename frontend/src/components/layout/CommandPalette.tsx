import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowRight,
  BookOpen,
  CornerDownLeft,
  GraduationCap,
  LogOut,
  Moon,
  Search,
  Sun,
  UserRound,
} from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { useTheme } from "../../context/ThemeContext";
import { navForRole } from "../../config/navigation";
import { apiGet, qs } from "../../services/api";
import { cn } from "../../lib/utils";


interface Command {
  id: string;
  label: string;
  hint?: string;
  group: string;
  icon: React.ReactNode;
  run: () => void;
}

export function CommandPalette() {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();
  const { user, isAdmin, logout } = useAuth();
  const { resolved, toggle } = useTheme();

  // The topbar's search button opens the palette through this event, which
  // avoids threading a callback through the layout.
  useEffect(() => {
    const onOpen = () => setOpen(true);
    document.addEventListener("meridian:open-palette", onOpen);
    return () => document.removeEventListener("meridian:open-palette", onOpen);
  }, []);

  // Global shortcut: Ctrl+K / Cmd+K, and the "/" key when not typing.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = ["INPUT", "TEXTAREA", "SELECT"].includes(
        (e.target as HTMLElement)?.tagName ?? "",
      );
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((v) => !v);
        return;
      }
      if (e.key === "Escape") setOpen(false);
      if (e.key === "/" && !typing) {
        e.preventDefault();
        setOpen(true);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (open) {
      setQuery("");
      setActive(0);
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [open]);

  const go = (path: string) => {
    navigate(path);
    setOpen(false);
  };

  // Navigation commands for the current role.
  const navCommands: Command[] = useMemo(() => {
    if (!user) return [];
    return navForRole(user.role, isAdmin).flatMap((group) =>
      group.items.map((item) => {
        const Icon = item.icon;
        return {
          id: `nav:${item.to}`,
          label: item.label,
          hint: group.title,
          group: "Navigate",
          icon: <Icon size={15} />,
          run: () => go(item.to),
        };
      }),
    );
  }, [user, isAdmin]); // eslint-disable-line react-hooks/exhaustive-deps

  const actionCommands: Command[] = useMemo(
    () => [
      {
        id: "action:theme",
        label:
          resolved === "dark" ? "Switch to light mode" : "Switch to dark mode",
        hint: "Appearance",
        group: "Actions",
        icon: resolved === "dark" ? <Sun size={15} /> : <Moon size={15} />,
        run: () => {
          toggle();
          setOpen(false);
        },
      },
      {
        id: "action:profile",
        label: "My profile",
        hint: "Account settings",
        group: "Actions",
        icon: <UserRound size={15} />,
        run: () => go("/app/profile"),
      },
      {
        id: "action:logout",
        label: "Sign out",
        hint: "End this session",
        group: "Actions",
        icon: <LogOut size={15} />,
        run: () => void logout(),
      },
    ],
    [resolved, toggle], // eslint-disable-line react-hooks/exhaustive-deps
  );

  // Permission-aware global search across every module the user may access.
  const trimmed = query.trim();
  const canSearchRecords = trimmed.length > 1;

  const { data: searchResult } = useQuery({
    queryKey: ["palette", "search", trimmed],
    queryFn: () => apiGet<any>(`/search${qs({ q: trimmed, limit: 5 })}`),
    enabled: open && canSearchRecords,
    staleTime: 15_000,
  });

  const recordCommands: Command[] = useMemo(() => {
    if (!searchResult?.groups) return [];
    const icons: Record<string, React.ReactNode> = {
      students: <GraduationCap size={15} />,
      children: <UserRound size={15} />,
      parents: <UserRound size={15} />,
      staff: <UserRound size={15} />,
      teachers: <UserRound size={15} />,
      books: <BookOpen size={15} />,
      subjects: <BookOpen size={15} />,
      classes: <GraduationCap size={15} />,
      payments: <ArrowRight size={15} />,
      invoices: <ArrowRight size={15} />,
      admissions: <Search size={15} />,
      documents: <BookOpen size={15} />,
    };
    return Object.entries(searchResult.groups as Record<string, any[]>).flatMap(
      ([group, hits]) =>
        hits.map((h) => ({
          id: `${group}:${h.id}`,
          label: h.title,
          hint: h.subtitle,
          group: group.charAt(0).toUpperCase() + group.slice(1),
          icon: icons[group] ?? <Search size={15} />,
          run: () => go(h.href),
        })),
    );
  }, [searchResult]); // eslint-disable-line react-hooks/exhaustive-deps

  const all = useMemo(() => {
    const source = canSearchRecords
      ? [...recordCommands, ...navCommands, ...actionCommands]
      : [...navCommands, ...actionCommands];
    if (!trimmed) return source;
    const q = trimmed.toLowerCase();
    return source.filter(
      (c) =>
        c.label.toLowerCase().includes(q) ||
        (c.hint ?? "").toLowerCase().includes(q) ||
        c.group.toLowerCase().includes(q),
    );
  }, [navCommands, actionCommands, recordCommands, trimmed, canSearchRecords]);

  useEffect(() => setActive(0), [trimmed]);

  // Keep the highlighted row in view.
  useEffect(() => {
    listRef.current
      ?.querySelector<HTMLElement>(`[data-idx="${active}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((i) => (i + 1) % Math.max(1, all.length));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => (i - 1 + all.length) % Math.max(1, all.length));
    } else if (e.key === "Enter") {
      e.preventDefault();
      all[active]?.run();
    }
  };

  if (!open) return null;

  // Group results while preserving order.
  const grouped = all.reduce<Record<string, Command[]>>((acc, c) => {
    (acc[c.group] ??= []).push(c);
    return acc;
  }, {});
  let flatIndex = -1;

  return (
    <div className="fixed inset-0 z-[70] flex items-start justify-center p-4 pt-[12vh]">
      <div
        className="fixed inset-0 bg-[#0A1712]/50 backdrop-blur-sm animate-fade-in"
        onClick={() => setOpen(false)}
        aria-hidden
      />

      <div
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        className="relative z-10 w-full max-w-xl overflow-hidden rounded-card border border-line bg-surface shadow-pop animate-scale-in"
      >
        <div className="flex items-center gap-2.5 border-b border-line px-4">
          <Search size={16} className="shrink-0 text-ink-faint" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={onKeyDown}
            placeholder="Search pages, students, books…"
            className="h-12 w-full bg-transparent text-[13px] text-ink placeholder:text-ink-faint focus:outline-none"
            aria-label="Search commands"
          />
          <kbd className="kbd shrink-0">ESC</kbd>
        </div>

        <div ref={listRef} className="max-h-[52vh] overflow-y-auto py-1.5">
          {!all.length ? (
            <p className="px-4 py-10 text-center text-xs text-ink-muted">
              {canSearchRecords
                ? `No results for “${trimmed}”`
                : "No matching commands"}
            </p>
          ) : (
            Object.entries(grouped).map(([group, items]) => (
              <div key={group}>
                <p className="px-4 pb-1 pt-2.5 text-2xs font-bold uppercase tracking-wider text-ink-faint">
                  {group}
                </p>
                {items.map((c) => {
                  flatIndex += 1;
                  const idx = flatIndex;
                  return (
                    <button
                      key={c.id}
                      data-idx={idx}
                      onMouseMove={() => setActive(idx)}
                      onClick={c.run}
                      className={cn(
                        "flex w-full items-center gap-3 px-4 py-2 text-left transition",
                        idx === active
                          ? "bg-brand-soft"
                          : "hover:bg-brand-tint",
                      )}
                    >
                      <span
                        className={cn(
                          "grid h-7 w-7 shrink-0 place-items-center rounded-md",
                          idx === active
                            ? "bg-brand text-white"
                            : "bg-canvas text-ink-muted",
                        )}
                      >
                        {c.icon}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13px] font-medium text-ink">
                          {c.label}
                        </span>
                        {c.hint && (
                          <span className="block truncate text-2xs text-ink-muted">
                            {c.hint}
                          </span>
                        )}
                      </span>
                      {idx === active && (
                        <CornerDownLeft
                          size={13}
                          className="shrink-0 text-brand"
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            ))
          )}
        </div>

        <div className="flex items-center gap-3 border-t border-line bg-canvas/60 px-4 py-2 text-2xs text-ink-faint">
          <span className="flex items-center gap-1">
            <kbd className="kbd">↑</kbd>
            <kbd className="kbd">↓</kbd> navigate
          </span>
          <span className="flex items-center gap-1">
            <kbd className="kbd">↵</kbd> open
          </span>
          <span className="ml-auto flex items-center gap-1">
            <ArrowRight size={11} /> {all.length} results
          </span>
        </div>
      </div>
    </div>
  );
}
