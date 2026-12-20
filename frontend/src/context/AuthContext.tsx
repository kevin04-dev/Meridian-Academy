import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { apiGet, apiPost, tokenStore } from "../services/api";
import type { AuthUser, LoginResponse, Role } from "../types";

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  login: (identifier: string, password: string) => Promise<LoginResponse>;
  logout: () => Promise<void>;
  /** Administrator-only: switch the effective dashboard role. */
  previewRole: (role: Role | null) => Promise<void>;
  refreshUser: () => Promise<void>;
  hasRole: (...roles: Role[]) => boolean;
  isAdmin: boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);

  const refreshUser = useCallback(async () => {
    if (!tokenStore.access) {
      setUser(null);
      setLoading(false);
      return;
    }
    try {
      const data = await apiGet<{ user: AuthUser }>("/auth/me");
      setUser(data.user);
    } catch {
      tokenStore.clear();
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshUser();
  }, [refreshUser]);

  const login = useCallback(async (identifier: string, password: string) => {
    const data = await apiPost<LoginResponse>(
      "/auth/login",
      { identifier, password },
      { anonymous: true },
    );
    tokenStore.set(data.accessToken, data.refreshToken);
    setUser(data.user);
    return data;
  }, []);

  const logout = useCallback(async () => {
    const refreshToken = tokenStore.refresh;
    try {
      await apiPost("/auth/logout", { refreshToken }, { anonymous: true });
    } catch {
      /* best effort */
    }
    tokenStore.clear();
    setUser(null);
  }, []);

  const previewRole = useCallback(async (role: Role | null) => {
    const data = await apiPost<{ accessToken: string; user: AuthUser }>(
      "/auth/preview-role",
      { role },
    );
    tokenStore.set(data.accessToken);
    setUser(data.user);
  }, []);

  const hasRole = useCallback(
    (...roles: Role[]) => {
      if (!user) return false;
      if (user.roles.includes("ADMINISTRATOR")) return true;
      return roles.includes(user.role);
    },
    [user],
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      loading,
      login,
      logout,
      previewRole,
      refreshUser,
      hasRole,
      isAdmin: !!user?.roles.includes("ADMINISTRATOR"),
    }),
    [user, loading, login, logout, previewRole, refreshUser, hasRole],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
