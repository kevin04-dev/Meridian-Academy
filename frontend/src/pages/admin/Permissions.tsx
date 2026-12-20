import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Info, RotateCcw, Search, ShieldCheck, UserCog } from "lucide-react";
import {
  apiDelete,
  apiGet,
  apiList,
  apiRequest,
  qs,
  RequestError,
} from "../../services/api";
import {
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  LoadingSkeleton,
  Modal,
  PageHeader,
  Tabs,
  useToast,
} from "../../components/ui";
import { roleLabels } from "../../config/navigation";
import type { Paginated, Role } from "../../types";

/**
 * Permissions console — system administrator only.
 *
 * Shows the built-in default for every (role, permission) pair and lets the
 * system administrator override it. A user-specific override can then beat the
 * role override. The server resolves the same precedence, so what this page
 * shows is what the API enforces.
 */

interface MatrixResponse {
  defaults: Record<string, string[]>;
  roleOverrides: {
    id: string;
    role: Role;
    permission: string;
    allowed: boolean;
  }[];
  userOverrides: {
    id: string;
    userId: string;
    user: { id: string; name: string; email: string; role: Role };
    permission: string;
    allowed: boolean;
    createdAt: string;
  }[];
  note: string;
}

interface DirectoryUser {
  id: string;
  name: string;
  email: string;
  role: Role;
  isActive: boolean;
}

const ROLE_ORDER: Role[] = [
  "SUPER_ADMINISTRATOR",
  "ADMINISTRATOR",
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
  "ACADEMIC_HOD",
  "DEPARTMENT_HOD",
  "SENIOR_TEACHER",
  "CLASS_TEACHER",
  "TEACHER",
  "GAMES_TEACHER",
  "LIBRARIAN",
  "ADMISSION_OFFICER",
  "BURSAR",
  "TRANSPORT_MANAGER",
  "HR_MANAGER",
  "STOREKEEPER",
  "NON_TEACHING_STAFF",
  "STUDENT",
  "PARENT",
];

