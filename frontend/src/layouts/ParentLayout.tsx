import { useState } from "react";
import { Link, NavLink, Outlet, Navigate } from "react-router-dom";
import {
  Bell,
  ChevronDown,
  GraduationCap,
  LogOut,
  Menu,
  UserRound,
  X,
} from "lucide-react";
import { parentNavigation } from "../config/navigation";
import { useParent } from "../context/ParentContext";
import { cn, initials } from "../lib/utils";
import { FullPageLoader } from "../routes/guards";

/**
 * Parent portal shell. Deliberately separate from the staff AppLayout so a
 * parent never sees staff navigation or chrome.
 */
export default function ParentLayout() {
  const { user, parent, children, loading, logout } = useParent();
  const [open, setOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  if (loading) return <FullPageLoader />;
  if (!user) return <Navigate to="/parent/login" replace />;

  const groups = parentNavigation;

  return (
    <div className="min-h-screen bg-canvas">
      <a
        href="#parent-main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[100] focus:rounded-lg focus:bg-brand focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-white"
      >
        Skip to main content
      </a>

      {open && (
        <div
          className="fixed inset-0 z-30 bg-[#0F241B]/40 lg:hidden"
          onClick={() => setOpen(false)}
          aria-hidden
        />
      )}

      <aside
        aria-label="Parent navigation"
        className={cn(
          "fixed inset-y-0 left-0 z-40 flex w-[248px] flex-col border-r border-line bg-surface transition-transform duration-200",
          open ? "translate-x-0" : "-translate-x-full lg:translate-x-0",
        )}
      >
        <div className="flex h-16 shrink-0 items-center gap-2.5 border-b border-line px-4">
          <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-brand text-gold shadow-sm">
            <GraduationCap size={20} />
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate font-display text-[13px] font-extrabold tracking-wide text-brand">
              MERIDIAN
            </p>
            <p className="truncate text-2xs tracking-[0.18em] text-ink-faint">
              PARENT PORTAL
            </p>
          </div>
          <button
            onClick={() => setOpen(false)}
            className="icon-btn lg:hidden"
            aria-label="Close menu"
          >
            <X size={18} />
          </button>
        </div>

        <nav className="min-h-0 flex-1 overflow-y-auto px-2.5 py-2">
          {groups.map((group) => (
            <div key={group.title}>
              <p className="nav-caption">{group.title}</p>
              <div className="space-y-0.5">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  return (
                    <NavLink
                      key={item.to}
                      to={item.to}
                      end={item.end}
                      onClick={() => setOpen(false)}
                      className={({ isActive }) =>
                        cn("nav-item relative", isActive && "nav-item-active")
                      }
                    >
                      {({ isActive }) => (
                        <>
                          <span
                            aria-hidden
                            className={cn(
                              "absolute left-0 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-r-full bg-gold transition-all duration-200",
                              isActive ? "opacity-100" : "opacity-0",
                            )}
                          />
                          <Icon size={17} className="shrink-0" />
                          <span className="truncate">{item.label}</span>
                        </>
                      )}
                    </NavLink>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        <div className="shrink-0 border-t border-line p-2.5">
          <div className="flex items-center gap-2.5 rounded-lg px-2 py-2">
            <div className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-brand-soft text-2xs font-bold text-brand">
              {initials(user.name)}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-semibold text-ink">
                {user.name}
              </p>
              <p className="truncate text-2xs text-ink-muted">
                {children.length} {children.length === 1 ? "child" : "children"}
              </p>
            </div>
            <button
              onClick={() => void logout()}
              className="icon-btn h-7 w-7"
              aria-label="Log out"
              title="Log out"
            >
              <LogOut size={15} />
            </button>
          </div>
        </div>
      </aside>

      <div className="flex min-h-screen flex-col lg:pl-[248px]">
        <header className="glass sticky top-0 z-20 flex h-16 items-center gap-3 border-b border-line px-4 sm:px-6">
          <button
            onClick={() => setOpen(true)}
            className="icon-btn lg:hidden"
            aria-label="Open menu"
          >
            <Menu size={19} />
          </button>
          <div className="min-w-0 flex-1">
            <p className="text-2xs font-semibold uppercase tracking-wider text-ink-faint">
              Meridian Academy
            </p>
            <p className="truncate text-sm font-semibold text-ink">
              {parent ? `Welcome, ${parent.firstName}` : "Parent portal"}
            </p>
          </div>

          <Link
            to="/parent/notifications"
            className="icon-btn relative"
            aria-label="Notifications"
          >
            <Bell size={18} />
          </Link>

          <div className="relative">
            <button
              onClick={() => setMenuOpen((v) => !v)}
              className="flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-medium text-ink-muted transition hover:bg-brand-tint"
              aria-haspopup="menu"
              aria-expanded={menuOpen}
            >
              <span className="grid h-7 w-7 place-items-center rounded-full bg-brand-soft text-2xs font-bold text-brand">
                {initials(user.name)}
              </span>
              <ChevronDown size={14} />
            </button>
            {menuOpen && (
              <>
                <div
                  className="fixed inset-0 z-10"
                  onClick={() => setMenuOpen(false)}
                  aria-hidden
                />
                <div className="absolute right-0 z-20 mt-1 w-52 animate-slide-down rounded-lg border border-line bg-surface py-1 shadow-pop">
                  <Link
                    to="/parent/profile"
                    onClick={() => setMenuOpen(false)}
                    className="flex items-center gap-2 px-3 py-2 text-xs text-ink-muted transition hover:bg-brand-tint hover:text-brand"
                  >
                    <UserRound size={14} /> My profile
                  </Link>
                  <button
                    onClick={() => void logout()}
                    className="flex w-full items-center gap-2 px-3 py-2 text-xs text-danger transition hover:bg-danger/5"
                  >
                    <LogOut size={14} /> Log out
                  </button>
                </div>
              </>
            )}
          </div>
        </header>

        <main
          id="parent-main"
          tabIndex={-1}
          className="flex-1 px-4 py-5 outline-none sm:px-6 sm:py-6"
        >
          <div className="mx-auto w-full max-w-[1200px]">
            <Outlet />
          </div>
        </main>
        <footer className="border-t border-line px-4 py-3 text-center text-2xs text-ink-faint sm:px-6">
          © {new Date().getFullYear()} Meridian Academy · Parent Portal
        </footer>
      </div>
    </div>
  );
}
