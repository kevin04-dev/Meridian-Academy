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
import type { AuthUser, LoginResponse } from "../types";

export interface ParentChild {
  id: string;
  firstName: string;
  lastName: string;
  admissionNumber: string;
  photoUrl?: string | null;
  status: string;
  class?: { id: string; name: string } | null;
  relationship: string;
}

interface ParentSession {
  user: AuthUser;
  parent: { id: string; firstName: string; lastName: string; phone: string };
  children: ParentChild[];
}

interface ParentContextValue {
  user: AuthUser | null;
  parent: ParentSession["parent"] | null;
  children: ParentChild[];
  loading: boolean;
  error: string | null;
  selectedChildId: string | null;
  selectChild: (id: string) => void;
  selectedChild: ParentChild | null;
  login: (identifier: string, password: string) => Promise<LoginResponse>;
  register: (payload: unknown) => Promise<LoginResponse>;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
}

const ParentContext = createContext<ParentContextValue | null>(null);

const SELECTED_KEY = "meridian_parent_child";

export function ParentProvider({ children: node }: { children: ReactNode }) {
  const [session, setSession] = useState<ParentSession | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedChildId, setSelectedChildId] = useState<string | null>(() =>
    localStorage.getItem(SELECTED_KEY),
  );

  const refresh = useCallback(async () => {
    if (!tokenStore.access) {
      setSession(null);
      setLoading(false);
      return;
    }
    // Only a parent session should call the parent API. Staff and student
    // sessions are not parent accounts, so probing would just 404.
    const raw = localStorage.getItem("meridian_parent_session");
    if (raw !== "1") {
      setSession(null);
      setLoading(false);
      return;
    }
    try {
      const data = await apiGet<ParentSession>("/parent/session");
      setSession(data);
      setError(null);
      // Keep a valid selection when children change.
      const stored = localStorage.getItem(SELECTED_KEY);
      if (!stored || !data.children.some((c) => c.id === stored)) {
        const first = data.children[0]?.id ?? null;
        setSelectedChildId(first);
        if (first) localStorage.setItem(SELECTED_KEY, first);
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not load your account",
      );
      setSession(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const login = useCallback(
    async (identifier: string, password: string) => {
      const data = await apiPost<LoginResponse>(
        "/auth/login",
        { identifier, password },
        { anonymous: true },
      );
      tokenStore.set(data.accessToken, data.refreshToken);
      localStorage.setItem("meridian_parent_session", "1");
      await refresh();
      return data;
    },
    [refresh],
  );

  const register = useCallback(
    async (payload: unknown) => {
      const data = await apiPost<LoginResponse>("/parent/register", payload, {
        anonymous: true,
      });
      tokenStore.set(data.accessToken, data.refreshToken);
      localStorage.setItem("meridian_parent_session", "1");
      await refresh();
      return data;
    },
    [refresh],
  );

  const logout = useCallback(async () => {
    try {
      await apiPost(
        "/auth/logout",
        { refreshToken: tokenStore.refresh },
        { anonymous: true },
      );
    } catch {
      /* best effort */
    }
    tokenStore.clear();
    localStorage.removeItem(SELECTED_KEY);
    localStorage.removeItem("meridian_parent_session");
    setSession(null);
    setSelectedChildId(null);
  }, []);

  const selectChild = useCallback((id: string) => {
    setSelectedChildId(id);
    localStorage.setItem(SELECTED_KEY, id);
  }, []);

  const value = useMemo<ParentContextValue>(() => {
    const selectedChild =
      session?.children.find((c) => c.id === selectedChildId) ??
      session?.children[0] ??
      null;
    return {
      user: session?.user ?? null,
      parent: session?.parent ?? null,
      children: session?.children ?? [],
      loading,
      error,
      selectedChildId: selectedChild?.id ?? null,
      selectChild,
      selectedChild,
      login,
      register,
      logout,
      refresh,
    };
  }, [
    session,
    loading,
    error,
    selectedChildId,
    selectChild,
    login,
    register,
    logout,
    refresh,
  ]);

  return <ParentContext.Provider value={value}>{node}</ParentContext.Provider>;
}

export function useParent() {
  const ctx = useContext(ParentContext);
  if (!ctx) throw new Error("useParent must be used inside ParentProvider");
  return ctx;
}
