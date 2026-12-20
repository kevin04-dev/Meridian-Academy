import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BedDouble,
  DoorOpen,
  LogOut,
  Plus,
  ShieldCheck,
  Users,
} from "lucide-react";
import { apiGet, apiList, apiPost, qs, RequestError } from "../../services/api";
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
  SearchInput,
  Select,
  StatusBadge,
  Tabs,
  Textarea,
  useToast,
} from "../../components/ui";
import { formatDateTime, titleCase } from "../../lib/utils";

type Tab =
  | "dormitories"
  | "residents"
  | "movements"
  | "inspections"
  | "incidents";

export default function Boarding() {
  const [tab, setTab] = useState<Tab>("dormitories");
  const queryClient = useQueryClient();
  const { push } = useToast();
  const [allocOpen, setAllocOpen] = useState(false);
  const [dormOpen, setDormOpen] = useState(false);
  const [moveOpen, setMoveOpen] = useState(false);
  const [incidentOpen, setIncidentOpen] = useState(false);
  const [inspectOpen, setInspectOpen] = useState(false);

  const { data: summary } = useQuery({
    queryKey: ["boarding", "summary"],
    queryFn: () => apiGet<any>("/boarding/summary"),
  });

  return (
    <div>
      <PageHeader
        breadcrumb="Operations"
        title="Boarding"
        description="Dormitories, bed allocation, student movement, inspections and incidents."
        actions={
          <Button icon={<Plus size={15} />} onClick={() => setAllocOpen(true)}>
            Allocate a bed
          </Button>
        }
      />

      <StatGrid>
        <StatCard
          label="Dormitories"
          value={summary?.dormitories ?? 0}
          icon={DoorOpen}
        />
        <StatCard
          label="Occupancy"
          value={`${summary?.occupancyRate ?? 0}%`}
          icon={BedDouble}
          tone="brand"
          hint={`${summary?.occupied ?? 0} of ${summary?.totalBeds ?? 0} beds`}
        />
        <StatCard
          label="Beds available"
          value={summary?.available ?? 0}
          icon={Users}
          tone="success"
        />
        <StatCard
          label="Open incidents"
          value={summary?.openIncidents ?? 0}
          icon={ShieldCheck}
          tone={summary?.openIncidents ? "warning" : "success"}
        />
      </StatGrid>

      <Card className="mt-4">
        <div className="px-3 pt-1">
          <Tabs
            tabs={[
              { value: "dormitories", label: "Dormitories" },
              { value: "residents", label: "Residents" },
              { value: "movements", label: "Movement" },
              { value: "inspections", label: "Inspections" },
              { value: "incidents", label: "Incidents" },
            ]}
            value={tab}
            onChange={setTab}
          />
        </div>

        {tab === "dormitories" && (
          <DormitoriesTab onCreate={() => setDormOpen(true)} />
        )}
        {tab === "residents" && <ResidentsTab />}
        {tab === "movements" && (
          <MovementsTab onCreate={() => setMoveOpen(true)} />
        )}
        {tab === "inspections" && (
          <InspectionsTab onCreate={() => setInspectOpen(true)} />
        )}
        {tab === "incidents" && (
          <IncidentsTab onCreate={() => setIncidentOpen(true)} />
        )}
      </Card>

      <AllocateBedDialog
        open={allocOpen}
        onClose={() => setAllocOpen(false)}
        onDone={() => {
          push("Bed allocated");
          void queryClient.invalidateQueries({ queryKey: ["boarding"] });
        }}
      />
      <DormitoryDialog
        open={dormOpen}
        onClose={() => setDormOpen(false)}
        onDone={() => {
          push("Dormitory created");
          void queryClient.invalidateQueries({ queryKey: ["boarding"] });
        }}
      />
      <MovementDialog
        open={moveOpen}
        onClose={() => setMoveOpen(false)}
        onDone={() => {
          push("Movement recorded");
          void queryClient.invalidateQueries({ queryKey: ["boarding"] });
        }}
      />
      <InspectionDialog
        open={inspectOpen}
        onClose={() => setInspectOpen(false)}
        onDone={() => {
          push("Inspection recorded");
          void queryClient.invalidateQueries({ queryKey: ["boarding"] });
        }}
      />
      <IncidentDialog
        open={incidentOpen}
        onClose={() => setIncidentOpen(false)}
        onDone={() => {
          push("Incident recorded");
          void queryClient.invalidateQueries({ queryKey: ["boarding"] });
        }}
      />
    </div>
  );
}

