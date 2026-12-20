import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, ListChecks, Plus } from "lucide-react";
import {
  apiGet,
  apiList,
  apiPatch,
  apiPost,
  qs,
  RequestError,
} from "../../services/api";
import { useAuth } from "../../context/AuthContext";
import { DataTable, type Column } from "../../components/data/DataTable";
import {
  Badge,
  Button,
  Card,
  Field,
  Input,
  Modal,
  PageHeader,
  Pagination,
  Select,
  StatusBadge,
  Tabs,
  Textarea,
  useToast,
} from "../../components/ui";
import { formatDate, titleCase } from "../../lib/utils";
import type { StaffRequest, StaffTask } from "../../types";

export default function Tasks() {
  const [tab, setTab] = useState<"tasks" | "requests">("tasks");
  const { isAdmin, user } = useAuth();
  const canAssign =
    isAdmin ||
    [
      "PRINCIPAL",
      "DEPUTY_PRINCIPAL",
      "ACADEMIC_HOD",
      "DEPARTMENT_HOD",
    ].includes(user?.role ?? "");
  const [createOpen, setCreateOpen] = useState(false);

  return (
    <div>
      <PageHeader
        breadcrumb="Operations"
        title="Tasks & requests"
        description="Work assigned to staff and requests raised for support."
        actions={
          canAssign &&
          tab === "tasks" && (
            <Button
              icon={<Plus size={16} />}
              onClick={() => setCreateOpen(true)}
            >
              Assign task
            </Button>
          )
        }
      />

      <Card>
        <div className="px-3 pt-1">
          <Tabs
            tabs={[
              { value: "tasks", label: "Tasks" },
              { value: "requests", label: "Requests" },
            ]}
            value={tab}
            onChange={setTab}
          />
        </div>
        {tab === "tasks" ? <TasksTab /> : <RequestsTab />}
      </Card>

      {canAssign && (
        <CreateTaskModal
          open={createOpen}
          onClose={() => setCreateOpen(false)}
        />
      )}
    </div>
  );
}

function TasksTab() {
  const { push } = useToast();
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState("");

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["tasks", page, status],
    queryFn: () =>
      apiList<StaffTask>(
        `/staff-ops/tasks${qs({ page, pageSize: 20, status })}`,
      ),
  });

  const update = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) =>
      apiPatch(`/staff-ops/tasks/${id}`, { status }),
    onSuccess: () => {
      push("Task updated");
      void queryClient.invalidateQueries({ queryKey: ["tasks"] });
    },
    onError: (err) =>
      push(
        err instanceof RequestError ? err.message : "Could not update the task",
        "error",
      ),
  });

  const columns: Column<StaffTask>[] = [
    {
      key: "title",
      header: "Task",
      render: (t) => (
        <div>
          <p className="font-semibold text-ink">{t.title}</p>
          {t.description && (
            <p className="line-clamp-1 text-2xs text-ink-muted">
              {t.description}
            </p>
          )}
        </div>
      ),
    },
    {
      key: "assignedTo",
      header: "Assigned to",
      render: (t) => t.assignedTo?.name ?? "—",
    },
    {
      key: "priority",
      header: "Priority",
      render: (t) => (
        <Badge
          tone={
            t.priority === "URGENT"
              ? "danger"
              : t.priority === "HIGH"
                ? "warning"
                : "neutral"
          }
        >
          {titleCase(t.priority)}
        </Badge>
      ),
    },
    {
      key: "dueAt",
      header: "Due",
      render: (t) => <span className="text-xs">{formatDate(t.dueAt)}</span>,
    },
    {
      key: "status",
      header: "Status",
      render: (t) => <StatusBadge status={t.status} />,
    },
    {
      key: "actions",
      header: "",
      align: "right",
      render: (t) =>
        t.status !== "COMPLETED" && t.status !== "CANCELLED" ? (
          <Button
            size="sm"
            variant="secondary"
            icon={<CheckCircle2 size={13} />}
            onClick={() => update.mutate({ id: t.id, status: "COMPLETED" })}
          >
            Complete
          </Button>
        ) : null,
    },
  ];

  return (
    <>
      <div className="border-b border-line p-3">
        <Select
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            setPage(1);
          }}
          className="w-full sm:w-44"
        >
          <option value="">All statuses</option>
          <option value="ASSIGNED">Assigned</option>
          <option value="IN_PROGRESS">In progress</option>
          <option value="AWAITING_REVIEW">Awaiting review</option>
          <option value="COMPLETED">Completed</option>
        </Select>
      </div>
      <DataTable
        columns={columns}
        rows={data?.data ?? []}
        rowKey={(t) => t.id}
        loading={isLoading}
        error={error ? (error as Error).message : null}
        onRetry={() => void refetch()}
        emptyTitle="No tasks"
        emptyMessage="Assigned tasks will appear here."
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

