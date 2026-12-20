import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CheckCircle2,
  Clock,
  LogIn,
  LogOut,
  ShieldCheck,
  UserCheck,
  XCircle,
} from "lucide-react";
import { apiGet, apiList, apiPost, qs, RequestError } from "../../services/api";
import { StatCard, StatGrid } from "../../components/data/StatCard";
import { DataTable, type Column } from "../../components/data/DataTable";
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  Field,
  Input,
  LoadingSkeleton,
  Modal,
  PageHeader,
  Pagination,
  SearchInput,
  Select,
  StatusBadge,
  Tabs,
  Textarea,
  useToast,
} from "../../components/ui";
import { formatDate, formatDateTime } from "../../lib/utils";

export default function Visitors() {
  const [tab, setTab] = useState<"register" | "on-site">("register");
  const queryClient = useQueryClient();
  const { push } = useToast();
  const [addOpen, setAddOpen] = useState(false);
  const [deny, setDeny] = useState<string | null>(null);
  const [reason, setReason] = useState("");

  const { data: summary } = useQuery({
    queryKey: ["visitors", "summary"],
    queryFn: () => apiGet<any>("/visitors/summary"),
  });

  const act = useMutation({
    mutationFn: ({ id, action }: { id: string; action: string }) =>
      action === "deny"
        ? apiPost(`/visitors/${id}/deny`, { reason: reason || "Not specified" })
        : apiPost(`/visitors/${id}/${action}`),
    onSuccess: (_r, vars) => {
      push(
        vars.action === "approve"
          ? "Visitor approved"
          : vars.action === "check-in"
            ? "Visitor checked in"
            : vars.action === "check-out"
              ? "Visitor checked out"
              : "Visitor denied",
      );
      setDeny(null);
      setReason("");
      void queryClient.invalidateQueries({ queryKey: ["visitors"] });
    },
    onError: (err) =>
      push(
        err instanceof RequestError
          ? err.message
          : "Could not update the visitor",
        "error",
      ),
  });

  return (
    <div>
      <PageHeader
        breadcrumb="Operations"
        title="Visitors"
        description="Registration, approval, check-in and check-out with a security record of every visit."
        actions={
          <Button
            icon={<UserCheck size={15} />}
            onClick={() => setAddOpen(true)}
          >
            Register visitor
          </Button>
        }
      />

      <StatGrid>
        <StatCard
          label="Today's visitors"
          value={summary?.todayCount ?? 0}
          icon={UserCheck}
        />
        <StatCard
          label="Currently on site"
          value={summary?.onSite ?? 0}
          icon={LogIn}
          tone={summary?.onSite ? "brand" : "success"}
        />
        <StatCard
          label="Awaiting approval"
          value={summary?.pending ?? 0}
          icon={Clock}
          tone={summary?.pending ? "warning" : "success"}
        />
        <StatCard
          label="Security"
          value="Controlled access"
          icon={ShieldCheck}
          tone="neutral"
        />
      </StatGrid>

      <Card className="mt-4">
        <div className="px-3 pt-1">
          <Tabs
            tabs={[
              { value: "register", label: "Visitor log" },
              { value: "on-site", label: "Currently on site" },
            ]}
            value={tab}
            onChange={setTab}
          />
        </div>
        {tab === "register" ? (
          <VisitorLog
            onAction={(id, action) =>
              action === "deny" ? setDeny(id) : act.mutate({ id, action })
            }
          />
        ) : (
          <OnSite onAction={(id, action) => act.mutate({ id, action })} />
        )}
      </Card>

      <RegisterDialog
        open={addOpen}
        onClose={() => setAddOpen(false)}
        onDone={() => {
          push("Visitor registered");
          void queryClient.invalidateQueries({ queryKey: ["visitors"] });
        }}
      />
      <ConfirmDialog
        open={!!deny}
        onClose={() => setDeny(null)}
        onConfirm={() => deny && act.mutate({ id: deny, action: "deny" })}
        loading={act.isPending}
        title="Deny entry"
        message="The visitor will be recorded as denied. Add a reason below if you wish."
        confirmLabel="Deny entry"
      />
      {deny && (
        <div className="fixed inset-x-0 bottom-4 z-[70] mx-auto max-w-md px-4">
          <Textarea
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Reason for denial"
            rows={2}
            className="bg-surface shadow-pop"
          />
        </div>
      )}
    </div>
  );
}

