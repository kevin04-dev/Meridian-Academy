import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  FileText,
  Maximize2,
  Minimize2,
  MonitorPlay,
  Plus,
  Upload,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import {
  API_URL,
  apiGet,
  apiList,
  apiPost,
  qs,
  RequestError,
  tokenStore,
} from "../../services/api";
import { useAuth } from "../../context/AuthContext";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Field,
  Input,
  Modal,
  PageHeader,
  Pagination,
  SearchInput,
  Select,
  Textarea,
  useToast,
} from "../../components/ui";
import { formatDate, titleCase } from "../../lib/utils";
import type { DigitalResource } from "../../types";

const formatIcon: Record<string, typeof FileText> = {
  PDF: FileText,
  EPUB: BookOpen,
  LINK: ExternalLink,
  AUDIO: MonitorPlay,
  VIDEO: MonitorPlay,
  DOCUMENT: FileText,
};

export default function DigitalLibrary() {
  const { user, isAdmin } = useAuth();
  const canManage = isAdmin || user?.role === "LIBRARIAN";

  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [format, setFormat] = useState("");
  const [uploadOpen, setUploadOpen] = useState(false);
  const [reading, setReading] = useState<DigitalResource | null>(null);

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["digital-library", page, search, format],
    queryFn: () =>
      apiList<DigitalResource>(
        `/digital-library${qs({ page, pageSize: 24, search, format })}`,
      ),
  });

  if (reading)
    return <Reader resource={reading} onClose={() => setReading(null)} />;

  return (
    <div>
      <PageHeader
        breadcrumb="Library"
        title="Digital library"
        description="Read authorized e-books and learning resources directly in your browser."
        actions={
          canManage && (
            <Button
              icon={<Plus size={16} />}
              onClick={() => setUploadOpen(true)}
            >
              Add resource
            </Button>
          )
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
            placeholder="Search digital resources…"
            className="w-full sm:w-72"
          />
          <Select
            value={format}
            onChange={(e) => {
              setFormat(e.target.value);
              setPage(1);
            }}
            className="w-full sm:w-40"
          >
            <option value="">All formats</option>
            <option value="PDF">PDF</option>
            <option value="EPUB">EPUB</option>
            <option value="LINK">External link</option>
            <option value="DOCUMENT">Document</option>
          </Select>
          <span className="ml-auto text-2xs text-ink-muted">
            {data ? `${data.meta.total} resources` : ""}
          </span>
        </div>

        {isLoading ? (
          <div className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="skeleton h-44" />
            ))}
          </div>
        ) : error ? (
          <ErrorState
            message="Could not load digital resources."
            onRetry={() => void refetch()}
          />
        ) : !data?.data.length ? (
          <EmptyState
            title="No digital resources"
            message={
              canManage
                ? "Upload a PDF, EPUB or link to build the online collection."
                : "No resources are available to you yet."
            }
            illustration="books"
            action={
              canManage ? (
                <Button
                  size="sm"
                  icon={<Upload size={14} />}
                  onClick={() => setUploadOpen(true)}
                >
                  Add resource
                </Button>
              ) : undefined
            }
          />
        ) : (
          <>
            <div className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {data.data.map((r) => {
                const Icon = formatIcon[r.format] ?? FileText;
                return (
                  <button
                    key={r.id}
                    onClick={() => setReading(r)}
                    className="group flex flex-col rounded-xl border border-line bg-surface p-3.5 text-left transition hover:border-brand/30 hover:shadow-lift"
                  >
                    <div className="mb-3 flex h-24 items-center justify-center rounded-lg bg-gradient-to-br from-info/10 to-canvas">
                      {r.coverImageUrl ? (
                        <img
                          src={r.coverImageUrl}
                          alt=""
                          className="h-full w-full rounded-lg object-cover"
                        />
                      ) : (
                        <Icon size={28} className="text-info/50" />
                      )}
                    </div>
                    <p className="line-clamp-2 text-[13px] font-semibold leading-snug text-ink">
                      {r.title}
                    </p>
                    <p className="mt-0.5 truncate text-2xs text-ink-muted">
                      {r.subject?.name ?? r.book?.authors ?? "General"}
                    </p>
                    <div className="mt-2.5 flex flex-wrap gap-1.5">
                      <Badge tone="info">{r.format}</Badge>
                      <Badge tone="neutral">{titleCase(r.accessPolicy)}</Badge>
                      {r.status !== "PUBLISHED" && (
                        <Badge tone="warning">{titleCase(r.status)}</Badge>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
            <Pagination
              page={data.meta.page}
              totalPages={data.meta.totalPages}
              total={data.meta.total}
              pageSize={data.meta.pageSize}
              onPage={setPage}
            />
          </>
        )}
      </Card>

      {canManage && (
        <UploadModal open={uploadOpen} onClose={() => setUploadOpen(false)} />
      )}
    </div>
  );
}

// ---------------------------------------------------------------- Reader
function Reader({
  resource,
  onClose,
}: {
  resource: DigitalResource;
  onClose: () => void;
}) {
  const [zoom, setZoom] = useState(100);
  const [fullscreen, setFullscreen] = useState(false);
  const [progress, setProgress] = useState<{
    currentPage: number;
    totalPages?: number;
  } | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const fileUrl = `${API_URL}/digital-library/${resource.id}/file`;

  // Fetch the file with the auth header, then render it from a blob URL.
  const {
    data: blobUrl,
    isLoading,
    error,
  } = useQuery({
    queryKey: ["digital-file", resource.id],
    queryFn: async () => {
      const res = await fetch(fileUrl, {
        headers: tokenStore.access
          ? { Authorization: `Bearer ${tokenStore.access}` }
          : {},
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new RequestError(
          res.status,
          body.error ?? {
            code: "FILE_ERROR",
            message: "Could not open this resource",
          },
        );
      }
      return URL.createObjectURL(await res.blob());
    },
    enabled: resource.format !== "LINK",
    staleTime: Infinity,
  });

  useEffect(
    () => () => {
      if (blobUrl) URL.revokeObjectURL(blobUrl);
    },
    [blobUrl],
  );

  const saveProgress = useMutation({
    mutationFn: (p: { currentPage: number; totalPages?: number }) =>
      apiPost(`/digital-library/${resource.id}/progress`, p),
  });

  const toggleFullscreen = () => {
    if (!containerRef.current) return;
    if (!document.fullscreenElement) {
      void containerRef.current.requestFullscreen();
      setFullscreen(true);
    } else {
      void document.exitFullscreen();
      setFullscreen(false);
    }
  };

  const supported = ["PDF", "EPUB", "DOCUMENT"].includes(resource.format);

  return (
    <div
      ref={containerRef}
      className="flex h-[calc(100vh-8rem)] flex-col overflow-hidden rounded-card border border-line bg-surface"
    >
      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-2.5">
        <Button
          variant="ghost"
          size="sm"
          icon={<ArrowLeft size={15} />}
          onClick={onClose}
        >
          Back
        </Button>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13px] font-semibold text-ink">
            {resource.title}
          </p>
          <p className="truncate text-2xs text-ink-muted">
            {resource.book?.authors ??
              resource.subject?.name ??
              "Digital resource"}{" "}
            · {resource.format}
          </p>
        </div>

        {resource.format === "PDF" && (
          <div className="flex items-center gap-1 rounded-lg border border-line px-1">
            <button
              onClick={() => setZoom((z) => Math.max(50, z - 10))}
              className="icon-btn h-7 w-7"
              aria-label="Zoom out"
            >
              <ZoomOut size={14} />
            </button>
            <span className="w-10 text-center text-2xs font-medium">
              {zoom}%
            </span>
            <button
              onClick={() => setZoom((z) => Math.min(200, z + 10))}
              className="icon-btn h-7 w-7"
              aria-label="Zoom in"
            >
              <ZoomIn size={14} />
            </button>
          </div>
        )}

        <button
          onClick={toggleFullscreen}
          className="icon-btn"
          aria-label="Toggle fullscreen"
        >
          {fullscreen ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
        </button>

        {resource.downloadAllowed && (
          <a
            href={`${API_URL}/digital-library/${resource.id}/download`}
            onClick={(e) => {
              e.preventDefault();
              void fetch(`${API_URL}/digital-library/${resource.id}/download`, {
                headers: tokenStore.access
                  ? { Authorization: `Bearer ${tokenStore.access}` }
                  : {},
              })
                .then((r) => r.blob())
                .then((b) => {
                  const url = URL.createObjectURL(b);
                  const a = document.createElement("a");
                  a.href = url;
                  a.download = resource.title;
                  a.click();
                  URL.revokeObjectURL(url);
                });
            }}
            className="btn-secondary btn-sm"
          >
            <Download size={14} /> Download
          </a>
        )}
      </div>

      {/* Content */}
      <div className="flex-1 overflow-auto bg-canvas p-3">
        {resource.format === "LINK" ? (
          <div className="grid h-full place-items-center">
            <div className="card max-w-md p-8 text-center">
              <ExternalLink size={28} className="mx-auto mb-3 text-info" />
              <h3 className="text-sm font-semibold">External resource</h3>
              <p className="mt-1.5 text-xs text-ink-muted">
                This resource is hosted externally. It will open in a new tab.
              </p>
              <a href={resource.book ? "#" : "#"} className="hidden" />
              <Button
                className="mt-4"
                onClick={() =>
                  window.open(
                    `${API_URL}/digital-library/${resource.id}`,
                    "_blank",
                  )
                }
              >
                Open resource
              </Button>
            </div>
          </div>
        ) : !supported ? (
          <div className="grid h-full place-items-center">
            <div className="card max-w-md p-8 text-center">
              <FileText size={28} className="mx-auto mb-3 text-ink-faint" />
              <h3 className="text-sm font-semibold">Format not supported</h3>
              <p className="mt-1.5 text-xs text-ink-muted">
                {resource.format} files cannot be displayed in the browser
                reader.{" "}
                {resource.downloadAllowed
                  ? "You can download this resource instead."
                  : "Contact the librarian for access."}
              </p>
            </div>
          </div>
        ) : isLoading ? (
          <div className="grid h-full place-items-center">
            <div className="flex flex-col items-center gap-2">
              <div className="h-8 w-8 animate-spin rounded-full border-2 border-brand/20 border-t-brand" />
              <p className="text-xs text-ink-muted">Opening document…</p>
            </div>
          </div>
        ) : error ? (
          <div className="grid h-full place-items-center">
            <ErrorState message={(error as Error).message} />
          </div>
        ) : (
          <iframe
            src={`${blobUrl}#zoom=${zoom}`}
            title={resource.title}
            className="mx-auto h-full w-full rounded-lg border border-line bg-white"
            style={{ maxWidth: `${Math.max(100, zoom)}%` }}
          />
        )}
      </div>

      {/* Progress footer */}
      <div className="flex items-center justify-between gap-3 border-t border-line px-3 py-2">
        <p className="text-2xs text-ink-muted">
          {resource.accessPolicy === "LICENSED"
            ? "Licensed resource — reading only"
            : titleCase(resource.accessPolicy)}
        </p>
        <div className="flex items-center gap-1.5">
          <button
            onClick={() => {
              const next = {
                currentPage: Math.max(1, (progress?.currentPage ?? 1) - 1),
                totalPages: progress?.totalPages,
              };
              setProgress(next);
              saveProgress.mutate(next);
            }}
            className="icon-btn h-7 w-7"
            aria-label="Previous page"
          >
            <ChevronLeft size={15} />
          </button>
          <span className="text-2xs font-medium text-ink-muted">
            Page {progress?.currentPage ?? 1}
          </span>
          <button
            onClick={() => {
              const next = {
                currentPage: (progress?.currentPage ?? 1) + 1,
                totalPages: progress?.totalPages,
              };
              setProgress(next);
              saveProgress.mutate(next);
            }}
            className="icon-btn h-7 w-7"
            aria-label="Next page"
          >
            <ChevronRight size={15} />
          </button>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Upload
function UploadModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const { push } = useToast();
  const queryClient = useQueryClient();
  const [mode, setMode] = useState<"file" | "link">("file");
  const [form, setForm] = useState({
    title: "",
    description: "",
    format: "PDF",
    externalUrl: "",
    accessPolicy: "SCHOOL_ONLY",
    allowedRoles: ["STUDENT"] as string[],
    downloadAllowed: false,
    publish: true,
  });
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const set =
    (k: keyof typeof form) =>
    (
      e: React.ChangeEvent<
        HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement
      >,
    ) =>
      setForm((f) => ({ ...f, [k]: e.target.value }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      let payload: Record<string, unknown> = {
        title: form.title,
        description: form.description || undefined,
        format: mode === "link" ? "LINK" : form.format,
        externalUrl: mode === "link" ? form.externalUrl : undefined,
        accessPolicy: form.accessPolicy,
        allowedRoles: form.allowedRoles,
        downloadAllowed: form.downloadAllowed,
        publish: form.publish,
      };

      if (mode === "file") {
        if (!file) throw new Error("Select a file to upload");
        const base64 = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () =>
            resolve(String(reader.result).split(",")[1] ?? "");
          reader.onerror = reject;
          reader.readAsDataURL(file);
        });
        payload = {
          ...payload,
          fileName: file.name,
          mimeType: file.type,
          fileBase64: base64,
        };
      }

      await apiPost("/digital-library", payload);
      push("Digital resource added");
      void queryClient.invalidateQueries({ queryKey: ["digital-library"] });
      onClose();
      setFile(null);
      setForm({
        title: "",
        description: "",
        format: "PDF",
        externalUrl: "",
        accessPolicy: "SCHOOL_ONLY",
        allowedRoles: ["STUDENT"],
        downloadAllowed: false,
        publish: true,
      });
    } catch (err) {
      setError(
        err instanceof RequestError
          ? err.message
          : err instanceof Error
            ? err.message
            : "Could not add the resource",
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Add a digital resource"
      description="Upload a file or register an approved external link."
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={loading} onClick={submit}>
            Add resource
          </Button>
        </>
      }
    >
      <form onSubmit={submit} className="space-y-3.5">
        <div className="flex gap-1 rounded-lg border border-line p-1">
          <button
            type="button"
            onClick={() => setMode("file")}
            className={`flex-1 rounded-md py-1.5 text-xs font-semibold transition ${mode === "file" ? "bg-brand text-white" : "text-ink-muted"}`}
          >
            Upload file
          </button>
          <button
            type="button"
            onClick={() => setMode("link")}
            className={`flex-1 rounded-md py-1.5 text-xs font-semibold transition ${mode === "link" ? "bg-brand text-white" : "text-ink-muted"}`}
          >
            External link
          </button>
        </div>

        <Field label="Title" required>
          <Input value={form.title} onChange={set("title")} required />
        </Field>
        <Field label="Description">
          <Textarea
            value={form.description}
            onChange={set("description")}
            rows={2}
          />
        </Field>

        {mode === "file" ? (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field
              label="File"
              required
              hint="PDF, EPUB, images or documents up to 25MB"
            >
              <input
                type="file"
                accept=".pdf,.epub,.png,.jpg,.jpeg,.webp,.doc,.docx,.txt"
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                className="field-input file:mr-2 file:rounded file:border-0 file:bg-brand-soft file:px-2 file:py-1 file:text-2xs file:font-semibold file:text-brand"
              />
            </Field>
            <Field label="Format">
              <Select value={form.format} onChange={set("format")}>
                <option value="PDF">PDF</option>
                <option value="EPUB">EPUB</option>
                <option value="DOCUMENT">Document</option>
              </Select>
            </Field>
          </div>
        ) : (
          <Field label="External URL" required>
            <Input
              type="url"
              value={form.externalUrl}
              onChange={set("externalUrl")}
              placeholder="https://…"
              required
            />
          </Field>
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Access policy">
            <Select value={form.accessPolicy} onChange={set("accessPolicy")}>
              <option value="SCHOOL_ONLY">School only</option>
              <option value="PUBLIC">Public</option>
              <option value="CLASS_RESTRICTED">Class restricted</option>
              <option value="SUBJECT_RESTRICTED">Subject restricted</option>
              <option value="LICENSED">Licensed</option>
              <option value="TIME_LIMITED">Time limited</option>
            </Select>
          </Field>
          <Field label="Visible to">
            <Select
              value={form.allowedRoles[0]}
              onChange={(e) =>
                setForm((f) => ({ ...f, allowedRoles: [e.target.value] }))
              }
            >
              <option value="STUDENT">Students</option>
              <option value="TEACHER">Teachers</option>
              <option value="STUDENT">Students only</option>
            </Select>
          </Field>
        </div>

        <div className="flex flex-wrap gap-4">
          <label className="flex items-center gap-2 text-xs text-ink-muted">
            <input
              type="checkbox"
              checked={form.downloadAllowed}
              onChange={(e) =>
                setForm((f) => ({ ...f, downloadAllowed: e.target.checked }))
              }
              className="h-3.5 w-3.5 rounded border-line text-brand"
            />
            Allow download
          </label>
          <label className="flex items-center gap-2 text-xs text-ink-muted">
            <input
              type="checkbox"
              checked={form.publish}
              onChange={(e) =>
                setForm((f) => ({ ...f, publish: e.target.checked }))
              }
              className="h-3.5 w-3.5 rounded border-line text-brand"
            />
            Publish immediately
          </label>
        </div>

        {error && (
          <p className="rounded-lg border border-danger/20 bg-danger/5 px-3 py-2 text-xs font-medium text-danger">
            {error}
          </p>
        )}
      </form>
    </Modal>
  );
}
