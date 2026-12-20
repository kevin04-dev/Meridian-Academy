import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { KeyRound, Plus, ShieldCheck, UserCheck, UserX } from "lucide-react";
import {
  apiList,
  apiPatch,
  apiPost,
  qs,
  RequestError,
} from "../../services/api";
import { DataTable, type Column } from "../../components/data/DataTable";
import { Avatar } from "../../components/ui/Avatar";
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  Field,
  Input,
  Modal,
  PageHeader,
  Pagination,
  SearchInput,
  Select,
  StatusBadge,
  useToast,
} from "../../components/ui";
import { formatDateTime, initials, titleCase } from "../../lib/utils";
import type { Role } from "../../types";

const ROLES: Role[] = [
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
  "NON_TEACHING_STAFF",
  "STUDENT",
];

interface UserRow {
  id: string;
  name: string;
  email: string;
  role: Role;
  isActive: boolean;
  lastLoginAt?: string | null;
  createdAt: string;
  staff?: { staffNumber: string; jobTitle?: string | null } | null;
  student?: { admissionNumber: string; class?: { name: string } | null } | null;
}

export default function Users() {
  const { push } = useToast();
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [role, setRole] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [resetTarget, setResetTarget] = useState<UserRow | null>(null);
  const [newPassword, setNewPassword] = useState("");
  const [confirmToggle, setConfirmToggle] = useState<UserRow | null>(null);

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["users", page, search, role],
    queryFn: () =>
      apiList<UserRow>(`/users${qs({ page, pageSize: 20, search, role })}`),
  });

  const toggleActive = useMutation({
    mutationFn: (u: UserRow) =>
      apiPost(`/users/${u.id}/${u.isActive ? "deactivate" : "activate"}`),
    onSuccess: (_, u) => {
      push(`${u.name} ${u.isActive ? "deactivated" : "activated"}`);
      setConfirmToggle(null);
      void queryClient.invalidateQueries({ queryKey: ["users"] });
    },
    onError: (err) =>
      push(
        err instanceof RequestError
          ? err.message
          : "Could not update the account",
        "error",
      ),
  });

  const resetPassword = useMutation({
    mutationFn: ({ id, password }: { id: string; password: string }) =>
      apiPost(`/users/${id}/reset-password`, { password }),
    onSuccess: () => {
      push("Password reset. The user must change it at next sign-in.");
      setResetTarget(null);
      setNewPassword("");
    },
    onError: (err) =>
      push(
        err instanceof RequestError
          ? err.message
          : "Could not reset the password",
        "error",
      ),
  });

  const columns: Column<UserRow>[] = [
    {
      key: "name",
      header: "User",
      render: (u) => (
        <div className="flex items-center gap-2.5">
          <Avatar name={u.name} size="sm" />
          <div className="min-w-0">
            <p className="truncate font-semibold text-ink">{u.name}</p>
            <p className="truncate text-2xs text-ink-muted">{u.email}</p>
          </div>
        </div>
      ),
    },
    {
      key: "role",
      header: "Role",
      render: (u) => <Badge tone="brand">{titleCase(u.role)}</Badge>,
    },
    {
      key: "identifier",
      header: "Identifier",
      render: (u) => (
        <span className="font-mono text-2xs">
          {u.staff?.staffNumber ?? u.student?.admissionNumber ?? "—"}
        </span>
      ),
    },
    {
      key: "lastLoginAt",
      header: "Last sign-in",
      render: (u) => (
        <span className="text-xs text-ink-muted">
          {u.lastLoginAt ? formatDateTime(u.lastLoginAt) : "Never"}
        </span>
      ),
    },
    {
      key: "status",
      header: "Status",
      render: (u) => (
        <StatusBadge status={u.isActive ? "ACTIVE" : "INACTIVE"} />
      ),
    },
    {
      key: "actions",
      header: "",
      align: "right",
      render: (u) => (
        <div className="flex justify-end gap-1">
          <button
            onClick={() => setResetTarget(u)}
            className="icon-btn h-7 w-7"
            title="Reset password"
            aria-label="Reset password"
          >
            <KeyRound size={14} />
          </button>
          <button
            onClick={() => setConfirmToggle(u)}
            className={`icon-btn h-7 w-7 ${u.isActive ? "hover:text-danger" : "hover:text-success"}`}
            title={u.isActive ? "Deactivate" : "Activate"}
            aria-label={u.isActive ? "Deactivate account" : "Activate account"}
          >
            {u.isActive ? <UserX size={14} /> : <UserCheck size={14} />}
          </button>
        </div>
      ),
    },
  ];

  return (
    <div>
      <PageHeader
        breadcrumb="People"
        title="User accounts"
        description="Provision accounts, assign roles and control access."
        actions={
          <Button icon={<Plus size={16} />} onClick={() => setCreateOpen(true)}>
            Create account
          </Button>
        }
      />

      <Card>
        <div className="flex flex-wrap items-center gap-2 border-b border-line p-3">
          <SearchInput
            value={search}
            onChange={(v) => {
              setSearch(v);
              setPage(1);
            }}
            placeholder="Search name or email…"
            className="w-full sm:w-64"
          />
          <Select
            value={role}
            onChange={(e) => {
              setRole(e.target.value);
              setPage(1);
            }}
            className="w-full sm:w-48"
          >
            <option value="">All roles</option>
            {ROLES.map((r) => (
              <option key={r} value={r}>
                {titleCase(r)}
              </option>
            ))}
          </Select>
        </div>
        <DataTable
          columns={columns}
          rows={data?.data ?? []}
          rowKey={(u) => u.id}
          loading={isLoading}
          error={error ? (error as Error).message : null}
          onRetry={() => void refetch()}
          emptyTitle="No accounts found"
          footer={
            data && (
              <Pagination
                page={data.meta.page}
                totalPages={data.meta.totalPages}
                total={data.meta.total}
                pageSize={data.meta.pageSize}
                onPage={setPage}
              />
            )
          }
        />
      </Card>

      <CreateUserModal open={createOpen} onClose={() => setCreateOpen(false)} />

      <Modal
        open={!!resetTarget}
        onClose={() => setResetTarget(null)}
        title="Reset password"
        description={
          resetTarget ? `Set a new password for ${resetTarget.name}` : ""
        }
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setResetTarget(null)}>
              Cancel
            </Button>
            <Button
              disabled={newPassword.length < 8}
              loading={resetPassword.isPending}
              onClick={() =>
                resetTarget &&
                resetPassword.mutate({
                  id: resetTarget.id,
                  password: newPassword,
                })
              }
            >
              Reset password
            </Button>
          </>
        }
      >
        <Field
          label="New password"
          hint="Minimum 8 characters. The user must change it at next sign-in."
          required
        >
          <Input
            type="password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
          />
        </Field>
      </Modal>

      <ConfirmDialog
        open={!!confirmToggle}
        onClose={() => setConfirmToggle(null)}
        onConfirm={() => confirmToggle && toggleActive.mutate(confirmToggle)}
        title={
          confirmToggle?.isActive ? "Deactivate account" : "Activate account"
        }
        message={
          confirmToggle?.isActive
            ? `${confirmToggle.name} will be signed out and unable to sign in until reactivated.`
            : `${confirmToggle?.name} will be able to sign in again.`
        }
        confirmLabel={confirmToggle?.isActive ? "Deactivate" : "Activate"}
        tone={confirmToggle?.isActive ? "danger" : "primary"}
        loading={toggleActive.isPending}
      />
    </div>
  );
}

function CreateUserModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const { push } = useToast();
  const queryClient = useQueryClient();
  const [form, setForm] = useState({
    name: "",
    email: "",
    password: "",
    role: "TEACHER" as Role,
  });
  const [error, setError] = useState("");

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    try {
      await apiPost("/users", form);
      push("Account created");
      void queryClient.invalidateQueries({ queryKey: ["users"] });
      onClose();
      setForm({ name: "", email: "", password: "", role: "TEACHER" });
    } catch (err) {
      setError(
        err instanceof RequestError
          ? err.message
          : "Could not create the account",
      );
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Create an account"
      description="Accounts are provisioned by administrators only — there is no public registration."
      size="md"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={submit} icon={<ShieldCheck size={15} />}>
            Create account
          </Button>
        </>
      }
    >
      <form onSubmit={submit} className="space-y-3.5">
        <Field label="Full name" required>
          <Input
            value={form.name}
            onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
            required
          />
        </Field>
        <Field label="Email address" required>
          <Input
            type="email"
            value={form.email}
            onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
            required
          />
        </Field>
        <Field
          label="Temporary password"
          hint="Minimum 8 characters. The user must change it at first sign-in."
          required
        >
          <Input
            type="password"
            value={form.password}
            onChange={(e) =>
              setForm((f) => ({ ...f, password: e.target.value }))
            }
            required
            minLength={8}
          />
        </Field>
        <Field label="Role" required>
          <Select
            value={form.role}
            onChange={(e) =>
              setForm((f) => ({ ...f, role: e.target.value as Role }))
            }
          >
            {ROLES.filter((r) => r !== "STUDENT").map((r) => (
              <option key={r} value={r}>
                {titleCase(r)}
              </option>
            ))}
          </Select>
        </Field>
        {error && <p className="text-xs font-medium text-danger">{error}</p>}
      </form>
    </Modal>
  );
}

