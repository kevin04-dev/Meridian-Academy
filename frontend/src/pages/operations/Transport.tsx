import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  Bus,
  CalendarCheck,
  Plus,
  Route,
  UserRound,
} from "lucide-react";
import {
  apiGet,
  apiList,
  apiPatch,
  apiPost,
  apiDelete,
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
  SearchInput,
  Select,
  StatusBadge,
  Tabs,
  useToast,
} from "../../components/ui";
import { formatCurrency, formatDate, titleCase } from "../../lib/utils";

type Tab = "routes" | "vehicles" | "drivers" | "allocations" | "attendance";

export default function Transport() {
  const [tab, setTab] = useState<Tab>("routes");
  const { push } = useToast();
  const queryClient = useQueryClient();
  const [vehicleOpen, setVehicleOpen] = useState(false);
  const [driverOpen, setDriverOpen] = useState(false);
  const [routeOpen, setRouteOpen] = useState(false);
  const [allocOpen, setAllocOpen] = useState(false);
  const [confirmId, setConfirmId] = useState<string | null>(null);

  const { data: summary } = useQuery({
    queryKey: ["transport", "summary"],
    queryFn: () => apiGet<any>("/transport/summary"),
  });

  const release = useMutation({
    mutationFn: (id: string) => apiDelete(`/transport/allocations/${id}`),
    onSuccess: () => {
      push("Allocation removed");
      setConfirmId(null);
      void queryClient.invalidateQueries({ queryKey: ["transport"] });
    },
    onError: (err) =>
      push(
        err instanceof RequestError ? err.message : "Could not remove",
        "error",
      ),
  });

  return (
    <div>
      <PageHeader
        breadcrumb="Operations"
        title="Transport"
        description="Vehicles, routes, student allocation and transport attendance."
        actions={
          <Button icon={<Plus size={15} />} onClick={() => setRouteOpen(true)}>
            New route
          </Button>
        }
      />

      <StatGrid>
        <StatCard
          label="Active vehicles"
          value={summary?.activeVehicles ?? 0}
          icon={Bus}
        />
        <StatCard
          label="Routes"
          value={summary?.activeRoutes ?? 0}
          icon={Route}
          tone="brand"
        />
        <StatCard
          label="Students on transport"
          value={summary?.studentsOnTransport ?? 0}
          icon={UserRound}
          tone="info"
        />
        <StatCard
          label="Expiring licences"
          value={summary?.driversWithExpiringLicence ?? 0}
          icon={AlertTriangle}
          tone={summary?.driversWithExpiringLicence ? "warning" : "success"}
          hint="Within 30 days"
        />
      </StatGrid>

      <Card className="mt-4">
        <div className="px-3 pt-1">
          <Tabs
            tabs={[
              { value: "routes", label: "Routes" },
              { value: "vehicles", label: "Vehicles" },
              { value: "drivers", label: "Drivers" },
              { value: "allocations", label: "Allocations" },
              { value: "attendance", label: "Attendance" },
            ]}
            value={tab}
            onChange={setTab}
          />
        </div>

        {tab === "routes" && <RoutesTab />}
        {tab === "vehicles" && (
          <VehiclesTab onCreate={() => setVehicleOpen(true)} />
        )}
        {tab === "drivers" && (
          <DriversTab onCreate={() => setDriverOpen(true)} />
        )}
        {tab === "allocations" && (
          <AllocationsTab
            onRemove={setConfirmId}
            onCreate={() => setAllocOpen(true)}
          />
        )}
        {tab === "attendance" && <AttendanceTab />}
      </Card>

      <VehicleDialog
        open={vehicleOpen}
        onClose={() => setVehicleOpen(false)}
        onDone={() => {
          push("Vehicle registered");
          void queryClient.invalidateQueries({ queryKey: ["transport"] });
        }}
      />
      <DriverDialog
        open={driverOpen}
        onClose={() => setDriverOpen(false)}
        onDone={() => {
          push("Driver registered");
          void queryClient.invalidateQueries({ queryKey: ["transport"] });
        }}
      />
      <RouteDialog
        open={routeOpen}
        onClose={() => setRouteOpen(false)}
        onDone={() => {
          push("Route created");
          void queryClient.invalidateQueries({ queryKey: ["transport"] });
        }}
      />
      <AllocationDialog
        open={allocOpen}
        onClose={() => setAllocOpen(false)}
        onDone={() => {
          push("Student allocated to route");
          void queryClient.invalidateQueries({ queryKey: ["transport"] });
        }}
      />

      <ConfirmDialog
        open={!!confirmId}
        onClose={() => setConfirmId(null)}
        onConfirm={() => confirmId && release.mutate(confirmId)}
        loading={release.isPending}
        title="Remove allocation"
        message="The student will no longer be assigned to this route. Transport fees already billed are not reversed."
        confirmLabel="Remove"
      />
    </div>
  );
}