export default function Permissions() {
  const { push } = useToast();
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<"roles" | "users">("roles");
  const [role, setRole] = useState<Role>("TEACHER");
  const [filter, setFilter] = useState("");
  const [userModal, setUserModal] = useState<DirectoryUser | null>(null);
  const [search, setSearch] = useState("");

  const { data: matrix, isLoading } = useQuery({
    queryKey: ["permission-matrix"],
    queryFn: () => apiGet<MatrixResponse>("/admin/permissions/matrix"),
  });

  const { data: users } = useQuery({
    queryKey: ["directory", search],
    queryFn: () =>
      apiList<DirectoryUser>(
        `/users${qs({ search, pageSize: 50, isActive: true })}`,
      ),
    enabled: tab === "users",
  });

  const invalidate = () =>
    void queryClient.invalidateQueries({ queryKey: ["permission-matrix"] });

  const setRolePermission = useMutation({
    mutationFn: (input: { permission: string; allowed: boolean }) =>
      apiRequest(`/admin/permissions/roles/${role}`, {
        method: "PUT",
        body: input,
      }),
    onSuccess: () => {
      push(`${roleLabels[role]} permissions updated`);
      invalidate();
    },
    onError: (err) =>
      push(
        err instanceof RequestError ? err.message : "Could not update",
        "error",
      ),
  });

  const resetRole = useMutation({
    mutationFn: (permission: string) =>
      apiDelete(`/admin/permissions/roles/${role}/${permission}`),
    onSuccess: () => {
      push("Reset to the built-in default");
      invalidate();
    },
    onError: (err) =>
      push(
        err instanceof RequestError ? err.message : "Could not reset",
        "error",
      ),
  });

  const setUserPermission = useMutation({
    mutationFn: (input: {
      userId: string;
      permission: string;
      allowed: boolean;
    }) =>
      apiRequest(`/admin/permissions/users/${input.userId}`, {
        method: "PUT",
        body: { permission: input.permission, allowed: input.allowed },
      }),
    onSuccess: () => {
      push("User permission updated");
      invalidate();
    },
    onError: (err) =>
      push(
        err instanceof RequestError ? err.message : "Could not update",
        "error",
      ),
  });

  const resetUser = useMutation({
    mutationFn: (input: { userId: string; permission: string }) =>
      apiDelete(`/admin/permissions/users/${input.userId}/${input.permission}`),
    onSuccess: () => {
      push("Reset to the role's permissions");
      invalidate();
    },
    onError: (err) =>
      push(
        err instanceof RequestError ? err.message : "Could not reset",
        "error",
      ),
  });

  const permissions = useMemo(
    () => Object.keys(matrix?.defaults ?? {}).sort(),
    [matrix],
  );

  const overrideFor = (permission: string) =>
    matrix?.roleOverrides.find(
      (o) => o.role === role && o.permission === permission,
    ) ?? null;

  /** Effective state for the selected role, including any override. */
  const effective = (permission: string) => {
    const override = overrideFor(permission);
    if (override) return override.allowed;
    return matrix?.defaults[permission]?.includes(role) ?? false;
  };

  const userOverridesFor = (userId: string) =>
    (matrix?.userOverrides ?? []).filter((o) => o.userId === userId);

  const visible = permissions.filter((p) =>
    filter ? p.toLowerCase().includes(filter.toLowerCase()) : true,
  );

  return (
    <div>
      <PageHeader
        breadcrumb="People"
        title="Permissions"
        description="Decide what each role can do, and grant or deny a single account where policy requires it."
      />

      <Card>
        <div className="border-b border-line px-3 pt-1">
          <Tabs
            tabs={[
              { value: "roles", label: "By role" },
              { value: "users", label: "By user" },
            ]}
            value={tab}
            onChange={setTab}
          />
        </div>

        {isLoading ? (
          <LoadingSkeleton rows={8} />
        ) : tab === "roles" ? (
          <>
            <div className="flex flex-wrap items-center gap-2 border-b border-line p-3">
              <div className="relative w-full sm:w-60">
                <Search
                  size={15}
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-faint"
                />
                <input
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                  placeholder="Filter permissions…"
                  className="field-input pl-9"
                />
              </div>
              <p className="ml-auto flex items-center gap-1.5 text-2xs text-ink-muted">
                <Info size={12} />
                {matrix?.note}
              </p>
            </div>

            <div className="scroll-x flex gap-1 border-b border-line px-3 py-2">
              {ROLE_ORDER.filter((r) => r !== "SUPER_ADMINISTRATOR").map(
                (r) => (
                  <button
                    key={r}
                    onClick={() => setRole(r)}
                    className={`whitespace-nowrap rounded-md px-2.5 py-1.5 text-2xs font-semibold transition ${
                      role === r
                        ? "bg-brand text-white"
                        : "bg-canvas text-ink-muted hover:text-ink"
                    }`}
                  >
                    {roleLabels[r]}
                  </button>
                ),
              )}
            </div>

            <ul className="divide-y divide-line">
              {visible.map((permission) => {
                const override = overrideFor(permission);
                const isOn = effective(permission);
                const isLocked = permission === "admin.accounts";
                return (
                  <li
                    key={permission}
                    className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="font-mono text-xs font-semibold text-ink">
                          {permission}
                        </p>
                        {override && (
                          <Badge tone={override.allowed ? "success" : "danger"}>
                            Override
                          </Badge>
                        )}
                        {isLocked && <Badge tone="gold">Locked</Badge>}
                      </div>
                      <p className="text-2xs text-ink-muted">
                        {permission.replace(".", " — ")}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      {override && (
                        <Button
                          size="sm"
                          variant="ghost"
                          icon={<RotateCcw size={13} />}
                          onClick={() => resetRole.mutate(permission)}
                        >
                          Reset
                        </Button>
                      )}
                      <label className="flex cursor-pointer items-center gap-2 text-2xs font-semibold text-ink-muted">
                        <input
                          type="checkbox"
                          checked={isOn}
                          disabled={isLocked || setRolePermission.isPending}
                          onChange={(e) =>
                            setRolePermission.mutate({
                              permission,
                              allowed: e.target.checked,
                            })
                          }
                          className="h-4 w-4 rounded border-line text-brand focus:ring-brand disabled:opacity-40"
                        />
                        {isOn ? "Allowed" : "Denied"}
                      </label>
                    </div>
                  </li>
                );
              })}
            </ul>
          </>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2 border-b border-line p-3">
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search users…"
                className="field-input w-full sm:w-64"
              />
            </div>
            {!users?.data.length ? (
              <EmptyState
                illustration="students"
                title="No users found"
                message="Try a different search."
              />
            ) : (
              <ul className="divide-y divide-line">
                {users.data.map((user) => {
                  const overrides = userOverridesFor(user.id);
                  return (
                    <li
                      key={user.id}
                      className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-ink">{user.name}</p>
                        <p className="text-2xs text-ink-muted">
                          {user.email} · {roleLabels[user.role]}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        {overrides.length > 0 && (
                          <Badge tone="info">
                            {overrides.length} override
                            {overrides.length === 1 ? "" : "s"}
                          </Badge>
                        )}
                        <Button
                          size="sm"
                          variant="secondary"
                          icon={<UserCog size={13} />}
                          onClick={() => setUserModal(user)}
                        >
                          Manage
                        </Button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </>
        )}
      </Card>

      <Modal
        open={Boolean(userModal)}
        onClose={() => setUserModal(null)}
        title={userModal ? userModal.name : ""}
        description={
          userModal
            ? `${roleLabels[userModal.role]} · individual overrides beat the role's permissions`
            : undefined
        }
        size="lg"
        footer={
          <Button variant="secondary" onClick={() => setUserModal(null)}>
            Close
          </Button>
        }
      >
        {userModal && (
          <div className="space-y-2">
            <CardHeader
              title="Permissions"
              description="Tick to grant, clear to reset to the role default."
            />
            <ul className="max-h-[50vh] divide-y divide-line overflow-y-auto rounded-lg border border-line">
              {permissions.map((permission) => {
                const override = (matrix?.userOverrides ?? []).find(
                  (o) =>
                    o.userId === userModal.id && o.permission === permission,
                );
                const fromRole =
                  matrix?.defaults[permission]?.includes(userModal.role) ??
                  false;
                const current = override ? override.allowed : fromRole;
                const locked = permission === "admin.accounts";
                return (
                  <li
                    key={permission}
                    className="flex items-center justify-between gap-3 px-3 py-2"
                  >
                    <div>
                      <p className="font-mono text-2xs font-semibold text-ink">
                        {permission}
                      </p>
                      <p className="text-2xs text-ink-faint">
                        Role default: {fromRole ? "allowed" : "denied"}
                        {override ? " · overridden" : ""}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {override && (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() =>
                            resetUser.mutate({
                              userId: userModal.id,
                              permission,
                            })
                          }
                        >
                          Reset
                        </Button>
                      )}
                      <input
                        type="checkbox"
                        checked={current}
                        disabled={locked}
                        onChange={(e) =>
                          setUserPermission.mutate({
                            userId: userModal.id,
                            permission,
                            allowed: e.target.checked,
                          })
                        }
                        className="h-4 w-4 rounded border-line text-brand focus:ring-brand disabled:opacity-40"
                      />
                    </div>
                  </li>
                );
              })}
            </ul>
            <p className="flex items-center gap-1.5 pt-1 text-2xs text-ink-muted">
              <ShieldCheck size={12} />
              Every change here is written to the audit log.
            </p>
          </div>
        )}
      </Modal>
    </div>
  );
}

export type { Paginated };
