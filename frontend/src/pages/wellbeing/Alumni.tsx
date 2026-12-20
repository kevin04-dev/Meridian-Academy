import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Award,
  GraduationCap,
  HeartHandshake,
  Plus,
  Users,
} from "lucide-react";
import { apiGet, apiList, apiPost, qs, RequestError } from "../../services/api";
import { StatCard, StatGrid } from "../../components/data/StatCard";
import { BarSeries, ChartCard } from "../../components/data/Charts";
import { DataTable, type Column } from "../../components/data/DataTable";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  Input,
  LoadingSkeleton,
  Modal,
  PageHeader,
  Pagination,
  SearchInput,
  Select,
  Tabs,
  Textarea,
  useToast,
} from "../../components/ui";
import { formatCurrency, formatDate, titleCase } from "../../lib/utils";

export default function Alumni() {
  const [tab, setTab] = useState<"registry" | "events" | "contributions">(
    "registry",
  );
  const queryClient = useQueryClient();
  const { push } = useToast();
  const [addOpen, setAddOpen] = useState(false);
  const [gradOpen, setGradOpen] = useState(false);
  const [eventOpen, setEventOpen] = useState(false);
  const [contribOpen, setContribOpen] = useState(false);

  const { data: stats } = useQuery({
    queryKey: ["alumni", "stats"],
    queryFn: () => apiGet<any>("/alumni/stats"),
  });

  return (
    <div>
      <PageHeader
        breadcrumb="Wellbeing"
        title="Alumni"
        description="Former students, graduation records, events and contributions."
        actions={
          <>
            <Button
              variant="secondary"
              icon={<GraduationCap size={15} />}
              onClick={() => setGradOpen(true)}
            >
              Graduate a class
            </Button>
            <Button icon={<Plus size={15} />} onClick={() => setAddOpen(true)}>
              Add alumnus
            </Button>
          </>
        }
      />

      <StatGrid>
        <StatCard
          label="Registered alumni"
          value={stats?.total ?? 0}
          icon={Users}
        />
        <StatCard
          label="Contributions"
          value={formatCurrency(stats?.totalContributions ?? 0)}
          icon={HeartHandshake}
          tone="success"
        />
        <StatCard
          label="Graduation years"
          value={stats?.byYear?.length ?? 0}
          icon={GraduationCap}
          tone="brand"
        />
        <StatCard label="Events tracked" value="—" icon={Award} tone="gold" />
      </StatGrid>

      {stats?.byYear?.length > 0 && (
        <div className="mt-4">
          <ChartCard
            title="Alumni by graduation year"
            description="Registered former students"
          >
            <BarSeries
              data={[...stats.byYear]
                .reverse()
                .map((y: any) => ({ year: String(y.year), count: y.count }))}
              xKey="year"
              series={[{ key: "count", name: "Alumni" }]}
            />
          </ChartCard>
        </div>
      )}

      <Card className="mt-4">
        <div className="px-3 pt-1">
          <Tabs
            tabs={[
              { value: "registry", label: "Registry" },
              { value: "events", label: "Events" },
              { value: "contributions", label: "Contributions" },
            ]}
            value={tab}
            onChange={setTab}
          />
        </div>
        {tab === "registry" && <RegistryTab />}
        {tab === "events" && <EventsTab onCreate={() => setEventOpen(true)} />}
        {tab === "contributions" && (
          <ContributionsTab onCreate={() => setContribOpen(true)} />
        )}
      </Card>

      <AddAlumniDialog
        open={addOpen}
        onClose={() => setAddOpen(false)}
        onDone={() => {
          push("Alumni registered");
          void queryClient.invalidateQueries({ queryKey: ["alumni"] });
        }}
      />
      <GraduateDialog
        open={gradOpen}
        onClose={() => setGradOpen(false)}
        onDone={(count) => {
          push(`${count} student(s) graduated`);
          void queryClient.invalidateQueries({ queryKey: ["alumni"] });
        }}
      />
      <EventDialog
        open={eventOpen}
        onClose={() => setEventOpen(false)}
        onDone={() => {
          push("Event created");
          void queryClient.invalidateQueries({ queryKey: ["alumni"] });
        }}
      />
      <ContributionDialog
        open={contribOpen}
        onClose={() => setContribOpen(false)}
        onDone={() => {
          push("Contribution recorded");
          void queryClient.invalidateQueries({ queryKey: ["alumni"] });
        }}
      />
    </div>
  );
}

