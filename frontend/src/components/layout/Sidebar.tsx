import { NavLink } from "react-router-dom";
import { ChevronLeft, GraduationCap, LogOut, X } from "lucide-react";
import { navForRole, roleLabels } from "../../config/navigation";
import { useAuth } from "../../context/AuthContext";
import { cn, initials } from "../../lib/utils";

export function Sidebar({
  open,
  onClose,
  collapsed,
  onToggleCollapse,
}: {
  open: boolean;
  onClose: () => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
}) {
  const { user, logout, isAdmin } = useAuth();
  if (!user) return null;

  const groups = navForRole(user.role, isAdmin);

  return (
    <>
      {open && (
        <div
          className="fixed inset-0 z-30 bg-[#0F241B]/40 lg:hidden"
          onClick={onClose}
          aria-hidden
        />
      )}

      <aside
        aria-label="Primary navigation"
        className={cn(
          "fixed inset-y-0 left-0 z-40 flex flex-col border-r border-line bg-surface transition-all duration-200",
          collapsed ? "w-[68px]" : "w-[248px]",
          open ? "translate-x-0" : "-translate-x-full lg:translate-x-0",
        )}
      >
        {/* Brand */}
        <div
          className={cn(
            "flex h-16 shrink-0 items-center gap-2.5 border-b border-line px-4",
            collapsed && "justify-center px-0",
          )}
        >
          <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-brand text-gold shadow-sm">
            <GraduationCap size={20} />
          </div>
          {!collapsed && (
            <div className="min-w-0 flex-1">
              <p className="truncate font-display text-[13px] font-extrabold tracking-wide text-brand">
                MERIDIAN
              </p>
              <p className="truncate text-2xs tracking-[0.18em] text-ink-faint">
                ACADEMY
              </p>
            </div>
          )}
          <button
            onClick={onClose}
            className="icon-btn lg:hidden"
            aria-label="Close menu"
          >
            <X size={18} />
          </button>
        </div>

        {/* Navigation — min-h-0 lets this flex child actually shrink and scroll
            instead of pushing the user footer out of the viewport. */}
        <nav className="min-h-0 flex-1 overflow-y-auto px-2.5 py-2">
          {groups.map((group) => (
            <div key={group.title}>
              {!collapsed && <p className="nav-caption">{group.title}</p>}
              {collapsed && (
                <div className="my-2 border-t border-line first:hidden" />
              )}
              <div className="space-y-0.5">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  return (
                    <NavLink
                      key={item.to}
                      to={item.to}
                      end={item.end}
                      onClick={onClose}
                      title={collapsed ? item.label : undefined}
                      className={({ isActive }) =>
                        cn(
                          "nav-item group/nav relative",
                          isActive && "nav-item-active",
                          collapsed && "justify-center px-0",
                        )
                      }
                    >
                      {({ isActive }) => (
                        <>
                          {/* Gold rail marks the active item. */}
                          <span
                            aria-hidden
                            className={cn(
                              "absolute left-0 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-r-full bg-gold transition-all duration-200",
                              isActive ? "opacity-100" : "opacity-0",
                            )}
                          />
                          <Icon
                            size={17}
                            className={cn(
                              "shrink-0 transition-transform duration-200",
                              isActive && "scale-110",
                            )}
                          />
                          {!collapsed && (
                            <span className="truncate">{item.label}</span>
                          )}
                          {/* Tooltip when the rail is collapsed. */}
                          {collapsed && (
                            <span className="rail-tip">{item.label}</span>
                          )}
                        </>
                      )}
                    </NavLink>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        {/* User footer */}
        <div className="shrink-0 border-t border-line p-2.5">
          <div
            className={cn(
              "flex items-center gap-2.5 rounded-lg px-2 py-2",
              collapsed && "justify-center px-0",
            )}
          >
            <div className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-brand-soft text-2xs font-bold text-brand">
              {initials(user.name)}
            </div>
            {!collapsed && (
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-semibold text-ink">
                  {user.name}
                </p>
                <p className="truncate text-2xs text-ink-muted">
                  {roleLabels[user.role]}
                </p>
              </div>
            )}
            {!collapsed && (
              <button
                onClick={() => void logout()}
                className="icon-btn h-7 w-7"
                aria-label="Log out"
                title="Log out"
              >
                <LogOut size={15} />
              </button>
            )}
          </div>
          <button
            onClick={onToggleCollapse}
            className="mt-1 hidden w-full items-center justify-center gap-1.5 rounded-lg py-1.5 text-2xs font-medium text-ink-faint transition hover:bg-brand-tint hover:text-brand lg:flex"
          >
            <ChevronLeft
              size={13}
              className={cn("transition-transform", collapsed && "rotate-180")}
            />
            {!collapsed && "Collapse"}
          </button>
        </div>
      </aside>
    </>
  );
}
