import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  Download,
  Eye,
  FileUp,
  FolderOpen,
  Lock,
  Plus,
  Upload,
} from "lucide-react";
import {
  apiDelete,
  apiGet,
  apiList,
  apiPost,
  downloadFile,
  fileToBase64,
  openFile,
  qs,
  RequestError,
} from "../../services/api";
import { StatCard, StatGrid } from "../../components/data/StatCard";
import { DataTable, type Column } from "../../components/data/DataTable";
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  Field,
  Input,
  LoadingSkeleton,
  Modal,
  PageHeader,
  Pagination,
  SearchInput,
  Select,
  Tabs,
  useToast,
} from "../../components/ui";
import { formatDate, formatDateTime, titleCase } from "../../lib/utils";

const CATEGORIES = [
  "STUDENT",
  "STAFF",
  "ADMISSION",
  "ACADEMIC",
  "FINANCIAL",
  "LEGAL",
  "POLICY",
  "OTHER",
];

export default function Documents() {
  const queryClient = useQueryClient();
  const { push } = useToast();
  const [tab, setTab] = useState<"all" | "expiring">("all");
  const [uploadOpen, setUploadOpen] = useState(false);
  const [deleteId, setDeleteId] = useState<string | null>(null);

  const { data: summary } = useQuery({
    queryKey: ["documents", "summary"],
    queryFn: () => apiGet<any>("/documents/summary"),
  });

  const remove = useMutation({
    mutationFn: (id: string) => apiDelete(`/documents/${id}`),
    onSuccess: () => {
      push("Document deleted");
      setDeleteId(null);
      void queryClient.invalidateQueries({ queryKey: ["documents"] });
    },
    onError: (err) =>
      push(
        err instanceof RequestError ? err.message : "Could not delete",
        "error",
      ),
  });

  return (
    <div>
      <PageHeader
        breadcrumb="Wellbeing"
        title="Documents"
        description="Student, staff and institutional documents with version history and expiry tracking."
        actions={
          <Button icon={<Plus size={15} />} onClick={() => setUploadOpen(true)}>
            Upload document
          </Button>
        }
      />

      <StatGrid>
        <StatCard
          label="Documents"
          value={summary?.total ?? 0}
          icon={FolderOpen}
        />
        <StatCard
          label="Expiring soon"
          value={summary?.expiringSoon ?? 0}
          icon={AlertTriangle}
          tone={summary?.expiringSoon ? "warning" : "success"}
        />
        <StatCard
          label="Categories"
          value={summary?.byCategory?.length ?? 0}
          icon={FolderOpen}
          tone="brand"
        />
        <StatCard
          label="Confidential"
          value="Restricted"
          icon={Lock}
          tone="neutral"
        />
      </StatGrid>

      <Card className="mt-4">
        <div className="px-3 pt-1">
          <Tabs
            tabs={[
              { value: "all", label: "All documents" },
              { value: "expiring", label: "Expiring" },
            ]}
            value={tab}
            onChange={setTab}
          />
        </div>
        {tab === "all" ? (
          <DocumentsList onDelete={setDeleteId} />
        ) : (
          <ExpiringList onDelete={setDeleteId} />
        )}
      </Card>

      <UploadDialog
        open={uploadOpen}
        onClose={() => setUploadOpen(false)}
        onDone={() => {
          push("Document uploaded");
          void queryClient.invalidateQueries({ queryKey: ["documents"] });
        }}
      />
      <ConfirmDialog
        open={!!deleteId}
        onClose={() => setDeleteId(null)}
        onConfirm={() => deleteId && remove.mutate(deleteId)}
        loading={remove.isPending}
        title="Delete document"
        message="The document and its version history will be removed. This cannot be undone."
        confirmLabel="Delete"
      />
    </div>
  );
}

