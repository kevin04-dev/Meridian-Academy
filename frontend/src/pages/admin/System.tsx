import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  Download,
  HardDriveDownload,
  RotateCcw,
  ShieldCheck,
} from "lucide-react";
import {
  apiGet,
  apiList,
  apiPost,
  downloadFile,
  qs,
  RequestError,
} from "../../services/api";
import { StatCard, StatGrid } from "../../components/data/StatCard";
import { DataTable, type Column } from "../../components/data/DataTable";
import {
  Badge,
  Button,
  Card,
  CardHeader,
  ConfirmDialog,
  EmptyState,
  Field,
  Input,
  LoadingSkeleton,
  Modal,
  PageHeader,
  Pagination,
  StatusBadge,
  Tabs,
  useToast,
} from "../../components/ui";
import {
  formatDateTime,
  formatNumber,
  relativeTime,
  titleCase,
} from "../../lib/utils";

export default function System() {
  const [tab, setTab] = useState<"health" | "backups" | "permissions">(
    "health",
  );

  return (
    <div>
      <PageHeader
        breadcrumb="Insights"
        title="System"
        description="Health, database backups and the permission catalogue."
      />
      <Card>
        <div className="px-3 pt-1">
          <Tabs
            tabs={[
              { value: "health", label: "Health" },
              { value: "backups", label: "Backup & recovery" },
              { value: "permissions", label: "Permissions" },
            ]}
            value={tab}
            onChange={setTab}
          />
        </div>
        {tab === "health" && <HealthTab />}
        {tab === "backups" && <BackupsTab />}
        {tab === "permissions" && <PermissionsTab />}
      </Card>
    </div>
  );
}

function HealthTab() {
  const { data, isLoading } = useQuery({
    queryKey: ["admin", "health"],
    queryFn: () => apiGet<any>("/admin/health"),
    refetchInterval: 30_000,
  });

  const { data: automation } = useQuery({
    queryKey: ["automation"],
    queryFn: () => apiGet<any>("/automation/jobs"),
  });

  if (isLoading || !data) return <LoadingSkeleton rows={5} />;

  return (
    <div className="space-y-4 p-4">
      <StatGrid>
        <StatCard
          label="Database"
          value={
            data.database.connected ? `${data.database.latencyMs} ms` : "Down"
          }
          icon={Database}
          tone={data.database.connected ? "success" : "danger"}
        />
        <StatCard
          label="Uptime"
          value={`${Math.floor(data.uptimeSeconds / 60)} min`}
          icon={CheckCircle2}
          tone="brand"
        />
        <StatCard
          label="Memory"
          value={`${data.memoryMb} MB`}
          icon={Database}
          tone="info"
        />
        <StatCard
          label="Recent errors"
          value={data.recentErrors}
          icon={AlertTriangle}
          tone={data.recentErrors ? "warning" : "success"}
          hint="Last 24 hours"
        />
      </StatGrid>

      <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {Object.entries(data.counts).map(([key, value]) => (
          <div key={key} className="rounded-lg border border-line p-3">
            <p className="text-2xs uppercase tracking-wide text-ink-faint">
              {titleCase(key)}
            </p>
            <p className="mt-1 text-lg font-bold">
              {formatNumber(value as number)}
            </p>
          </div>
        ))}
      </div>

      <div className="rounded-lg border border-line p-3">
        <p className="text-[13px] font-semibold">Background automation</p>
        <p className="mt-1 text-xs text-ink-muted">
          {automation?.scheduler?.running
            ? `Running every ${automation.scheduler.intervalMinutes} minutes`
            : "Not running"}
          {automation?.scheduler?.lastRunAt
            ? ` · last run ${relativeTime(automation.scheduler.lastRunAt)}`
            : ""}
        </p>
      </div>
    </div>
  );
}