function RegistryTab() {
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");

  const { data, isLoading } = useQuery({
    queryKey: ["alumni", "list", page, search],
    queryFn: () => apiList<any>(`/alumni${qs({ page, pageSize: 20, search })}`),
  });

  const columns: Column<any>[] = [
    {
      key: "name",
      header: "Alumnus",
      render: (a) => (
        <div>
          <p className="font-semibold">
            {a.firstName} {a.lastName}
          </p>
          <p className="text-2xs text-ink-muted">
            Class of {a.graduationYear}
            {a.classOf ? ` · ${a.classOf}` : ""}
          </p>
        </div>
      ),
    },
    {
      key: "contact",
      header: "Contact",
      render: (a) => (
        <div className="text-xs">
          <p>{a.email ?? "—"}</p>
          <p className="text-ink-muted">{a.phone ?? ""}</p>
        </div>
      ),
    },
    {
      key: "occupation",
      header: "Occupation",
      render: (a) => (
        <div className="text-xs">
          <p>{a.occupation ?? "—"}</p>
          <p className="text-ink-muted">{a.employer ?? ""}</p>
        </div>
      ),
    },
    {
      key: "contributions",
      header: "Contributions",
      align: "right",
      render: (a) => (
        <Badge tone="neutral">{a._count?.contributions ?? 0}</Badge>
      ),
    },
  ];

  return (
    <>
      <div className="border-b border-line p-3">
        <SearchInput
          value={search}
          onChange={(v) => {
            setSearch(v);
            setPage(1);
          }}
          placeholder="Search alumni…"
          className="w-full sm:w-64"
        />
      </div>
      <DataTable
        columns={columns}
        rows={data?.data ?? []}
        rowKey={(a) => a.id}
        loading={isLoading}
        emptyTitle="No alumni registered"
        emptyMessage="Add former students or graduate a class to build the registry."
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

function EventsTab({ onCreate }: { onCreate: () => void }) {
  const { data, isLoading } = useQuery({
    queryKey: ["alumni", "events"],
    queryFn: () => apiGet<any[]>("/alumni/events"),
  });

  return (
    <>
      <div className="flex justify-end border-b border-line p-3">
        <Button
          size="sm"
          variant="secondary"
          icon={<Plus size={14} />}
          onClick={onCreate}
        >
          New event
        </Button>
      </div>
      {isLoading ? (
        <LoadingSkeleton rows={3} />
      ) : !data?.length ? (
        <EmptyState title="No alumni events" illustration="students" />
      ) : (
        <ul className="divide-y divide-line/70">
          {data.map((e) => (
            <li
              key={e.id}
              className="flex flex-wrap items-center justify-between gap-2 px-4 py-3"
            >
              <div>
                <p className="text-[13px] font-semibold">{e.title}</p>
                <p className="text-2xs text-ink-muted">
                  {formatDate(e.startsAt)}
                  {e.location ? ` · ${e.location}` : ""}
                </p>
              </div>
              <Badge tone="neutral">
                {e._count?.attendances ?? 0} registered
              </Badge>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function ContributionsTab({ onCreate }: { onCreate: () => void }) {
  const [page, setPage] = useState(1);
  const { data, isLoading } = useQuery({
    queryKey: ["alumni", "contributions", page],
    queryFn: () =>
      apiList<any>(`/alumni/contributions${qs({ page, pageSize: 20 })}`),
  });

  return (
    <>
      <div className="flex items-center justify-between border-b border-line p-3">
        <p className="text-xs text-ink-muted">
          Total:{" "}
          <span className="font-semibold text-success">
            {formatCurrency(data?.meta?.totalAmount ?? 0)}
          </span>
        </p>
        <Button
          size="sm"
          variant="secondary"
          icon={<Plus size={14} />}
          onClick={onCreate}
        >
          Record contribution
        </Button>
      </div>
      {isLoading ? (
        <LoadingSkeleton rows={4} />
      ) : !data?.data.length ? (
        <EmptyState title="No contributions" illustration="data" />
      ) : (
        <ul className="divide-y divide-line/70">
          {data.data.map((c) => (
            <li
              key={c.id}
              className="flex flex-wrap items-center justify-between gap-2 px-4 py-3"
            >
              <div>
                <p className="text-[13px] font-semibold">
                  {c.alumni.firstName} {c.alumni.lastName}
                </p>
                <p className="text-2xs text-ink-muted">
                  {titleCase(c.type)} · {formatDate(c.contributedAt)}
                  {c.description ? ` · ${c.description}` : ""}
                </p>
              </div>
              <span className="font-semibold">{formatCurrency(c.amount)}</span>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function AddAlumniDialog({
  open,
  onClose,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  onDone: () => void;
}) {
  const [form, setForm] = useState({
    firstName: "",
    lastName: "",
    graduationYear: String(new Date().getFullYear()),
    email: "",
    phone: "",
    occupation: "",
  });
  const [error, setError] = useState("");

  const save = useMutation({
    mutationFn: () =>
      apiPost("/alumni", {
        firstName: form.firstName,
        lastName: form.lastName,
        graduationYear: Number(form.graduationYear),
        email: form.email || undefined,
        phone: form.phone || undefined,
        occupation: form.occupation || undefined,
      }),
    onSuccess: () => {
      onDone();
      onClose();
      setForm({
        ...form,
        firstName: "",
        lastName: "",
        email: "",
        phone: "",
        occupation: "",
      });
    },
    onError: (err) =>
      setError(err instanceof RequestError ? err.message : "Could not save"),
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Add an alumnus"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            loading={save.isPending}
            onClick={() => {
              setError("");
              if (!form.firstName || !form.lastName)
                return setError("Enter the name");
              if (!Number(form.graduationYear))
                return setError("Enter the graduation year");
              save.mutate();
            }}
          >
            Save
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="First name" required>
            <Input
              value={form.firstName}
              onChange={(e) => setForm({ ...form, firstName: e.target.value })}
            />
          </Field>
          <Field label="Last name" required>
            <Input
              value={form.lastName}
              onChange={(e) => setForm({ ...form, lastName: e.target.value })}
            />
          </Field>
        </div>
        <Field label="Graduation year" required>
          <Input
            type="number"
            value={form.graduationYear}
            onChange={(e) =>
              setForm({ ...form, graduationYear: e.target.value })
            }
          />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Email">
            <Input
              type="email"
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
            />
          </Field>
          <Field label="Phone">
            <Input
              value={form.phone}
              onChange={(e) => setForm({ ...form, phone: e.target.value })}
            />
          </Field>
        </div>
        <Field label="Occupation">
          <Input
            value={form.occupation}
            onChange={(e) => setForm({ ...form, occupation: e.target.value })}
          />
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

function GraduateDialog({
  open,
  onClose,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  onDone: (count: number) => void;
}) {
  const [year, setYear] = useState(String(new Date().getFullYear()));
  const [classId, setClassId] = useState("");
  const [error, setError] = useState("");

  const { data: classes } = useQuery({
    queryKey: ["classes"],
    queryFn: () => apiGet<any[]>("/classes"),
    enabled: open,
  });

  const save = useMutation({
    mutationFn: () =>
      apiPost<any>("/alumni/graduate", {
        graduationYear: Number(year),
        classId: classId || undefined,
      }),
    onSuccess: (r) => {
      onDone(r.graduated);
      onClose();
    },
    onError: (err) =>
      setError(
        err instanceof RequestError ? err.message : "Could not graduate",
      ),
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Graduate a class"
      description="Creates alumni records and marks the students as graduated."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            loading={save.isPending}
            onClick={() => {
              setError("");
              if (!Number(year)) return setError("Enter the graduation year");
              save.mutate();
            }}
          >
            Graduate
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Graduation year" required>
          <Input
            type="number"
            value={year}
            onChange={(e) => setYear(e.target.value)}
          />
        </Field>
        <Field
          label="Class"
          hint="Leave blank to graduate every active student."
        >
          <Select value={classId} onChange={(e) => setClassId(e.target.value)}>
            <option value="">All classes</option>
            {classes?.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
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

function EventDialog({
  open,
  onClose,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  onDone: () => void;
}) {
  const [title, setTitle] = useState("");
  const [startsAt, setStartsAt] = useState("");
  const [location, setLocation] = useState("");
  const [error, setError] = useState("");

  const save = useMutation({
    mutationFn: () =>
      apiPost("/alumni/events", {
        title,
        startsAt: new Date(startsAt).toISOString(),
        location: location || undefined,
      }),
    onSuccess: () => {
      onDone();
      onClose();
      setTitle("");
    },
    onError: (err) =>
      setError(err instanceof RequestError ? err.message : "Could not create"),
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="New alumni event"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            loading={save.isPending}
            onClick={() => {
              setError("");
              if (title.trim().length < 3) return setError("Enter a title");
              if (!startsAt) return setError("Choose a date and time");
              save.mutate();
            }}
          >
            Create
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Title" required>
          <Input value={title} onChange={(e) => setTitle(e.target.value)} />
        </Field>
        <Field label="Starts at" required>
          <Input
            type="datetime-local"
            value={startsAt}
            onChange={(e) => setStartsAt(e.target.value)}
          />
        </Field>
        <Field label="Location">
          <Input
            value={location}
            onChange={(e) => setLocation(e.target.value)}
          />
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

function ContributionDialog({
  open,
  onClose,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  onDone: () => void;
}) {
  const [alumniId, setAlumniId] = useState("");
  const [type, setType] = useState("CASH");
  const [amount, setAmount] = useState("");
  const [description, setDescription] = useState("");
  const [error, setError] = useState("");

  const { data: alumni } = useQuery({
    queryKey: ["alumni", "picker"],
    queryFn: () => apiList<any>("/alumni?pageSize=200"),
    enabled: open,
  });

  const save = useMutation({
    mutationFn: () =>
      apiPost("/alumni/contributions", {
        alumniId,
        type,
        amount: Number(amount) || 0,
        description: description || undefined,
      }),
    onSuccess: () => {
      onDone();
      onClose();
      setAmount("");
      setDescription("");
    },
    onError: (err) =>
      setError(err instanceof RequestError ? err.message : "Could not record"),
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Record a contribution"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            loading={save.isPending}
            onClick={() => {
              setError("");
              if (!alumniId) return setError("Select an alumnus");
              save.mutate();
            }}
          >
            Record
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Alumnus" required>
          <Select
            value={alumniId}
            onChange={(e) => setAlumniId(e.target.value)}
          >
            <option value="">Select…</option>
            {alumni?.data.map((a: any) => (
              <option key={a.id} value={a.id}>
                {a.firstName} {a.lastName} ({a.graduationYear})
              </option>
            ))}
          </Select>
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Type">
            <Select value={type} onChange={(e) => setType(e.target.value)}>
              <option value="CASH">Cash</option>
              <option value="IN_KIND">In kind</option>
              <option value="PLEDGE">Pledge</option>
            </Select>
          </Field>
          <Field label="Amount (KES)">
            <Input
              type="number"
              min={0}
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </Field>
        </div>
        <Field label="Description">
          <Textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={2}
          />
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
