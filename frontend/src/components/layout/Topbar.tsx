import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Bell,
  Check,
  ChevronDown,
  ChevronRight,
  Eye,
  LogOut,
  Menu,
  Monitor,
  Moon,
  Search,
  Settings,
  Sun,
  UserRound,
  X,
} from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { useTheme } from "../../context/ThemeContext";
import { apiGet, apiList, apiPost } from "../../services/api";
import {
  navigation,
  roleLabels,
  studentNavigation,
} from "../../config/navigation";
import { cn, initials, relativeTime } from "../../lib/utils";
import type {
  AcademicYear,
  Notification,
  Role,
  SchoolSettings,
} from "../../types";

const PREVIEWABLE: Role[] = [
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
  "ACADEMIC_HOD",
  "DEPARTMENT_HOD",
  "SENIOR_TEACHER",
  "CLASS_TEACHER",
  "TEACHER",
  "GAMES_TEACHER",
  "LIBRARIAN",
  "NON_TEACHING_STAFF",
  "STUDENT",
];

/** Resolves the current route to a human-readable breadcrumb trail. */
function useBreadcrumb() {
  const { pathname } = useLocation();
  const { user } = useAuth();
  const source = user?.role === "STUDENT" ? studentNavigation : navigation;

  const match = source
    .flatMap((g) => g.items.map((i) => ({ ...i, group: g.title })))
    .filter((i) => pathname === i.to || pathname.startsWith(`${i.to}/`))
    .sort((a, b) => b.to.length - a.to.length)[0];

  if (!match) return { group: "Workspace", label: "Dashboard" };
  return { group: match.group, label: match.label };
}

