import type { ReactNode } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { Loader2, ShieldAlert } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import type { Role } from "../types";
import { Button } from "../components/ui";
import { Link } from "react-router-dom";

export function FullPageLoader() {
  return (
    <div className="grid min-h-screen place-items-center bg-canvas">
      <div className="flex flex-col items-center gap-3">
        <Loader2 size={26} className="animate-spin text-brand" />
        <p className="text-xs font-medium text-ink-muted">
          Loading your workspace…
        </p>
      </div>
    </div>
  );
}

/** Requires an authenticated session. */
export function RequireAuth({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  const location = useLocation();

  if (loading) return <FullPageLoader />;
  if (!user)
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  return <>{children}</>;
}

/** Requires one of the given roles. Administrators always pass. */
export function RequireRole({
  roles,
  children,
}: {
  roles: Role[];
  children: ReactNode;
}) {
  const { user, loading, isAdmin } = useAuth();

  if (loading) return <FullPageLoader />;
  if (!user) return <Navigate to="/login" replace />;
  if (isAdmin || roles.includes(user.role)) return <>{children}</>;

  return (
    <div className="card mx-auto mt-10 max-w-md p-8 text-center">
      <div className="mx-auto mb-3 grid h-12 w-12 place-items-center rounded-full bg-danger/10 text-danger">
        <ShieldAlert size={22} />
      </div>
      <h2 className="text-base font-semibold">Access restricted</h2>
      <p className="mt-1.5 text-xs leading-relaxed text-ink-muted">
        Your role does not have permission to view this page. If you believe
        this is an error, contact the school administrator.
      </p>
      <Link to="/app" className="mt-5 inline-block">
        <Button variant="secondary" size="sm">
          Back to dashboard
        </Button>
      </Link>
    </div>
  );
}

/** Redirects signed-in users away from the login page. */
export function RedirectIfAuthed({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return <FullPageLoader />;
  if (user) return <Navigate to="/app" replace />;
  return <>{children}</>;
}