function VisitorLog({
  onAction,
}: {
  onAction: (id: string, action: string) => void;
}) {
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["visitors", "log", page, search, status],
    queryFn: () =>
      apiList<any>(`/visitors${qs({ page, pageSize: 20, search, status })}`),
  });

  const columns: Column<any>[] = [
    {
      key: "name",
      header: "Visitor",
      render: (v) => (
        <div>
          <p className="font-semibold">{v.name}</p>
          <p className="text-2xs text-ink-muted">
            {v.phone}
            {v.organisation ? ` · ${v.organisation}` : ""}
          </p>
        </div>
      ),
    },
    {
      key: "purpose",
      header: "Purpose",
      render: (v) => <span className="text-xs">{v.purpose}</span>,
    },
    {
      key: "personVisited",
      header: "Visiting",
      render: (v) => (
        <div className="text-xs">
          <p>{v.personVisited}</p>
          {v.student && (
            <p className="text-ink-muted">
              {v.student.firstName} {v.student.lastName}
            </p>
          )}
        </div>
      ),
    },
    {
      key: "checkInAt",
      header: "In / out",
      render: (v) => (
        <div className="text-2xs text-ink-muted">
          <p>{v.checkInAt ? formatDateTime(v.checkInAt) : "—"}</p>
          <p>{v.checkOutAt ? formatDateTime(v.checkOutAt) : ""}</p>
        </div>
      ),
    },
    {
      key: "status",
      header: "Status",
      render: (v) => <StatusBadge status={v.status} />,
    },
    {
      key: "actions",
      header: "",
      render: (v) => (
        <div className="flex gap-1" onClick={(e) => e.stopPropagation()}>
          {v.status === "PENDING" && (
            <>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => onAction(v.id, "approve")}
              >
                <CheckCircle2 size={13} /> Approve
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => onAction(v.id, "deny")}
              >
                <XCircle size={13} /> Deny
              </Button>
            </>
          )}
          {v.status === "APPROVED" && (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => onAction(v.id, "check-in")}
            >
              <LogIn size={13} /> Check in
            </Button>
          )}
          {v.status === "CHECKED_IN" && (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => onAction(v.id, "check-out")}
            >
              <LogOut size={13} /> Check out
            </Button>
          )}
        </div>
      ),
    },
  ];

  return (
    <>
      <div className="flex flex-wrap gap-2 border-b border-line p-3">
        <SearchInput
          value={search}
          onChange={(v) => {
            setSearch(v);
            setPage(1);
          }}
          placeholder="Search name, phone or purpose…"
          className="w-full sm:w-64"
        />
        <Select
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            setPage(1);
          }}
          className="w-44"
        >
          <option value="">All statuses</option>
          {["PENDING", "APPROVED", "CHECKED_IN", "CHECKED_OUT", "DENIED"].map(
            (s) => (
              <option key={s} value={s}>
                {s.replace("_", " ")}
              </option>
            ),
          )}
        </Select>
      </div>
      <DataTable
        columns={columns}
        rows={data?.data ?? []}
        rowKey={(v) => v.id}
        loading={isLoading}
        error={error ? (error as Error).message : null}
        onRetry={() => void refetch()}
        emptyTitle="No visitors recorded"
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
    </>
  );
}