export function Topbar({ onOpenMenu }: { onOpenMenu: () => void }) {
  const { user, logout, isAdmin, previewRole } = useAuth();
  const { theme, setTheme, resolved } = useTheme();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [menuOpen, setMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [themeOpen, setThemeOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const notifRef = useRef<HTMLDivElement>(null);
  const themeRef = useRef<HTMLDivElement>(null);
  const crumb = useBreadcrumb();

  /** Opens the global command palette (Ctrl/Cmd+K). */
  const openPalette = () =>
    document.dispatchEvent(new CustomEvent("meridian:open-palette"));

  const { data: notifications } = useQuery({
    queryKey: ["notifications", "recent"],
    queryFn: () => apiList<Notification>("/notifications?pageSize=8"),
    refetchInterval: 60_000,
  });

  const { data: settings } = useQuery({
    queryKey: ["settings"],
    queryFn: () => apiGet<SchoolSettings>("/admin/settings"),
    staleTime: 5 * 60_000,
    enabled: !!user,
  });

  // Only academic staff may read the academic-year list; students, librarians
  // and non-teaching staff would receive a 403.
  const canReadYears =
    !!user &&
    (user.roles.includes("ADMINISTRATOR") ||
      [
        "PRINCIPAL",
        "DEPUTY_PRINCIPAL",
        "ACADEMIC_HOD",
        "DEPARTMENT_HOD",
        "SENIOR_TEACHER",
        "CLASS_TEACHER",
        "TEACHER",
        "GAMES_TEACHER",
      ].includes(user.role));
  const { data: years } = useQuery({
    queryKey: ["academic-years"],
    queryFn: () => apiGet<AcademicYear[]>("/academic-years"),
    staleTime: 5 * 60_000,
    enabled: canReadYears,
  });

  const currentYear =
    years?.find((y) => y.id === settings?.currentAcademicYearId) ??
    years?.find((y) => y.isCurrent);
  const currentTerm =
    currentYear?.terms.find((t) => t.id === settings?.currentTermId) ??
    currentYear?.terms.find((t) => t.isCurrent);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node))
        setMenuOpen(false);
      if (notifRef.current && !notifRef.current.contains(e.target as Node))
        setNotifOpen(false);
      if (themeRef.current && !themeRef.current.contains(e.target as Node))
        setThemeOpen(false);
    };
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, []);

  const unread = notifications?.meta.unread ?? 0;

  const markAllRead = async () => {
    await apiPost("/notifications/read-all");
    void queryClient.invalidateQueries({ queryKey: ["notifications"] });
  };

  const switchRole = async (role: Role | null) => {
    await previewRole(role);
    setMenuOpen(false);
    navigate("/app");
  };

  if (!user) return null;

  return (
    <header className="glass sticky top-0 z-20 flex h-16 shrink-0 items-center gap-3 px-4 sm:px-6">
      <button
        onClick={onOpenMenu}
        className="icon-btn lg:hidden"
        aria-label="Open menu"
      >
        <Menu size={20} />
      </button>

      {/* Breadcrumb — desktop only, keeps the bar compact on mobile. */}
      <div className="hidden min-w-0 shrink-0 items-center gap-1.5 text-xs md:flex">
        <span className="whitespace-nowrap font-medium text-ink-faint">
          {crumb.group}
        </span>
        <ChevronRight size={13} className="shrink-0 text-ink-faint" />
        <span className="whitespace-nowrap font-semibold text-ink">
          {crumb.label}
        </span>
      </div>

      {/* Command palette trigger — the primary way to find anything. */}
      <button
        onClick={openPalette}
        className="group ml-auto hidden h-9 w-full max-w-sm items-center gap-2.5 rounded-lg border border-line bg-canvas px-3 text-left transition hover:border-brand/30 hover:bg-brand-tint md:flex lg:ml-6"
        aria-label="Open search"
      >
        <Search size={15} className="shrink-0 text-ink-faint" />
        <span className="flex-1 truncate text-[13px] text-ink-faint">
          Search students, books, pages…
        </span>
        <kbd className="kbd shrink-0">Ctrl K</kbd>
      </button>

      <button
        onClick={openPalette}
        className="icon-btn ml-auto md:hidden"
        aria-label="Search"
      >
        <Search size={18} />
      </button>

      <div className="flex shrink-0 items-center gap-1.5 md:ml-auto">
        {/* Academic period */}
        {currentYear && (
          <div className="mr-1 hidden items-center gap-1.5 whitespace-nowrap rounded-lg border border-line bg-canvas px-2.5 py-1.5 text-2xs font-medium text-ink-muted xl:flex">
            <span className="font-semibold text-ink">{currentYear.name}</span>
            {currentTerm && (
              <>
                <span className="text-ink-faint">·</span>
                <span>{currentTerm.name}</span>
              </>
            )}
          </div>
        )}

        {/* Theme toggle */}
        <div className="relative" ref={themeRef}>
          <button
            onClick={() => setThemeOpen((v) => !v)}
            className="icon-btn"
            aria-label={`Theme: ${theme}. Change appearance`}
            aria-haspopup="menu"
            aria-expanded={themeOpen}
          >
            {resolved === "dark" ? <Moon size={18} /> : <Sun size={18} />}
          </button>

          {themeOpen && (
            <div
              role="menu"
              className="absolute right-0 top-11 w-44 animate-slide-down overflow-hidden rounded-card border border-line bg-surface p-1.5 shadow-pop"
            >
              <p className="px-2 pb-1 pt-1 text-2xs font-bold uppercase tracking-wider text-ink-faint">
                Appearance
              </p>
              {[
                {
                  value: "light" as const,
                  label: "Light",
                  icon: <Sun size={14} />,
                },
                {
                  value: "dark" as const,
                  label: "Dark",
                  icon: <Moon size={14} />,
                },
                {
                  value: "system" as const,
                  label: "System",
                  icon: <Monitor size={14} />,
                },
              ].map((opt) => (
                <button
                  key={opt.value}
                  role="menuitemradio"
                  aria-checked={theme === opt.value}
                  onClick={() => {
                    setTheme(opt.value);
                    setThemeOpen(false);
                  }}
                  className={cn(
                    "flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-xs transition",
                    theme === opt.value
                      ? "bg-brand-soft font-semibold text-brand"
                      : "text-ink-muted hover:bg-brand-tint hover:text-ink",
                  )}
                >
                  {opt.icon}
                  {opt.label}
                  {theme === opt.value && (
                    <Check size={13} className="ml-auto" />
                  )}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Notifications */}
        <div className="relative" ref={notifRef}>
          <button
            onClick={() => setNotifOpen((v) => !v)}
            className="icon-btn relative"
            aria-label={`Notifications${unread ? `, ${unread} unread` : ""}`}
            aria-expanded={notifOpen}
          >
            <Bell size={18} />
            {unread > 0 && (
              <span className="absolute right-1.5 top-1.5 grid h-4 min-w-4 place-items-center rounded-full bg-danger px-1 text-[9px] font-bold text-white">
                {unread > 9 ? "9+" : unread}
              </span>
            )}
          </button>

          {notifOpen && (
            <div className="absolute right-0 top-11 w-[340px] animate-slide-up overflow-hidden rounded-card border border-line bg-surface shadow-pop">
              <div className="flex items-center justify-between border-b border-line px-4 py-3">
                <p className="text-sm font-semibold">Notifications</p>
                {unread > 0 && (
                  <button
                    onClick={markAllRead}
                    className="inline-flex items-center gap-1 text-2xs font-semibold text-brand hover:underline"
                  >
                    <Check size={12} /> Mark all read
                  </button>
                )}
              </div>
              <div className="max-h-[360px] overflow-y-auto">
                {!notifications?.data.length ? (
                  <p className="px-4 py-8 text-center text-xs text-ink-muted">
                    You're all caught up.
                  </p>
                ) : (
                  notifications.data.map((n) => (
                    <button
                      key={n.id}
                      onClick={async () => {
                        if (!n.isRead) {
                          await apiPost(`/notifications/${n.id}/read`);
                          void queryClient.invalidateQueries({
                            queryKey: ["notifications"],
                          });
                        }
                        setNotifOpen(false);
                        if (n.link) navigate(n.link);
                      }}
                      className={cn(
                        "flex w-full gap-2.5 border-b border-line/60 px-4 py-3 text-left transition last:border-0 hover:bg-brand-tint",
                        !n.isRead && "bg-brand-tint/40",
                      )}
                    >
                      <span
                        className={cn(
                          "mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full",
                          n.isRead ? "bg-line" : "bg-gold",
                        )}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-xs font-semibold text-ink">
                          {n.title}
                        </span>
                        {n.body && (
                          <span className="mt-0.5 block line-clamp-2 text-2xs leading-relaxed text-ink-muted">
                            {n.body}
                          </span>
                        )}
                        <span className="mt-1 block text-2xs text-ink-faint">
                          {relativeTime(n.createdAt)}
                        </span>
                      </span>
                    </button>
                  ))
                )}
              </div>
              <Link
                to="/app/notifications"
                onClick={() => setNotifOpen(false)}
                className="block border-t border-line px-4 py-2.5 text-center text-2xs font-semibold text-brand hover:bg-brand-tint"
              >
                View all notifications
              </Link>
            </div>
          )}
        </div>

        <div className="mx-1 hidden h-6 w-px bg-line sm:block" />

        {/* User menu */}
        <div className="relative" ref={menuRef}>
          <button
            onClick={() => setMenuOpen((v) => !v)}
            className="flex items-center gap-2 rounded-lg py-1 pl-1 pr-2 transition hover:bg-brand-tint"
            aria-label="Account menu"
            aria-expanded={menuOpen}
          >
            <span className="grid h-8 w-8 place-items-center rounded-full bg-brand text-2xs font-bold text-gold">
              {initials(user.name)}
            </span>
            <span className="hidden text-left lg:block">
              <span className="block max-w-[160px] truncate text-xs font-semibold leading-tight text-ink">
                {user.name}
              </span>
              <span className="block text-2xs leading-tight text-ink-muted">
                {roleLabels[user.role]}
              </span>
            </span>
            <ChevronDown
              size={14}
              className={cn(
                "hidden text-ink-faint transition-transform lg:block",
                menuOpen && "rotate-180",
              )}
            />
          </button>

          {menuOpen && (
            <div className="absolute right-0 top-12 w-64 animate-slide-up overflow-hidden rounded-card border border-line bg-surface shadow-pop">
              <div className="border-b border-line px-4 py-3">
                <p className="truncate text-xs font-semibold text-ink">
                  {user.name}
                </p>
                <p className="truncate text-2xs text-ink-muted">{user.email}</p>
                {user.previewRole && (
                  <p className="mt-2 inline-flex items-center gap-1 rounded bg-gold-soft px-1.5 py-0.5 text-2xs font-semibold text-gold-deep">
                    <Eye size={11} /> Previewing {roleLabels[user.previewRole]}
                  </p>
                )}
              </div>

              {isAdmin && (
                <div className="border-b border-line px-2 py-2">
                  <p className="px-2 pb-1 text-2xs font-bold uppercase tracking-wide text-ink-faint">
                    Switch dashboard
                  </p>
                  <button
                    onClick={() => void switchRole(null)}
                    className={cn(
                      "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-xs transition hover:bg-brand-tint",
                      !user.previewRole && "font-semibold text-brand",
                    )}
                  >
                    <Settings size={13} /> Administrator
                  </button>
                  <div className="max-h-52 overflow-y-auto">
                    {PREVIEWABLE.map((r) => (
                      <button
                        key={r}
                        onClick={() => void switchRole(r)}
                        className={cn(
                          "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-xs transition hover:bg-brand-tint",
                          user.previewRole === r && "font-semibold text-brand",
                        )}
                      >
                        <Eye size={13} /> {roleLabels[r]}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="p-1.5">
                <Link
                  to="/app/profile"
                  onClick={() => setMenuOpen(false)}
                  className="flex items-center gap-2 rounded-md px-2.5 py-2 text-xs text-ink-muted transition hover:bg-brand-tint hover:text-brand"
                >
                  <UserRound size={14} /> My profile
                </Link>
                <button
                  onClick={() => void logout()}
                  className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-xs text-danger transition hover:bg-danger/5"
                >
                  <LogOut size={14} /> Log out
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}

export function PreviewBanner() {
  const { user, previewRole } = useAuth();
  if (!user?.previewRole) return null;
  return (
    <div className="flex items-center gap-2 border-b border-gold/30 bg-gold-soft px-4 py-2 text-2xs font-medium text-gold-deep sm:px-6">
      <Eye size={13} />
      <span>
        Administrative preview — you are viewing the{" "}
        <strong>{roleLabels[user.previewRole]}</strong> dashboard. Actions are
        recorded in the audit log.
      </span>
      <button
        onClick={() => void previewRole(null)}
        className="ml-auto inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-semibold hover:bg-gold/20"
      >
        <X size={12} /> Exit preview
      </button>
    </div>
  );
}