function DocumentsList({ onDelete }: { onDelete: (id: string) => void }) {
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["documents", "all", page, search, category],
    queryFn: () =>
      apiList<any>(`/documents${qs({ page, pageSize: 20, search, category })}`),
  });

  const columns: Column<any>[] = [
    {
      key: "title",
      header: "Document",
      render: (d) => (
        <div>
          <p className="flex items-center gap-1.5 font-semibold">
            {d.isConfidential && <Lock size={12} className="text-gold-deep" />}
            {d.title}
          </p>
          <p className="text-2xs text-ink-muted">
            {d.fileName} · {(d.sizeBytes / 1024).toFixed(0)} KB
            {d._count?.versions ? ` · ${d._count.versions} version(s)` : ""}
          </p>
        </div>
      ),
    },
    {
      key: "category",
      header: "Category",
      render: (d) => <Badge tone="neutral">{titleCase(d.category)}</Badge>,
    },
    {
      key: "owner",
      header: "Related to",
      render: (d) =>
        d.student
          ? `${d.student.firstName} ${d.student.lastName}`
          : d.staff
            ? `${d.staff.firstName} ${d.staff.lastName}`
            : "—",
    },
    {
      key: "expiresAt",
      header: "Expires",
      render: (d) =>
        d.expiresAt ? (
          <span
            className={
              new Date(d.expiresAt) < new Date()
                ? "text-xs font-semibold text-danger"
                : "text-xs"
            }
          >
            {formatDate(d.expiresAt)}
          </span>
        ) : (
          "—"
        ),
    },
    {
      key: "actions",
      header: "",
      render: (d) => (
        <div className="flex gap-1" onClick={(e) => e.stopPropagation()}>
          <Button
            size="sm"
            variant="ghost"
            icon={<Eye size={13} />}
            onClick={() => void openFile(`/documents/${d.id}/view`)}
          >
            View
          </Button>
          <Button
            size="sm"
            variant="ghost"
            icon={<Download size={13} />}
            onClick={() =>
              void downloadFile(`/documents/${d.id}/download`, d.fileName)
            }
          >
            Download
          </Button>
          <Button size="sm" variant="ghost" onClick={() => onDelete(d.id)}>
            Delete
          </Button>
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
          placeholder="Search documents…"
          className="w-full sm:w-64"
        />
        <Select
          value={category}
          onChange={(e) => {
            setCategory(e.target.value);
            setPage(1);
          }}
          className="w-40"
        >
          <option value="">All categories</option>
          {CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {titleCase(c)}
            </option>
          ))}
        </Select>
      </div>
      <DataTable
        columns={columns}
        rows={data?.data ?? []}
        rowKey={(d) => d.id}
        loading={isLoading}
        error={error ? (error as Error).message : null}
        onRetry={() => void refetch()}
        emptyTitle="No documents"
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

function ExpiringList({ onDelete }: { onDelete: (id: string) => void }) {
  const { data, isLoading } = useQuery({
    queryKey: ["documents", "expiring"],
    queryFn: () => apiGet<any[]>("/documents/reports/expiring"),
  });

  if (isLoading) return <LoadingSkeleton rows={4} />;
  if (!data?.length)
    return (
      <div className="p-4">
        <Card className="border-success/30 bg-success/5 p-4 text-[13px] text-ink-muted">
          No documents expire in the next 30 days.
        </Card>
      </div>
    );

  return (
    <ul className="divide-y divide-line/70">
      {data.map((d) => (
        <li
          key={d.id}
          className="flex flex-wrap items-center justify-between gap-2 px-4 py-3"
        >
          <div>
            <p className="text-[13px] font-semibold">{d.title}</p>
            <p className="text-2xs text-ink-muted">
              {titleCase(d.category)} · {d.owner ?? "Institution"}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Badge tone={d.expired ? "danger" : "warning"}>
              {d.expired ? "Expired" : "Expires"} {formatDate(d.expiresAt)}
            </Badge>
            <Button size="sm" variant="ghost" onClick={() => onDelete(d.id)}>
              Delete
            </Button>
          </div>
        </li>
      ))}
    </ul>
  );
}

function UploadDialog({
  open,
  onClose,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  onDone: () => void;
}) {
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState("STUDENT");
  const [studentId, setStudentId] = useState("");
  const [staffId, setStaffId] = useState("");
  const [expiresAt, setExpiresAt] = useState("");
  const [isConfidential, setIsConfidential] = useState(false);
  const [file, setFile] = useState<{
    name: string;
    type: string;
    size: number;
  } | null>(null);
  const [base64, setBase64] = useState<string | null>(null);
  const [error, setError] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  const { data: students } = useQuery({
    queryKey: ["students", "picker"],
    queryFn: () => apiList<any>(`/students${qs({ pageSize: 200 })}`),
    enabled: open && category === "STUDENT",
  });
  const { data: staff } = useQuery({
    queryKey: ["staff", "picker"],
    queryFn: () => apiList<any>(`/staff${qs({ pageSize: 200 })}`),
    enabled: open && category === "STAFF",
  });

  const pickFile = async (f: File | null) => {
    if (!f) return;
    if (f.size > 25 * 1024 * 1024) {
      setError("Files must be under 25 MB");
      return;
    }
    setFile({ name: f.name, type: f.type, size: f.size });
    setBase64(await fileToBase64(f));
    setError("");
  };

  const save = useMutation({
    mutationFn: () =>
      apiPost("/documents", {
        title,
        category,
        studentId: studentId || undefined,
        staffId: staffId || undefined,
        expiresAt: expiresAt ? new Date(expiresAt).toISOString() : undefined,
        isConfidential,
        fileName: file!.name,
        mimeType: file!.type,
        fileBase64: base64!,
      }),
    onSuccess: () => {
      onDone();
      onClose();
      setTitle("");
      setFile(null);
      setBase64(null);
    },
    onError: (err) =>
      setError(err instanceof RequestError ? err.message : "Could not upload"),
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Upload a document"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            loading={save.isPending}
            onClick={() => {
              setError("");
              if (title.trim().length < 2) return setError("Enter a title");
              if (!base64) return setError("Choose a file");
              save.mutate();
            }}
          >
            Upload
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Title" required>
          <Input value={title} onChange={(e) => setTitle(e.target.value)} />
        </Field>
        <Field label="Category" required>
          <Select
            value={category}
            onChange={(e) => {
              setCategory(e.target.value);
              setStudentId("");
              setStaffId("");
            }}
          >
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {titleCase(c)}
              </option>
            ))}
          </Select>
        </Field>
        {category === "STUDENT" && (
          <Field label="Student">
            <Select
              value={studentId}
              onChange={(e) => setStudentId(e.target.value)}
            >
              <option value="">Not linked</option>
              {students?.data.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.firstName} {s.lastName} — {s.admissionNumber}
                </option>
              ))}
            </Select>
          </Field>
        )}
        {category === "STAFF" && (
          <Field label="Staff member">
            <Select
              value={staffId}
              onChange={(e) => setStaffId(e.target.value)}
            >
              <option value="">Not linked</option>
              {staff?.data.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.firstName} {s.lastName} — {s.staffNumber}
                </option>
              ))}
            </Select>
          </Field>
        )}

        <div>
          <p className="mb-1.5 text-2xs font-bold uppercase tracking-wide text-ink-faint">
            File
          </p>
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            className="flex w-full items-center gap-3 rounded-lg border border-dashed border-line-strong px-4 py-5 text-left transition hover:border-brand/40"
          >
            <FileUp size={20} className="text-ink-faint" />
            <div>
              <p className="text-[13px] font-medium">
                {file ? file.name : "Choose a file"}
              </p>
              <p className="text-2xs text-ink-muted">
                {file
                  ? `${(file.size / 1024).toFixed(0)} KB`
                  : "PDF, image or Word document up to 25 MB"}
              </p>
            </div>
          </button>
          <input
            ref={inputRef}
            type="file"
            className="hidden"
            accept=".pdf,.jpg,.jpeg,.png,.webp,.doc,.docx,.txt"
            onChange={(e) => void pickFile(e.target.files?.[0] ?? null)}
          />
        </div>

        <Field
          label="Expires on"
          hint="Optional — documents expiring within 30 days are flagged."
        >
          <Input
            type="date"
            value={expiresAt}
            onChange={(e) => setExpiresAt(e.target.value)}
          />
        </Field>
        <label className="flex items-center gap-2 text-[13px]">
          <input
            type="checkbox"
            checked={isConfidential}
            onChange={(e) => setIsConfidential(e.target.checked)}
            className="h-4 w-4 rounded border-line"
          />
          Confidential — visible to administrators only
        </label>
        {error && (
          <p className="rounded-lg bg-danger/5 px-3 py-2 text-xs text-danger">
            {error}
          </p>
        )}
      </div>
    </Modal>
  );
}
