import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Briefcase, Plus, UserSearch } from "lucide-react";
import {
  apiGet,
  apiList,
  apiPatch,
  apiPost,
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
import { formatDate, titleCase } from "../../lib/utils";
import type { JobApplication, JobVacancy } from "../../types";

const STATUSES = [
  "SUBMITTED",
  "INITIAL_REVIEW",
  "SHORTLISTED",
  "INTERVIEW_SCHEDULED",
  "ASSESSMENT",
  "SELECTED",
  "UNSUCCESSFUL",
  "WITHDRAWN",
  "CLOSED",
];

export default function Recruitment() {
  const [tab, setTab] = useState<"applications" | "vacancies">("applications");
  const [createOpen, setCreateOpen] = useState(false);

  const { data: summary } = useQuery({
    queryKey: ["recruitment", "summary"],
    queryFn: () => apiGet<any>("/recruitment/summary"),
  });

  return (
    <div>
      <PageHeader
        breadcrumb="People"
        title="Recruitment"
        description="Vacancies, applications, shortlisting and interview scheduling."
        actions={
          <Button icon={<Plus size={16} />} onClick={() => setCreateOpen(true)}>
            Publish vacancy
          </Button>
        }
      />

      <StatGrid>
        <StatCard
          label="Published vacancies"
          value={summary?.publishedVacancies ?? 0}
          icon={Briefcase}
        />
        <StatCard
          label="Total applications"
          value={summary?.totalApplications ?? 0}
          icon={UserSearch}
          tone="info"
        />
        <StatCard
          label="Awaiting review"
          value={
            summary?.byStatus?.find((s: any) => s.status === "SUBMITTED")
              ?._count?._all ?? 0
          }
          icon={UserSearch}
          tone="warning"
        />
        <StatCard
          label="Shortlisted"
          value={
            summary?.byStatus?.find((s: any) => s.status === "SHORTLISTED")
              ?._count?._all ?? 0
          }
          icon={UserSearch}
          tone="success"
        />
      </StatGrid>

      <Card className="mt-4">
        <div className="px-3 pt-1">
          <Tabs
            tabs={[
              { value: "applications", label: "Applications" },
              { value: "vacancies", label: "Vacancies" },
            ]}
            value={tab}
            onChange={setTab}
          />
        </div>
        {tab === "applications" ? <ApplicationsTab /> : <VacanciesTab />}
      </Card>

      <CreateVacancyModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
      />
    </div>
  );
}

function ApplicationsTab() {
  const { push } = useToast();
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [selected, setSelected] = useState<JobApplication | null>(null);

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["recruitment", "applications", page, search, status],
    queryFn: () =>
      apiList<JobApplication>(
        `/recruitment/applications${qs({ page, pageSize: 20, search, status })}`,
      ),
  });

  const changeStatus = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) =>
      apiPatch(`/recruitment/applications/${id}/status`, { status }),
    onSuccess: () => {
      push("Application status updated");
      void queryClient.invalidateQueries({ queryKey: ["recruitment"] });
    },
    onError: (err) =>
      push(
        err instanceof RequestError ? err.message : "Could not update status",
        "error",
      ),
  });

  const columns: Column<JobApplication>[] = [
    {
      key: "applicant",
      header: "Applicant",
      render: (a) => (
        <div>
          <p className="font-semibold text-ink">{a.applicantName}</p>
          <p className="text-2xs text-ink-muted">{a.applicantEmail}</p>
        </div>
      ),
    },
    {
      key: "reference",
      header: "Reference",
      render: (a) => <span className="font-mono text-2xs">{a.reference}</span>,
    },
    {
      key: "vacancy",
      header: "Position",
      render: (a) => a.vacancy?.title ?? "—",
    },
    {
      key: "createdAt",
      header: "Applied",
      render: (a) => <span className="text-xs">{formatDate(a.createdAt)}</span>,
    },
    {
      key: "status",
      header: "Status",
      render: (a) => <StatusBadge status={a.status} />,
    },
    {
      key: "actions",
      header: "",
      align: "right",
      render: (a) => (
        <Button size="sm" variant="secondary" onClick={() => setSelected(a)}>
          Review
        </Button>
      ),
    },
  ];

  return (
    <>
      <div className="flex flex-wrap items-center gap-2 border-b border-line p-3">
        <SearchInput
          value={search}
          onChange={(v) => {
            setSearch(v);
            setPage(1);
          }}
          placeholder="Search applicant or reference…"
          className="w-full sm:w-64"
        />
        <Select
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            setPage(1);
          }}
          className="w-full sm:w-48"
        >
          <option value="">All statuses</option>
          {STATUSES.map((s) => (
            <option key={s} value={s}>
              {titleCase(s)}
            </option>
          ))}
        </Select>
      </div>
      <DataTable
        columns={columns}
        rows={data?.data ?? []}
        rowKey={(a) => a.id}
        loading={isLoading}
        error={error ? (error as Error).message : null}
        onRetry={() => void refetch()}
        emptyTitle="No applications"
        emptyMessage="Applications submitted through the careers portal will appear here."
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

      <ApplicationDetail
        application={selected}
        onClose={() => setSelected(null)}
        onStatusChange={(id, s) => changeStatus.mutate({ id, status: s })}
      />
    </>
  );
}