function BackupsTab() {
  const queryClient = useQueryClient();
  const { push } = useToast();
  const [page, setPage] = useState(1);
  const [restore, setRestore] = useState<string | null>(null);
  const [confirmText, setConfirmText] = useState("");

  const { data, isLoading } = useQuery({
    queryKey: ["backups", page],
    queryFn: () => apiList<any>(`/backup${qs({ page, pageSize: 20 })}`),
  });

  const create = useMutation({
    mutationFn: () => apiPost<any>("/backup"),
    onSuccess: (r) => {
      push(
        r.status === "COMPLETED"
          ? `Backup created (${(r.sizeBytes / 1024 / 1024).toFixed(1)} MB)`
          : `Backup failed: ${r.error}`,
        r.status === "COMPLETED" ? "success" : "error",
      );
      void queryClient.invalidateQueries({ queryKey: ["backups"] });
    },
    onError: (err) =>
      push(
        err instanceof RequestError ? err.message : "Could not back up",
        "error",
      ),
  });

  const verify = useMutation({
    mutationFn: (id: string) => apiPost<any>(`/backup/${id}/verify`),
    onSuccess: (r) => {
      push(
        r.status === "VERIFIED"
          ? "Backup verified"
          : `Verification failed: ${r.error}`,
        r.status === "VERIFIED" ? "success" : "error",
      );
      void queryClient.invalidateQueries({ queryKey: ["backups"] });
    },
    onError: (err) =>
      push(
        err instanceof RequestError ? err.message : "Could not verify",
        "error",
      ),
  });

  const doRestore = useMutation({
    mutationFn: (id: string) =>
      apiPost<any>(`/backup/${id}/restore`, { confirmation: confirmText }),
    onSuccess: (r) => {
      push(
        `Restored ${formatNumber(r.restored)} rows across ${r.tables} tables`,
      );
      setRestore(null);
      setConfirmText("");
      void queryClient.invalidateQueries();
    },
    onError: (err) =>
      push(
        err instanceof RequestError ? err.message : "Restore failed",
        "error",
      ),
  });

  const prune = useMutation({
    mutationFn: () => apiPost<any>("/backup/prune"),
    onSuccess: (r) => {
      push(`${r.removed} old backup(s) removed`);
      void queryClient.invalidateQueries({ queryKey: ["backups"] });
    },
    onError: (err) =>
      push(
        err instanceof RequestError ? err.message : "Could not prune",
        "error",
      ),
  });

  const columns: Column<any>[] = [
    {
      key: "fileName",
      header: "Backup",
      render: (b) => (
        <div>
          <p className="font-mono text-xs">{b.fileName}</p>
          <p className="text-2xs text-ink-muted">
            {b.tableCount ?? "—"} tables · {formatNumber(b.rowCount ?? 0)} rows
          </p>
        </div>
      ),
    },
    {
      key: "sizeBytes",
      header: "Size",
      align: "right",
      render: (b) => `${(b.sizeBytes / 1024).toFixed(0)} KB`,
    },
    {
      key: "type",
      header: "Type",
      render: (b) => <Badge tone="neutral">{titleCase(b.type)}</Badge>,
    },
    {
      key: "startedAt",
      header: "Created",
      render: (b) => (
        <span className="text-xs">{formatDateTime(b.startedAt)}</span>
      ),
    },
    {
      key: "status",
      header: "Status",
      render: (b) => <StatusBadge status={b.status} />,
    },
    {
      key: "actions",
      header: "",
      render: (b) => (
        <div className="flex gap-1" onClick={(e) => e.stopPropagation()}>
          <Button
            size="sm"
            variant="ghost"
            icon={<Download size={13} />}
            disabled={b.status === "RUNNING"}
            onClick={() =>
              void downloadFile(`/backup/${b.id}/download`, b.fileName)
            }
          >
            Download
          </Button>
          {b.status !== "RUNNING" && (
            <Button
              size="sm"
              variant="ghost"
              icon={<ShieldCheck size={13} />}
              loading={verify.isPending && verify.variables === b.id}
              onClick={() => verify.mutate(b.id)}
            >
              Verify
            </Button>
          )}
          {["COMPLETED", "VERIFIED"].includes(b.status) && (
            <Button size="sm" variant="ghost" onClick={() => setRestore(b.id)}>
              <RotateCcw size={13} /> Restore
            </Button>
          )}
        </div>
      ),
    },
  ];

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line p-3">
        <p className="text-xs text-ink-muted">
          Backups contain every table and are stored outside the public uploads
          directory.
        </p>
        <div className="flex gap-2">
          <Button
            size="sm"
            variant="secondary"
            loading={prune.isPending}
            onClick={() => prune.mutate()}
          >
            Prune old
          </Button>
          <Button
            size="sm"
            icon={<HardDriveDownload size={14} />}
            loading={create.isPending}
            onClick={() => create.mutate()}
          >
            Create backup
          </Button>
        </div>
      </div>

      {isLoading ? (
        <LoadingSkeleton rows={4} />
      ) : !data?.data.length ? (
        <EmptyState
          title="No backups yet"
          message="Create your first backup before making structural changes."
          illustration="data"
        />
      ) : (
        <DataTable
          columns={columns}
          rows={data.data}
          rowKey={(b) => b.id}
          emptyTitle="No backups"
          footer={
            <Pagination
              page={data.meta.page}
              totalPages={data.meta.totalPages}
              total={data.meta.total}
              pageSize={data.meta.pageSize}
              onPage={setPage}
            />
          }
        />
      )}

      <Modal
        open={!!restore}
        onClose={() => {
          setRestore(null);
          setConfirmText("");
        }}
        title="Restore from backup"
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => {
                setRestore(null);
                setConfirmText("");
              }}
            >
              Cancel
            </Button>
            <Button
              variant="danger"
              disabled={confirmText !== "RESTORE"}
              loading={doRestore.isPending}
              onClick={() => restore && doRestore.mutate(restore)}
            >
              Restore database
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="rounded-lg border border-danger/30 bg-danger/5 p-3 text-xs leading-relaxed text-ink-muted">
            <p className="font-semibold text-danger">
              This replaces all current data
            </p>
            <p className="mt-1">
              Every table will be cleared and repopulated from the backup.
              Create a fresh backup first if you are unsure. This cannot be
              undone.
            </p>
          </div>
          <Field label='Type "RESTORE" to confirm' required>
            <Input
              value={confirmText}
              onChange={(e) => setConfirmText(e.target.value)}
              placeholder="RESTORE"
              className="font-mono"
            />
          </Field>
        </div>
      </Modal>
    </>
  );
}

function PermissionsTab() {
  const { data, isLoading } = useQuery({
    queryKey: ["docs", "permissions"],
    queryFn: () => apiGet<any>("/docs/permissions"),
  });

  if (isLoading || !data) return <LoadingSkeleton rows={6} />;

  return (
    <div className="p-4">
      <p className="mb-3 text-xs text-ink-muted">{data.note}</p>
      <div className="overflow-hidden rounded-lg border border-line">
        <table className="data-table">
          <thead>
            <tr>
              <th>Permission</th>
              <th>Default roles</th>
            </tr>
          </thead>
          <tbody>
            {Object.entries(data.catalogue as Record<string, string[]>).map(
              ([key, roles]) => (
                <tr key={key}>
                  <td className="font-mono text-2xs">{key}</td>
                  <td>
                    <div className="flex flex-wrap gap-1">
                      {roles.map((r) => (
                        <Badge key={r} tone="neutral">
                          {titleCase(r)}
                        </Badge>
                      ))}
                    </div>
                  </td>
                </tr>
              ),
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