function OnSite({
  onAction,
}: {
  onAction: (id: string, action: string) => void;
}) {
  const { data, isLoading } = useQuery({
    queryKey: ["visitors", "on-site"],
    queryFn: () => apiGet<any[]>("/visitors/on-site"),
    refetchInterval: 30_000,
  });

  if (isLoading) return <LoadingSkeleton rows={3} />;
  if (!data?.length)
    return (
      <EmptyState
        title="Nobody is on site"
        message="Checked-in visitors appear here and refresh automatically."
        illustration="students"
      />
    );

  return (
    <ul className="divide-y divide-line/70">
      {data.map((v) => (
        <li
          key={v.id}
          className="flex flex-wrap items-center justify-between gap-2 px-4 py-3"
        >
          <div>
            <p className="text-[13px] font-semibold">{v.name}</p>
            <p className="text-2xs text-ink-muted">
              {v.purpose} · since {formatDateTime(v.checkInAt)}
              {v.badgeNumber ? ` · badge ${v.badgeNumber}` : ""}
            </p>
          </div>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => onAction(v.id, "check-out")}
          >
            <LogOut size={13} /> Check out
          </Button>
        </li>
      ))}
    </ul>
  );
}

function RegisterDialog({
  open,
  onClose,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  onDone: () => void;
}) {
  const [form, setForm] = useState({
    name: "",
    phone: "",
    idNumber: "",
    purpose: "",
    personVisited: "",
    studentId: "",
  });
  const [error, setError] = useState("");

  const { data: students } = useQuery({
    queryKey: ["students", "picker"],
    queryFn: () => apiList<any>(`/students${qs({ pageSize: 200 })}`),
    enabled: open,
  });

  const save = useMutation({
    mutationFn: () =>
      apiPost("/visitors", {
        name: form.name,
        phone: form.phone,
        idNumber: form.idNumber || undefined,
        purpose: form.purpose,
        personVisited: form.personVisited,
        studentId: form.studentId || undefined,
      }),
    onSuccess: () => {
      onDone();
      onClose();
      setForm({
        name: "",
        phone: "",
        idNumber: "",
        purpose: "",
        personVisited: "",
        studentId: "",
      });
    },
    onError: (err) =>
      setError(
        err instanceof RequestError ? err.message : "Could not register",
      ),
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Register a visitor"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            loading={save.isPending}
            onClick={() => {
              setError("");
              if (form.name.trim().length < 2)
                return setError("Enter the visitor's name");
              if (form.phone.trim().length < 6)
                return setError("Enter a phone number");
              if (form.purpose.trim().length < 3)
                return setError("Enter the purpose of the visit");
              if (form.personVisited.trim().length < 2)
                return setError("Enter who they are visiting");
              save.mutate();
            }}
          >
            Register
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Visitor name" required>
            <Input
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
            />
          </Field>
          <Field label="Phone" required>
            <Input
              value={form.phone}
              onChange={(e) => setForm({ ...form, phone: e.target.value })}
            />
          </Field>
        </div>
        <Field label="ID number">
          <Input
            value={form.idNumber}
            onChange={(e) => setForm({ ...form, idNumber: e.target.value })}
          />
        </Field>
        <Field label="Purpose" required>
          <Input
            value={form.purpose}
            onChange={(e) => setForm({ ...form, purpose: e.target.value })}
          />
        </Field>
        <Field label="Person being visited" required>
          <Input
            value={form.personVisited}
            onChange={(e) =>
              setForm({ ...form, personVisited: e.target.value })
            }
          />
        </Field>
        <Field
          label="Student (optional)"
          hint="Linking a student notifies their guardian on check-in."
        >
          <Select
            value={form.studentId}
            onChange={(e) => setForm({ ...form, studentId: e.target.value })}
          >
            <option value="">Not a student visit</option>
            {students?.data.map((s) => (
              <option key={s.id} value={s.id}>
                {s.firstName} {s.lastName} — {s.admissionNumber}
              </option>
            ))}
          </Select>
        </Field>
        {error && (
          <p className="rounded-lg bg-danger/5 px-3 py-2 text-xs text-danger">
            {error}
          </p>
        )}
      </div>
    </Modal>
  );
}