function ApplicationDetail({
  application,
  onClose,
  onStatusChange,
}: {
  application: JobApplication | null;
  onClose: () => void;
  onStatusChange: (id: string, status: string) => void;
}) {
  const { data, isLoading } = useQuery({
    queryKey: ["recruitment", "application", application?.id],
    queryFn: () => apiGet<any>(`/recruitment/applications/${application!.id}`),
    enabled: !!application,
  });

  return (
    <Modal
      open={!!application}
      onClose={onClose}
      title={application?.applicantName ?? ""}
      description={application?.reference}
      size="lg"
    >
      {isLoading ? (
        <LoadingSkeleton rows={6} />
      ) : data ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status={data.status} />
            <Badge tone="neutral">{data.vacancy?.title}</Badge>
            <Select
              value={data.status}
              onChange={(e) => onStatusChange(data.id, e.target.value)}
              className="ml-auto w-48"
            >
              {STATUSES.map((s) => (
                <option key={s} value={s}>
                  {titleCase(s)}
                </option>
              ))}
            </Select>
          </div>

          <dl className="grid grid-cols-2 gap-3 text-[13px]">
            <div>
              <dt className="text-2xs font-semibold uppercase text-ink-faint">
                Email
              </dt>
              <dd>{data.applicantEmail}</dd>
            </div>
            <div>
              <dt className="text-2xs font-semibold uppercase text-ink-faint">
                Phone
              </dt>
              <dd>{data.phone}</dd>
            </div>
            <div>
              <dt className="text-2xs font-semibold uppercase text-ink-faint">
                Applied
              </dt>
              <dd>{formatDate(data.createdAt)}</dd>
            </div>
            <div>
              <dt className="text-2xs font-semibold uppercase text-ink-faint">
                Documents
              </dt>
              <dd>{data.documents?.length ?? 0}</dd>
            </div>
          </dl>

          <div>
            <p className="mb-1 text-2xs font-bold uppercase tracking-wide text-ink-faint">
              Supporting statement
            </p>
            <p className="text-[13px] leading-relaxed text-ink-muted">
              {data.supportingStatement}
            </p>
          </div>

          {data.qualifications?.length > 0 && (
            <div>
              <p className="mb-1.5 text-2xs font-bold uppercase tracking-wide text-ink-faint">
                Qualifications
              </p>
              <ul className="space-y-1.5">
                {data.qualifications.map((q: any) => (
                  <li
                    key={q.id}
                    className="rounded-lg border border-line px-3 py-2 text-[13px]"
                  >
                    <span className="font-medium">{q.qualification}</span>
                    <span className="text-ink-muted">
                      {" "}
                      · {q.institution}
                      {q.yearCompleted ? ` (${q.yearCompleted})` : ""}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {data.statusHistory?.length > 0 && (
            <div>
              <p className="mb-1.5 text-2xs font-bold uppercase tracking-wide text-ink-faint">
                Status history
              </p>
              <ul className="space-y-1">
                {data.statusHistory.map((h: any) => (
                  <li
                    key={h.id}
                    className="flex items-center justify-between text-2xs text-ink-muted"
                  >
                    <span>{titleCase(h.toStatus)}</span>
                    <span>{formatDate(h.createdAt)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      ) : null}
    </Modal>
  );
}

function VacanciesTab() {
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["recruitment", "vacancies"],
    queryFn: () => apiGet<JobVacancy[]>("/recruitment/vacancies"),
  });

  const columns: Column<JobVacancy>[] = [
    {
      key: "title",
      header: "Position",
      render: (v) => <span className="font-semibold text-ink">{v.title}</span>,
    },
    {
      key: "reference",
      header: "Reference",
      render: (v) => <span className="font-mono text-2xs">{v.reference}</span>,
    },
    { key: "department", header: "Department", render: (v) => v.department },
    {
      key: "positions",
      header: "Positions",
      render: (v) => <Badge tone="neutral">{v.positions}</Badge>,
    },
    {
      key: "applications",
      header: "Applications",
      render: (v) => <Badge tone="brand">{v._count?.applications ?? 0}</Badge>,
    },
    {
      key: "closingDate",
      header: "Closes",
      render: (v) => (
        <span className="text-xs">{formatDate(v.closingDate)}</span>
      ),
    },
    {
      key: "status",
      header: "Status",
      render: (v) => <StatusBadge status={v.status} />,
    },
  ];

  return (
    <DataTable
      columns={columns}
      rows={data ?? []}
      rowKey={(v) => v.id}
      loading={isLoading}
      error={error ? (error as Error).message : null}
      onRetry={() => void refetch()}
      emptyTitle="No vacancies"
      emptyMessage="Publish a vacancy to start receiving applications."
    />
  );
}

function CreateVacancyModal({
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
    department: "",
    jobCategory: "",
    description: "",
    requirements: "",
    qualifications: "",
    positions: "1",
    employmentType: "Full-time",
    location: "Main Campus",
    salaryRange: "",
    closingDate: "",
    publish: true,
  });
  const [error, setError] = useState("");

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
    try {
      await apiPost("/recruitment/vacancies", {
        title: form.title,
        department: form.department,
        jobCategory: form.jobCategory || undefined,
        description: form.description,
        requirements: form.requirements,
        qualifications: form.qualifications || undefined,
        positions: Number(form.positions) || 1,
        employmentType: form.employmentType,
        location: form.location || undefined,
        salaryRange: form.salaryRange || undefined,
        closingDate: form.closingDate || undefined,
        publish: form.publish,
      });
      push("Vacancy created");
      void queryClient.invalidateQueries({ queryKey: ["recruitment"] });
      onClose();
    } catch (err) {
      setError(
        err instanceof RequestError
          ? err.message
          : "Could not create the vacancy",
      );
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Publish a vacancy"
      description="Published vacancies appear immediately on the public careers portal."
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={submit}>Create vacancy</Button>
        </>
      }
    >
      <form onSubmit={submit} className="grid gap-3.5 sm:grid-cols-2">
        <Field label="Position title" required className="sm:col-span-2">
          <Input value={form.title} onChange={set("title")} required />
        </Field>
        <Field label="Department" required>
          <Input
            value={form.department}
            onChange={set("department")}
            required
          />
        </Field>
        <Field label="Job category">
          <Input
            value={form.jobCategory}
            onChange={set("jobCategory")}
            placeholder="e.g. ICT Support"
          />
        </Field>
        <Field label="Description" required className="sm:col-span-2">
          <Textarea
            value={form.description}
            onChange={set("description")}
            rows={3}
            required
          />
        </Field>
        <Field label="Requirements" required className="sm:col-span-2">
          <Textarea
            value={form.requirements}
            onChange={set("requirements")}
            rows={3}
            required
          />
        </Field>
        <Field label="Qualifications" className="sm:col-span-2">
          <Textarea
            value={form.qualifications}
            onChange={set("qualifications")}
            rows={2}
          />
        </Field>
        <Field label="Positions">
          <Input
            type="number"
            min={1}
            value={form.positions}
            onChange={set("positions")}
          />
        </Field>
        <Field label="Employment type">
          <Select value={form.employmentType} onChange={set("employmentType")}>
            <option>Full-time</option>
            <option>Part-time</option>
            <option>Contract</option>
            <option>Internship</option>
          </Select>
        </Field>
        <Field label="Location">
          <Input value={form.location} onChange={set("location")} />
        </Field>
        <Field label="Salary range">
          <Input
            value={form.salaryRange}
            onChange={set("salaryRange")}
            placeholder="KES 40,000 – 60,000"
          />
        </Field>
        <Field label="Closing date">
          <Input
            type="date"
            value={form.closingDate}
            onChange={set("closingDate")}
          />
        </Field>
        <div className="flex items-end">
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
          <p className="sm:col-span-2 text-xs font-medium text-danger">
            {error}
          </p>
        )}
      </form>
    </Modal>
  );
}
