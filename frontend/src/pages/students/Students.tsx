import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Download, GraduationCap, Plus, UserPlus } from "lucide-react";
import {
  apiGet,
  apiList,
  apiPost,
  downloadCsv,
  qs,
  RequestError,
} from "../../services/api";
import { useAuth } from "../../context/AuthContext";
import { DataTable, type Column } from "../../components/data/DataTable";
import { Avatar } from "../../components/ui/Avatar";
import {
  Badge,
  Button,
  Card,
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
import { formatDate, initials } from "../../lib/utils";
import type { ClassGroup, Paginated, Student } from "../../types";

const schema = z.object({
  firstName: z.string().min(1, "First name is required"),
  lastName: z.string().min(1, "Last name is required"),
  email: z.string().email("Enter a valid email address"),
  gender: z.string().optional(),
  dateOfBirth: z.string().optional(),
  classId: z.string().optional(),
  address: z.string().optional(),
  guardianName: z.string().optional(),
  guardianPhone: z.string().optional(),
});

type FormValues = z.infer<typeof schema>;

export default function Students() {
  const { isAdmin } = useAuth();
  const { push } = useToast();
  const queryClient = useQueryClient();

  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [classId, setClassId] = useState("");
  const [status, setStatus] = useState("");
  const [modalOpen, setModalOpen] = useState(false);
  const [selected, setSelected] = useState<Student | null>(null);
  const navigate = useNavigate();

  const { data: classes } = useQuery({
    queryKey: ["classes"],
    queryFn: () => apiGet<ClassGroup[]>("/classes"),
  });

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["students", page, search, classId, status],
    queryFn: () =>
      apiList<Student>(
        `/students${qs({ page, pageSize: 20, search, classId, status })}`,
      ),
  });

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({ resolver: zodResolver(schema) });

  const createStudent = useMutation({
    mutationFn: (values: FormValues) =>
      apiPost<Student>("/students", {
        firstName: values.firstName,
        lastName: values.lastName,
        email: values.email,
        gender: values.gender || undefined,
        dateOfBirth: values.dateOfBirth || undefined,
        classId: values.classId || undefined,
        address: values.address || undefined,
        guardians:
          values.guardianName && values.guardianPhone
            ? [
                {
                  name: values.guardianName,
                  relationship: "Parent",
                  phone: values.guardianPhone,
                  isPrimary: true,
                },
              ]
            : undefined,
      }),
    onSuccess: (student) => {
      push(
        `${student.firstName} ${student.lastName} enrolled as ${student.admissionNumber}`,
      );
      setModalOpen(false);
      reset();
      void queryClient.invalidateQueries({ queryKey: ["students"] });
      void queryClient.invalidateQueries({ queryKey: ["dashboard"] });
    },
    onError: (err) =>
      push(
        err instanceof RequestError
          ? err.message
          : "Could not enrol the student",
        "error",
      ),
  });

  const columns: Column<Student>[] = [
    {
      key: "name",
      header: "Student",
      sortValue: (s) => `${s.firstName} ${s.lastName}`,
      render: (s) => (
        <div className="flex items-center gap-2.5">
          <Avatar name={`${s.firstName} ${s.lastName}`} size="sm" />
          <div className="min-w-0">
            <p className="truncate font-semibold text-ink">
              {s.firstName} {s.lastName}
            </p>
            <p className="truncate text-2xs text-ink-muted">{s.user.email}</p>
          </div>
        </div>
      ),
    },
    {
      key: "admissionNumber",
      header: "Admission no.",
      sortValue: (s) => s.admissionNumber,
      render: (s) => (
        <span className="font-mono text-xs">{s.admissionNumber}</span>
      ),
    },
    {
      key: "class",
      header: "Class",
      sortValue: (s) => s.class?.name ?? "",
      render: (s) =>
        s.class?.name ?? <span className="text-ink-faint">Unassigned</span>,
    },
    {
      key: "gender",
      header: "Gender",
      sortValue: (s) => s.gender ?? "",
      render: (s) => s.gender ?? "—",
    },
    {
      key: "status",
      header: "Status",
      sortValue: (s) => s.status,
      render: (s) => <StatusBadge status={s.status} />,
    },
    {
      key: "admissionDate",
      header: "Admitted",
      sortValue: (s) => s.admissionDate,
      render: (s) => (
        <span className="text-xs text-ink-muted">
          {formatDate(s.admissionDate)}
        </span>
      ),
    },
  ];

  return (
    <div>
      <PageHeader
        breadcrumb="School"
        title="Students"
        description="Manage student records, enrolment and class placement."
        actions={
          <>
            <Button
              variant="secondary"
              icon={<Download size={15} />}
              onClick={() =>
                void downloadCsv(
                  "/reports/enrollment?format=csv",
                  "students.csv",
                )
              }
            >
              Export
            </Button>
            {isAdmin && (
              <Button
                icon={<Plus size={16} />}
                onClick={() => setModalOpen(true)}
              >
                Enrol student
              </Button>
            )}
          </>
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
            placeholder="Search name or admission no…"
            className="w-full sm:w-64"
          />
          <Select
            value={classId}
            onChange={(e) => {
              setClassId(e.target.value);
              setPage(1);
            }}
            className="w-full sm:w-40"
          >
            <option value="">All classes</option>
            {classes?.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
          <Select
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(1);
            }}
            className="w-full sm:w-40"
          >
            <option value="">All statuses</option>
            <option value="ACTIVE">Active</option>
            <option value="TRANSFERRED">Transferred</option>
            <option value="WITHDRAWN">Withdrawn</option>
            <option value="GRADUATED">Graduated</option>
            <option value="SUSPENDED">Suspended</option>
          </Select>
          <span className="ml-auto text-2xs text-ink-muted">
            {data
              ? `${data.meta.total} student${data.meta.total === 1 ? "" : "s"}`
              : ""}
          </span>
        </div>

        <DataTable
          columns={columns}
          rows={data?.data ?? []}
          rowKey={(s) => s.id}
          loading={isLoading}
          error={error ? (error as Error).message : null}
          onRetry={() => void refetch()}
          onRowClick={(s) => navigate(`/app/students/${s.id}`)}
          emptyTitle="No students found"
          emptyMessage={
            search || classId || status
              ? "Try adjusting your filters."
              : "Enrol your first student to get started."
          }
          emptyAction={
            isAdmin && !search ? (
              <Button
                size="sm"
                icon={<UserPlus size={14} />}
                onClick={() => setModalOpen(true)}
              >
                Enrol student
              </Button>
            ) : undefined
          }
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

      {/* Create modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Enrol a new student"
        description="An admission number and student account are created automatically."
        size="lg"
        footer={
          <>
            <Button variant="secondary" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button
              loading={isSubmitting || createStudent.isPending}
              onClick={handleSubmit((v) => createStudent.mutate(v))}
            >
              Enrol student
            </Button>
          </>
        }
      >
        <form
          className="grid gap-3.5 sm:grid-cols-2"
          onSubmit={handleSubmit((v) => createStudent.mutate(v))}
        >
          <Field label="First name" error={errors.firstName?.message} required>
            <Input {...register("firstName")} placeholder="Amina" />
          </Field>
          <Field label="Last name" error={errors.lastName?.message} required>
            <Input {...register("lastName")} placeholder="Njeri" />
          </Field>
          <Field
            label="Email address"
            error={errors.email?.message}
            required
            className="sm:col-span-2"
          >
            <Input
              type="email"
              {...register("email")}
              placeholder="student@student.meridian.academy"
            />
          </Field>
          <Field label="Gender">
            <Select {...register("gender")}>
              <option value="">Not specified</option>
              <option value="Female">Female</option>
              <option value="Male">Male</option>
            </Select>
          </Field>
          <Field label="Date of birth">
            <Input type="date" {...register("dateOfBirth")} />
          </Field>
          <Field label="Class">
            <Select {...register("classId")}>
              <option value="">Assign later</option>
              {classes?.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Address">
            <Input {...register("address")} placeholder="Nairobi" />
          </Field>
          <Field label="Guardian name" className="sm:col-span-1">
            <Input
              {...register("guardianName")}
              placeholder="Guardian full name"
            />
          </Field>
          <Field label="Guardian phone" className="sm:col-span-1">
            <Input
              {...register("guardianPhone")}
              placeholder="+254 700 000 000"
            />
          </Field>
        </form>
      </Modal>

      {/* Detail modal */}
      <Modal
        open={!!selected}
        onClose={() => setSelected(null)}
        title={selected ? `${selected.firstName} ${selected.lastName}` : ""}
        description={selected?.admissionNumber}
        size="md"
      >
        {selected && (
          <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-[13px]">
            <Detail
              label="Class"
              value={selected.class?.name ?? "Unassigned"}
            />
            <Detail
              label="Status"
              value={<StatusBadge status={selected.status} />}
            />
            <Detail label="Email" value={selected.user.email} />
            <Detail label="Gender" value={selected.gender ?? "—"} />
            <Detail
              label="Date of birth"
              value={formatDate(selected.dateOfBirth)}
            />
            <Detail
              label="Admitted"
              value={formatDate(selected.admissionDate)}
            />
            <Detail label="Address" value={selected.address ?? "—"} />
            <Detail
              label="Account"
              value={
                <Badge tone={selected.user.isActive ? "success" : "danger"}>
                  {selected.user.isActive ? "Active" : "Inactive"}
                </Badge>
              }
            />
          </dl>
        )}
      </Modal>
    </div>
  );
}

function Detail({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <dt className="text-2xs font-semibold uppercase tracking-wide text-ink-faint">
        {label}
      </dt>
      <dd className="mt-0.5 text-ink">{value}</dd>
    </div>
  );
}