function RequestsTab() {
  const { push } = useToast();
  const queryClient = useQueryClient();
  const [createOpen, setCreateOpen] = useState(false);

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["requests"],
    queryFn: () => apiGet<StaffRequest[]>("/staff-ops/requests"),
  });

  const columns: Column<StaffRequest>[] = [
    {
      key: "title",
      header: "Request",
      render: (r) => <span className="font-semibold text-ink">{r.title}</span>,
    },
    {
      key: "type",
      header: "Type",
      render: (r) => <Badge tone="neutral">{titleCase(r.type)}</Badge>,
    },
    {
      key: "raisedBy",
      header: "Raised by",
      render: (r) => r.raisedBy?.name ?? "—",
    },
    {
      key: "createdAt",
      header: "Date",
      render: (r) => <span className="text-xs">{formatDate(r.createdAt)}</span>,
    },
    {
      key: "status",
      header: "Status",
      render: (r) => <StatusBadge status={r.status} />,
    },
  ];

  return (
    <>
      <div className="flex justify-end border-b border-line p-3">
        <Button
          size="sm"
          icon={<Plus size={14} />}
          onClick={() => setCreateOpen(true)}
        >
          New request
        </Button>
      </div>
      <DataTable
        columns={columns}
        rows={data ?? []}
        rowKey={(r) => r.id}
        loading={isLoading}
        error={error ? (error as Error).message : null}
        onRetry={() => void refetch()}
        emptyTitle="No requests"
        emptyMessage="Submit a request for maintenance, supplies or leave."
        emptyAction={
          <Button
            size="sm"
            icon={<Plus size={14} />}
            onClick={() => setCreateOpen(true)}
          >
            New request
          </Button>
        }
      />
      <NewRequestModal open={createOpen} onClose={() => setCreateOpen(false)} />
    </>
  );
}

function CreateTaskModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const { push } = useToast();
  const queryClient = useQueryClient();
  const [form, setForm] = useState({
    title: "",
    description: "",
    priority: "NORMAL",
    dueAt: "",
    assignedToId: "",
  });
  const [error, setError] = useState("");

  const { data: users } = useQuery({
    queryKey: ["users", "assignable"],
    queryFn: () => apiList<any>("/users?pageSize=100&isActive=true"),
    enabled: open,
  });

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    try {
      await apiPost("/staff-ops/tasks", {
        title: form.title,
        description: form.description || undefined,
        priority: form.priority,
        dueAt: form.dueAt || undefined,
        assignedToId: form.assignedToId,
      });
      push("Task assigned");
      void queryClient.invalidateQueries({ queryKey: ["tasks"] });
      onClose();
      setForm({
        title: "",
        description: "",
        priority: "NORMAL",
        dueAt: "",
        assignedToId: "",
      });
    } catch (err) {
      setError(
        err instanceof RequestError ? err.message : "Could not assign the task",
      );
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Assign a task"
      size="md"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={submit}>Assign task</Button>
        </>
      }
    >
      <form onSubmit={submit} className="space-y-3.5">
        <Field label="Title" required>
          <Input
            value={form.title}
            onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
            required
          />
        </Field>
        <Field label="Description">
          <Textarea
            value={form.description}
            onChange={(e) =>
              setForm((f) => ({ ...f, description: e.target.value }))
            }
            rows={3}
          />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Priority">
            <Select
              value={form.priority}
              onChange={(e) =>
                setForm((f) => ({ ...f, priority: e.target.value }))
              }
            >
              <option value="LOW">Low</option>
              <option value="NORMAL">Normal</option>
              <option value="HIGH">High</option>
              <option value="URGENT">Urgent</option>
            </Select>
          </Field>
          <Field label="Due date">
            <Input
              type="date"
              value={form.dueAt}
              onChange={(e) =>
                setForm((f) => ({ ...f, dueAt: e.target.value }))
              }
            />
          </Field>
        </div>
        <Field label="Assign to" required>
          <Select
            value={form.assignedToId}
            onChange={(e) =>
              setForm((f) => ({ ...f, assignedToId: e.target.value }))
            }
            required
          >
            <option value="">Select a staff member</option>
            {users?.data.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name} — {u.role.replace(/_/g, " ")}
              </option>
            ))}
          </Select>
        </Field>
        {error && <p className="text-xs font-medium text-danger">{error}</p>}
      </form>
    </Modal>
  );
}

function NewRequestModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const { push } = useToast();
  const queryClient = useQueryClient();
  const [form, setForm] = useState({
    type: "MAINTENANCE",
    title: "",
    description: "",
    priority: "NORMAL",
  });
  const [error, setError] = useState("");

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    try {
      await apiPost("/staff-ops/requests", form);
      push("Request submitted");
      void queryClient.invalidateQueries({ queryKey: ["requests"] });
      onClose();
      setForm({
        type: "MAINTENANCE",
        title: "",
        description: "",
        priority: "NORMAL",
      });
    } catch (err) {
      setError(
        err instanceof RequestError
          ? err.message
          : "Could not submit the request",
      );
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="New request"
      size="md"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={submit}>Submit request</Button>
        </>
      }
    >
      <form onSubmit={submit} className="space-y-3.5">
        <Field label="Type">
          <Select
            value={form.type}
            onChange={(e) => setForm((f) => ({ ...f, type: e.target.value }))}
          >
            <option value="MAINTENANCE">Maintenance</option>
            <option value="SUPPLY">Supply</option>
            <option value="LEAVE">Leave</option>
            <option value="INCIDENT">Incident</option>
            <option value="OTHER">Other</option>
          </Select>
        </Field>
        <Field label="Title" required>
          <Input
            value={form.title}
            onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
            required
          />
        </Field>
        <Field label="Description">
          <Textarea
            value={form.description}
            onChange={(e) =>
              setForm((f) => ({ ...f, description: e.target.value }))
            }
            rows={3}
          />
        </Field>
        {error && <p className="text-xs font-medium text-danger">{error}</p>}
      </form>
    </Modal>
  );
}