// ---------------------------------------------------------------- routes
function RoutesTab() {
  const { data, isLoading } = useQuery({
    queryKey: ["transport", "routes"],
    queryFn: () => apiGet<any[]>("/transport/routes"),
  });

  if (isLoading) return <LoadingSkeleton rows={4} />;
  if (!data?.length)
    return (
      <EmptyState
        title="No routes"
        message="Create a route to begin."
        illustration="students"
      />
    );

  return (
    <ul className="divide-y divide-line/70">
      {data.map((r) => (
        <li key={r.id} className="px-4 py-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-[13px] font-semibold">{r.name}</p>
              <p className="text-2xs text-ink-muted">
                {r.vehicle?.registration ?? "No vehicle"} ·{" "}
                {r.driver?.name ?? "No driver"} · {formatCurrency(r.feeAmount)}{" "}
                per term
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Badge
                tone={
                  r.seatsFree > 5
                    ? "success"
                    : r.seatsFree > 0
                      ? "warning"
                      : "danger"
                }
              >
                {r.seatsUsed}/{r.vehicle?.capacity ?? "—"} seats
              </Badge>
            </div>
          </div>
          {r.stops?.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {r.stops.map((s: any) => (
                <span
                  key={s.id}
                  className="rounded-full bg-canvas px-2 py-0.5 text-2xs text-ink-muted"
                >
                  {s.sequence}. {s.name}
                  {s.pickupTime ? ` · ${s.pickupTime}` : ""}
                </span>
              ))}
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}

// ---------------------------------------------------------------- vehicles
function VehiclesTab({ onCreate }: { onCreate: () => void }) {
  const { data, isLoading } = useQuery({
    queryKey: ["transport", "vehicles"],
    queryFn: () => apiGet<any[]>("/transport/vehicles"),
  });

  const columns: Column<any>[] = [
    {
      key: "registration",
      header: "Vehicle",
      render: (v) => (
        <div>
          <p className="font-mono font-semibold">{v.registration}</p>
          <p className="text-2xs text-ink-muted">
            {[v.make, v.model, v.year].filter(Boolean).join(" ") || "—"}
          </p>
        </div>
      ),
    },
    {
      key: "capacity",
      header: "Capacity",
      align: "right",
      render: (v) => v.capacity,
    },
    {
      key: "insuranceExpiry",
      header: "Insurance",
      render: (v) => (
        <span className="text-xs">
          {formatDate(v.insuranceExpiry)}{" "}
          {v.insuranceExpiry && new Date(v.insuranceExpiry) < new Date() && (
            <Badge tone="danger">Expired</Badge>
          )}
        </span>
      ),
    },
    {
      key: "status",
      header: "Status",
      render: (v) => <StatusBadge status={v.status} />,
    },
  ];

  return (
    <>
      <div className="flex justify-end border-b border-line p-3">
        <Button
          size="sm"
          variant="secondary"
          icon={<Plus size={14} />}
          onClick={onCreate}
        >
          Register vehicle
        </Button>
      </div>
      <DataTable
        columns={columns}
        rows={data ?? []}
        rowKey={(v) => v.id}
        loading={isLoading}
        emptyTitle="No vehicles"
      />
    </>
  );
}

// ---------------------------------------------------------------- drivers
function DriversTab({ onCreate }: { onCreate: () => void }) {
  const { data, isLoading } = useQuery({
    queryKey: ["transport", "drivers"],
    queryFn: () => apiGet<any[]>("/transport/drivers"),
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
          Register driver
        </Button>
      </div>
      {isLoading ? (
        <LoadingSkeleton rows={3} />
      ) : !data?.length ? (
        <EmptyState title="No drivers" illustration="students" />
      ) : (
        <ul className="divide-y divide-line/70">
          {data.map((d) => {
            const expiring =
              d.licenceExpiry &&
              new Date(d.licenceExpiry) < new Date(Date.now() + 30 * 86400000);
            return (
              <li
                key={d.id}
                className="flex flex-wrap items-center justify-between gap-2 px-4 py-3"
              >
                <div>
                  <p className="text-[13px] font-semibold">{d.name}</p>
                  <p className="text-2xs text-ink-muted">
                    {d.phone} · Licence {d.licenceNumber}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {expiring && <Badge tone="warning">Licence expiring</Badge>}
                  <Badge tone={d.isActive ? "success" : "neutral"}>
                    {d.isActive ? "Active" : "Inactive"}
                  </Badge>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}

// ---------------------------------------------------------------- allocations
function AllocationsTab({
  onRemove,
  onCreate,
}: {
  onRemove: (id: string) => void;
  onCreate: () => void;
}) {
  const [search, setSearch] = useState("");
  const { data, isLoading } = useQuery({
    queryKey: ["transport", "allocations", search],
    queryFn: () =>
      apiList<any>(`/transport/allocations${qs({ pageSize: 50, search })}`),
  });

  const columns: Column<any>[] = [
    {
      key: "student",
      header: "Student",
      render: (a) => (
        <div>
          <p className="font-semibold">
            {a.student.firstName} {a.student.lastName}
          </p>
          <p className="text-2xs text-ink-muted">
            {a.student.admissionNumber} · {a.student.class?.name ?? "—"}
          </p>
        </div>
      ),
    },
    { key: "route", header: "Route", render: (a) => a.route.name },
    {
      key: "fee",
      header: "Fee",
      align: "right",
      render: (a) => formatCurrency(a.route.feeAmount),
    },
    {
      key: "actions",
      header: "",
      render: (a) => (
        <Button size="sm" variant="ghost" onClick={() => onRemove(a.id)}>
          Remove
        </Button>
      ),
    },
  ];

  return (
    <>
      <div className="flex flex-wrap items-center gap-2 border-b border-line p-3">
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder="Search student…"
          className="w-full sm:w-64"
        />
        <Button
          size="sm"
          className="ml-auto"
          icon={<Plus size={14} />}
          onClick={onCreate}
        >
          Allocate student
        </Button>
      </div>
      <DataTable
        columns={columns}
        rows={data?.data ?? []}
        rowKey={(a) => a.id}
        loading={isLoading}
        emptyTitle="No allocations"
      />
    </>
  );
}

// ---------------------------------------------------------------- attendance
function AttendanceTab() {
  const queryClient = useQueryClient();
  const { push } = useToast();
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [draft, setDraft] = useState<Record<string, string>>({});

  const { data, isLoading } = useQuery({
    queryKey: ["transport", "attendance", date],
    queryFn: () => apiGet<any>(`/transport/attendance${qs({ date })}`),
  });

  const save = useMutation({
    mutationFn: () =>
      apiPost("/transport/attendance", {
        date,
        records: Object.entries(draft).map(([allocationId, status]) => ({
          allocationId,
          status,
        })),
      }),
    onSuccess: () => {
      push("Transport attendance saved");
      setDraft({});
      void queryClient.invalidateQueries({
        queryKey: ["transport", "attendance"],
      });
    },
    onError: (err) =>
      push(
        err instanceof RequestError ? err.message : "Could not save",
        "error",
      ),
  });

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 border-b border-line p-3">
        <Input
          type="date"
          value={date}
          onChange={(e) => setDate(e.target.value)}
          className="w-44"
        />
        <Button
          size="sm"
          className="ml-auto"
          loading={save.isPending}
          disabled={!Object.keys(draft).length}
          onClick={() => save.mutate()}
        >
          <CalendarCheck size={14} /> Save attendance
        </Button>
      </div>
      {isLoading ? (
        <LoadingSkeleton rows={5} />
      ) : !data?.records.length ? (
        <EmptyState title="No students on transport" illustration="students" />
      ) : (
        <ul className="divide-y divide-line/70">
          {data.records.map((r: any) => (
            <li
              key={r.allocationId}
              className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5"
            >
              <div>
                <p className="text-[13px] font-medium">
                  {r.student.firstName} {r.student.lastName}
                </p>
                <p className="text-2xs text-ink-muted">{r.route}</p>
              </div>
              <div className="flex items-center gap-2">
                {r.status && <StatusBadge status={r.status} />}
                <Select
                  className="w-36"
                  value={draft[r.allocationId] ?? r.status ?? ""}
                  onChange={(e) =>
                    setDraft((d) => ({
                      ...d,
                      [r.allocationId]: e.target.value,
                    }))
                  }
                >
                  <option value="">Not recorded</option>
                  <option value="BOARDED">Boarded</option>
                  <option value="DROPPED_OFF">Dropped off</option>
                  <option value="ABSENT">Absent</option>
                </Select>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- dialogs
function VehicleDialog({
  open,
  onClose,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  onDone: () => void;
}) {
  const [form, setForm] = useState({
    registration: "",
    make: "",
    model: "",
    capacity: "",
    year: "",
  });
  const [error, setError] = useState("");

  const save = useMutation({
    mutationFn: () =>
      apiPost("/transport/vehicles", {
        registration: form.registration.toUpperCase(),
        make: form.make || undefined,
        model: form.model || undefined,
        capacity: Number(form.capacity),
        year: form.year ? Number(form.year) : undefined,
      }),
    onSuccess: () => {
      onDone();
      onClose();
      setForm({
        registration: "",
        make: "",
        model: "",
        capacity: "",
        year: "",
      });
    },
    onError: (err) =>
      setError(err instanceof RequestError ? err.message : "Could not save"),
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Register vehicle"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            loading={save.isPending}
            onClick={() => {
              setError("");
              if (form.registration.length < 3)
                return setError("Enter the registration");
              if (!Number(form.capacity)) return setError("Enter the capacity");
              save.mutate();
            }}
          >
            Register
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Registration" required>
          <Input
            value={form.registration}
            onChange={(e) => setForm({ ...form, registration: e.target.value })}
            className="font-mono uppercase"
          />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Make">
            <Input
              value={form.make}
              onChange={(e) => setForm({ ...form, make: e.target.value })}
            />
          </Field>
          <Field label="Model">
            <Input
              value={form.model}
              onChange={(e) => setForm({ ...form, model: e.target.value })}
            />
          </Field>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Capacity" required>
            <Input
              type="number"
              min={1}
              value={form.capacity}
              onChange={(e) => setForm({ ...form, capacity: e.target.value })}
            />
          </Field>
          <Field label="Year">
            <Input
              type="number"
              value={form.year}
              onChange={(e) => setForm({ ...form, year: e.target.value })}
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

function DriverDialog({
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
    licenceNumber: "",
    licenceExpiry: "",
  });
  const [error, setError] = useState("");

  const save = useMutation({
    mutationFn: () =>
      apiPost("/transport/drivers", {
        name: form.name,
        phone: form.phone,
        licenceNumber: form.licenceNumber,
        licenceExpiry: form.licenceExpiry
          ? new Date(form.licenceExpiry).toISOString()
          : undefined,
      }),
    onSuccess: () => {
      onDone();
      onClose();
      setForm({ name: "", phone: "", licenceNumber: "", licenceExpiry: "" });
    },
    onError: (err) =>
      setError(err instanceof RequestError ? err.message : "Could not save"),
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Register driver"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            loading={save.isPending}
            onClick={() => {
              setError("");
              if (form.name.length < 2) return setError("Enter the name");
              if (form.phone.length < 6)
                return setError("Enter the phone number");
              if (form.licenceNumber.length < 3)
                return setError("Enter the licence number");
              save.mutate();
            }}
          >
            Register
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Full name" required>
          <Input
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
          />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Phone" required>
            <Input
              value={form.phone}
              onChange={(e) => setForm({ ...form, phone: e.target.value })}
            />
          </Field>
          <Field label="Licence number" required>
            <Input
              value={form.licenceNumber}
              onChange={(e) =>
                setForm({ ...form, licenceNumber: e.target.value })
              }
            />
          </Field>
        </div>
        <Field label="Licence expiry">
          <Input
            type="date"
            value={form.licenceExpiry}
            onChange={(e) =>
              setForm({ ...form, licenceExpiry: e.target.value })
            }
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

function RouteDialog({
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
    vehicleId: "",
    driverId: "",
    feeAmount: "",
    stops: "",
  });
  const [error, setError] = useState("");

  const { data: vehicles } = useQuery({
    queryKey: ["transport", "vehicles"],
    queryFn: () => apiGet<any[]>("/transport/vehicles"),
    enabled: open,
  });
  const { data: drivers } = useQuery({
    queryKey: ["transport", "drivers"],
    queryFn: () => apiGet<any[]>("/transport/drivers"),
    enabled: open,
  });

  const save = useMutation({
    mutationFn: () =>
      apiPost("/transport/routes", {
        name: form.name,
        vehicleId: form.vehicleId || undefined,
        driverId: form.driverId || undefined,
        feeAmount: Number(form.feeAmount) || 0,
        stops: form.stops
          .split("\n")
          .map((s) => s.trim())
          .filter(Boolean)
          .map((name, i) => ({ name, sequence: i + 1 })),
      }),
    onSuccess: () => {
      onDone();
      onClose();
      setForm({
        name: "",
        vehicleId: "",
        driverId: "",
        feeAmount: "",
        stops: "",
      });
    },
    onError: (err) =>
      setError(err instanceof RequestError ? err.message : "Could not save"),
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="New transport route"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            loading={save.isPending}
            onClick={() => {
              setError("");
              if (form.name.length < 2) return setError("Enter the route name");
              save.mutate();
            }}
          >
            Create route
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Route name" required>
          <Input
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
          />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Vehicle">
            <Select
              value={form.vehicleId}
              onChange={(e) => setForm({ ...form, vehicleId: e.target.value })}
            >
              <option value="">Unassigned</option>
              {vehicles?.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.registration} ({v.capacity} seats)
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Driver">
            <Select
              value={form.driverId}
              onChange={(e) => setForm({ ...form, driverId: e.target.value })}
            >
              <option value="">Unassigned</option>
              {drivers?.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <Field label="Termly fee (KES)">
          <Input
            type="number"
            min={0}
            value={form.feeAmount}
            onChange={(e) => setForm({ ...form, feeAmount: e.target.value })}
          />
        </Field>
        <Field label="Stops" hint="One per line, in order.">
          <textarea
            className="field-input min-h-[100px]"
            value={form.stops}
            onChange={(e) => setForm({ ...form, stops: e.target.value })}
            placeholder={"Kasarani\nRoysambu\nSchool"}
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

function AllocationDialog({
  open,
  onClose,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  onDone: () => void;
}) {
  const [studentId, setStudentId] = useState("");
  const [routeId, setRouteId] = useState("");
  const [billFee, setBillFee] = useState(true);
  const [error, setError] = useState("");

  const { data: students } = useQuery({
    queryKey: ["students", "picker"],
    queryFn: () => apiList<any>(`/students${qs({ pageSize: 200 })}`),
    enabled: open,
  });
  const { data: routes } = useQuery({
    queryKey: ["transport", "routes"],
    queryFn: () => apiGet<any[]>("/transport/routes"),
    enabled: open,
  });

  const save = useMutation({
    mutationFn: () =>
      apiPost("/transport/allocations", { studentId, routeId, billFee }),
    onSuccess: () => {
      onDone();
      onClose();
      setStudentId("");
      setRouteId("");
    },
    onError: (err) =>
      setError(
        err instanceof RequestError ? err.message : "Could not allocate",
      ),
  });

  const route = routes?.find((r) => r.id === routeId);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Allocate a student to transport"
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
              if (!routeId) return setError("Select a route");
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
          label="Route"
          required
          hint={route ? `${route.seatsFree} seat(s) free` : undefined}
        >
          <Select value={routeId} onChange={(e) => setRouteId(e.target.value)}>
            <option value="">Select…</option>
            {routes?.map((r) => (
              <option key={r.id} value={r.id} disabled={r.seatsFree <= 0}>
                {r.name} {r.seatsFree <= 0 ? "(full)" : ""}
              </option>
            ))}
          </Select>
        </Field>
        <label className="flex items-center gap-2 text-[13px]">
          <input
            type="checkbox"
            checked={billFee}
            onChange={(e) => setBillFee(e.target.checked)}
            className="h-4 w-4 rounded border-line"
          />
          Raise an invoice for the transport fee
          {route ? ` (${formatCurrency(route.feeAmount)})` : ""}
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