function DormitoriesTab({ onCreate }: { onCreate: () => void }) {
  const { data, isLoading } = useQuery({
    queryKey: ["boarding", "dormitories"],
    queryFn: () => apiGet<any[]>("/boarding/dormitories"),
  });

  if (isLoading) return <LoadingSkeleton rows={4} />;
  if (!data?.length)
    return (
      <EmptyState
        title="No dormitories"
        message="Create a dormitory with rooms and beds to begin allocating students."
        action={<Button onClick={onCreate}>Create dormitory</Button>}
        illustration="students"
      />
    );

  return (
    <>
      <div className="flex justify-end border-b border-line p-3">
        <Button
          size="sm"
          variant="secondary"
          icon={<Plus size={14} />}
          onClick={onCreate}
        >
          New dormitory
        </Button>
      </div>
      <div className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-3">
        {data.map((d) => (
          <div key={d.id} className="rounded-lg border border-line p-3">
            <div className="flex items-center justify-between">
              <p className="text-[13px] font-semibold">{d.name}</p>
              {d.gender && <Badge tone="neutral">{d.gender}</Badge>}
            </div>
            <p className="mt-1 text-2xs text-ink-muted">
              {d.rooms} room(s) · {d.totalBeds} beds
            </p>
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-line">
              <div
                className="h-full rounded-full bg-brand"
                style={{
                  width: `${d.totalBeds ? (d.occupied / d.totalBeds) * 100 : 0}%`,
                }}
              />
            </div>
            <p className="mt-1 text-2xs text-ink-faint">
              {d.occupied} occupied · {d.available} free
            </p>
            {d.houseMasters.length > 0 && (
              <p className="mt-2 text-2xs text-ink-muted">
                House master: {d.houseMasters.join(", ")}
              </p>
            )}
          </div>
        ))}
      </div>
    </>
  );
}

function ResidentsTab() {
  const queryClient = useQueryClient();
  const { push } = useToast();
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");

  const { data, isLoading } = useQuery({
    queryKey: ["boarding", "residents", page, search],
    queryFn: () =>
      apiList<any>(`/boarding/residents${qs({ page, pageSize: 20, search })}`),
  });

  const release = useMutation({
    mutationFn: (studentId: string) =>
      apiPost(`/boarding/allocations/${studentId}/release`),
    onSuccess: () => {
      push("Bed released");
      void queryClient.invalidateQueries({ queryKey: ["boarding"] });
    },
    onError: (err) =>
      push(
        err instanceof RequestError ? err.message : "Could not release",
        "error",
      ),
  });

  const columns: Column<any>[] = [
    {
      key: "student",
      header: "Student",
      render: (r) => (
        <div>
          <p className="font-semibold">
            {r.student.firstName} {r.student.lastName}
          </p>
          <p className="text-2xs text-ink-muted">
            {r.student.admissionNumber} · {r.student.class?.name ?? "—"}
          </p>
        </div>
      ),
    },
    {
      key: "bed",
      header: "Bed",
      render: (r) => (
        <span className="text-[13px]">
          {r.bed.room.dormitory.name} · {r.bed.room.name} · {r.bed.label}
        </span>
      ),
    },
    {
      key: "allocatedAt",
      header: "Since",
      render: (r) => (
        <span className="text-xs">{formatDateTime(r.allocatedAt)}</span>
      ),
    },
    {
      key: "actions",
      header: "",
      render: (r) => (
        <Button
          size="sm"
          variant="ghost"
          onClick={() => release.mutate(r.student.id)}
        >
          Release
        </Button>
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
          placeholder="Search resident…"
          className="w-full sm:w-64"
        />
      </div>
      <DataTable
        columns={columns}
        rows={data?.data ?? []}
        rowKey={(r) => r.id}
        loading={isLoading}
        emptyTitle="No residents"
      />
    </>
  );
}

function MovementsTab({ onCreate }: { onCreate: () => void }) {
  const { data, isLoading } = useQuery({
    queryKey: ["boarding", "movements"],
    queryFn: () => apiList<any>("/boarding/movements?pageSize=50"),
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
          Record movement
        </Button>
      </div>
      {isLoading ? (
        <LoadingSkeleton rows={4} />
      ) : !data?.data.length ? (
        <EmptyState title="No movements recorded" illustration="students" />
      ) : (
        <ul className="divide-y divide-line/70">
          {data.data.map((m) => (
            <li
              key={m.id}
              className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5"
            >
              <div>
                <p className="text-[13px] font-medium">
                  {m.student.firstName} {m.student.lastName}
                </p>
                <p className="text-2xs text-ink-muted">
                  {titleCase(m.type)} · left {formatDateTime(m.leavesAt)}
                  {m.destination ? ` · ${m.destination}` : ""}
                </p>
              </div>
              <Badge tone={m.returnsAt ? "success" : "warning"}>
                {m.returnsAt ? "Returned" : "Away"}
              </Badge>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function InspectionsTab({ onCreate }: { onCreate: () => void }) {
  const { data, isLoading } = useQuery({
    queryKey: ["boarding", "inspections"],
    queryFn: () => apiGet<any[]>("/boarding/inspections"),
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
          Record inspection
        </Button>
      </div>
      {isLoading ? (
        <LoadingSkeleton rows={4} />
      ) : !data?.length ? (
        <EmptyState title="No inspections" illustration="students" />
      ) : (
        <ul className="divide-y divide-line/70">
          {data.map((i) => (
            <li key={i.id} className="px-4 py-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[13px] font-semibold">
                  {i.dormitory.name} · {formatDateTime(i.inspectedAt)}
                </p>
                <Badge
                  tone={
                    i.outcome === "PASS"
                      ? "success"
                      : i.outcome === "FAIL"
                        ? "danger"
                        : "warning"
                  }
                >
                  {titleCase(i.outcome)}
                </Badge>
              </div>
              {i.findings && (
                <p className="mt-1 text-xs text-ink-muted">{i.findings}</p>
              )}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function IncidentsTab({ onCreate }: { onCreate: () => void }) {
  const { data, isLoading } = useQuery({
    queryKey: ["boarding", "incidents"],
    queryFn: () => apiGet<any[]>("/boarding/incidents"),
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
          Record incident
        </Button>
      </div>
      {isLoading ? (
        <LoadingSkeleton rows={4} />
      ) : !data?.length ? (
        <EmptyState title="No incidents" illustration="students" />
      ) : (
        <ul className="divide-y divide-line/70">
          {data.map((i) => (
            <li key={i.id} className="px-4 py-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[13px] font-semibold">{i.category}</p>
                <div className="flex items-center gap-2">
                  <StatusBadge status={i.severity} />
                  <Badge tone={i.resolvedAt ? "success" : "warning"}>
                    {i.resolvedAt ? "Resolved" : "Open"}
                  </Badge>
                </div>
              </div>
              <p className="mt-1 text-xs text-ink-muted">{i.description}</p>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

// ---------------------------------------------------------------- dialogs
function AllocateBedDialog({
  open,
  onClose,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  onDone: () => void;
}) {
  const [studentId, setStudentId] = useState("");
  const [bedId, setBedId] = useState("");
  const [error, setError] = useState("");

  const { data: students } = useQuery({
    queryKey: ["students", "picker"],
    queryFn: () => apiList<any>(`/students${qs({ pageSize: 200 })}`),
    enabled: open,
  });
  const { data: beds } = useQuery({
    queryKey: ["boarding", "beds"],
    queryFn: () => apiGet<any[]>("/boarding/beds"),
    enabled: open,
  });

  const save = useMutation({
    mutationFn: () => apiPost("/boarding/allocations", { studentId, bedId }),
    onSuccess: () => {
      onDone();
      onClose();
      setStudentId("");
      setBedId("");
    },
    onError: (err) =>
      setError(
        err instanceof RequestError ? err.message : "Could not allocate",
      ),
  });

  const available = beds?.filter((b) => !b.isOccupied) ?? [];

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Allocate a bed"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            loading={save.isPending}
            onClick={() => {
              setError("");
              if (!studentId) return setError("Select a student");
              if (!bedId) return setError("Select a bed");
              save.mutate();
            }}
          >
            Allocate
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Student" required>
          <Select
            value={studentId}
            onChange={(e) => setStudentId(e.target.value)}
          >
            <option value="">Select…</option>
            {students?.data.map((s) => (
              <option key={s.id} value={s.id}>
                {s.firstName} {s.lastName} — {s.admissionNumber}
              </option>
            ))}
          </Select>
        </Field>
        <Field
          label="Available bed"
          required
          hint={`${available.length} bed(s) free`}
        >
          <Select value={bedId} onChange={(e) => setBedId(e.target.value)}>
            <option value="">Select…</option>
            {available.map((b) => (
              <option key={b.id} value={b.id}>
                {b.room.dormitory.name} · {b.room.name} · {b.label}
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

function DormitoryDialog({
  open,
  onClose,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  onDone: () => void;
}) {
  const [name, setName] = useState("");
  const [gender, setGender] = useState("");
  const [rooms, setRooms] = useState("4");
  const [bedsPerRoom, setBedsPerRoom] = useState("6");
  const [error, setError] = useState("");

  const save = useMutation({
    mutationFn: () =>
      apiPost("/boarding/dormitories", {
        name,
        gender: gender || undefined,
        capacity: Number(rooms) * Number(bedsPerRoom),
        rooms: Array.from({ length: Number(rooms) }, (_, i) => ({
          name: `Room ${i + 1}`,
          capacity: Number(bedsPerRoom),
          beds: Number(bedsPerRoom),
        })),
      }),
    onSuccess: () => {
      onDone();
      onClose();
      setName("");
    },
    onError: (err) =>
      setError(err instanceof RequestError ? err.message : "Could not create"),
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="New dormitory"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            loading={save.isPending}
            onClick={() => {
              setError("");
              if (name.trim().length < 2)
                return setError("Enter the dormitory name");
              if (Number(rooms) < 1 || Number(bedsPerRoom) < 1)
                return setError("Enter room and bed counts");
              save.mutate();
            }}
          >
            Create
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Name" required>
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Kilimanjaro House"
          />
        </Field>
        <Field label="Gender">
          <Select value={gender} onChange={(e) => setGender(e.target.value)}>
            <option value="">Mixed / not specified</option>
            <option value="Male">Male</option>
            <option value="Female">Female</option>
          </Select>
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Rooms" required>
            <Input
              type="number"
              min={1}
              value={rooms}
              onChange={(e) => setRooms(e.target.value)}
            />
          </Field>
          <Field label="Beds per room" required>
            <Input
              type="number"
              min={1}
              value={bedsPerRoom}
              onChange={(e) => setBedsPerRoom(e.target.value)}
            />
          </Field>
        </div>
        <p className="text-2xs text-ink-muted">
          Capacity: {Number(rooms) * Number(bedsPerRoom)} beds
        </p>
        {error && (
          <p className="rounded-lg bg-danger/5 px-3 py-2 text-xs text-danger">
            {error}
          </p>
        )}
      </div>
    </Modal>
  );
}

function MovementDialog({
  open,
  onClose,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  onDone: () => void;
}) {
  const [studentId, setStudentId] = useState("");
  const [type, setType] = useState("EXEAT");
  const [destination, setDestination] = useState("");
  const [reason, setReason] = useState("");
  const [leavesAt, setLeavesAt] = useState("");
  const [returnsAt, setReturnsAt] = useState("");
  const [error, setError] = useState("");

  const { data: residents } = useQuery({
    queryKey: ["boarding", "residents", "picker"],
    queryFn: () => apiList<any>("/boarding/residents?pageSize=200"),
    enabled: open,
  });

  const save = useMutation({
    mutationFn: () =>
      apiPost("/boarding/movements", {
        studentId,
        type,
        destination: destination || undefined,
        reason: reason || undefined,
        leavesAt: new Date(leavesAt).toISOString(),
        returnsAt: returnsAt ? new Date(returnsAt).toISOString() : undefined,
      }),
    onSuccess: () => {
      onDone();
      onClose();
    },
    onError: (err) =>
      setError(err instanceof RequestError ? err.message : "Could not record"),
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Record student movement"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            loading={save.isPending}
            onClick={() => {
              setError("");
              if (!studentId) return setError("Select a resident");
              if (!leavesAt) return setError("Choose a departure time");
              save.mutate();
            }}
          >
            Record
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Resident" required>
          <Select
            value={studentId}
            onChange={(e) => setStudentId(e.target.value)}
          >
            <option value="">Select…</option>
            {residents?.data.map((r: any) => (
              <option key={r.student.id} value={r.student.id}>
                {r.student.firstName} {r.student.lastName} —{" "}
                {r.student.admissionNumber}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Type" required>
          <Select value={type} onChange={(e) => setType(e.target.value)}>
            {["EXEAT", "SICK_BAY", "HOME_VISIT", "HOSPITAL", "OTHER"].map(
              (t) => (
                <option key={t} value={t}>
                  {titleCase(t)}
                </option>
              ),
            )}
          </Select>
        </Field>
        <Field label="Destination">
          <Input
            value={destination}
            onChange={(e) => setDestination(e.target.value)}
          />
        </Field>
        <Field label="Reason">
          <Textarea
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            rows={2}
          />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Leaves at" required>
            <Input
              type="datetime-local"
              value={leavesAt}
              onChange={(e) => setLeavesAt(e.target.value)}
            />
          </Field>
          <Field label="Expected return">
            <Input
              type="datetime-local"
              value={returnsAt}
              onChange={(e) => setReturnsAt(e.target.value)}
            />
          </Field>
        </div>
        {error && (
          <p className="rounded-lg bg-danger/5 px-3 py-2 text-xs text-danger">
            {error}
          </p>
        )}
      </div>
    </Modal>
  );
}

function InspectionDialog({
  open,
  onClose,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  onDone: () => void;
}) {
  const [dormitoryId, setDormitoryId] = useState("");
  const [outcome, setOutcome] = useState("PASS");
  const [score, setScore] = useState("");
  const [findings, setFindings] = useState("");
  const [actions, setActions] = useState("");
  const [error, setError] = useState("");

  const { data: dormitories } = useQuery({
    queryKey: ["boarding", "dormitories"],
    queryFn: () => apiGet<any[]>("/boarding/dormitories"),
    enabled: open,
  });

  const save = useMutation({
    mutationFn: () =>
      apiPost("/boarding/inspections", {
        dormitoryId,
        outcome,
        score: score ? Number(score) : undefined,
        findings: findings || undefined,
        actions: actions || undefined,
      }),
    onSuccess: () => {
      onDone();
      onClose();
    },
    onError: (err) =>
      setError(err instanceof RequestError ? err.message : "Could not record"),
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Record dormitory inspection"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            loading={save.isPending}
            onClick={() => {
              setError("");
              if (!dormitoryId) return setError("Select a dormitory");
              save.mutate();
            }}
          >
            Record
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Dormitory" required>
          <Select
            value={dormitoryId}
            onChange={(e) => setDormitoryId(e.target.value)}
          >
            <option value="">Select…</option>
            {dormitories?.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </Select>
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Outcome" required>
            <Select
              value={outcome}
              onChange={(e) => setOutcome(e.target.value)}
            >
              <option value="PASS">Pass</option>
              <option value="NEEDS_ATTENTION">Needs attention</option>
              <option value="FAIL">Fail</option>
            </Select>
          </Field>
          <Field label="Score (0–100)">
            <Input
              type="number"
              min={0}
              max={100}
              value={score}
              onChange={(e) => setScore(e.target.value)}
            />
          </Field>
        </div>
        <Field label="Findings">
          <Textarea
            value={findings}
            onChange={(e) => setFindings(e.target.value)}
            rows={2}
          />
        </Field>
        <Field label="Actions agreed">
          <Textarea
            value={actions}
            onChange={(e) => setActions(e.target.value)}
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

function IncidentDialog({
  open,
  onClose,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  onDone: () => void;
}) {
  const [dormitoryId, setDormitoryId] = useState("");
  const [category, setCategory] = useState("");
  const [severity, setSeverity] = useState("MINOR");
  const [description, setDescription] = useState("");
  const [actionTaken, setActionTaken] = useState("");
  const [error, setError] = useState("");

  const { data: dormitories } = useQuery({
    queryKey: ["boarding", "dormitories"],
    queryFn: () => apiGet<any[]>("/boarding/dormitories"),
    enabled: open,
  });

  const save = useMutation({
    mutationFn: () =>
      apiPost("/boarding/incidents", {
        dormitoryId: dormitoryId || undefined,
        category,
        severity,
        description,
        actionTaken: actionTaken || undefined,
      }),
    onSuccess: () => {
      onDone();
      onClose();
    },
    onError: (err) =>
      setError(err instanceof RequestError ? err.message : "Could not record"),
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Record boarding incident"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            loading={save.isPending}
            onClick={() => {
              setError("");
              if (category.trim().length < 2)
                return setError("Enter a category");
              if (description.trim().length < 5)
                return setError("Describe the incident");
              save.mutate();
            }}
          >
            Record
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Dormitory">
            <Select
              value={dormitoryId}
              onChange={(e) => setDormitoryId(e.target.value)}
            >
              <option value="">Not specified</option>
              {dormitories?.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Severity">
            <Select
              value={severity}
              onChange={(e) => setSeverity(e.target.value)}
            >
              {["MINOR", "MODERATE", "SERIOUS", "CRITICAL"].map((s) => (
                <option key={s} value={s}>
                  {titleCase(s)}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <Field label="Category" required>
          <Input
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            placeholder="e.g. Curfew breach"
          />
        </Field>
        <Field label="Description" required>
          <Textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={3}
          />
        </Field>
        <Field label="Action taken">
          <Textarea
            value={actionTaken}
            onChange={(e) => setActionTaken(e.target.value)}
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
