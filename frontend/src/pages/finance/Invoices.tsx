import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, Plus, Receipt, XCircle } from "lucide-react";
import {
  apiGet,
  apiList,
  apiPost,
  downloadFile,
  qs,
  RequestError,
} from "../../services/api";
import { DataTable, type Column } from "../../components/data/DataTable";
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  Field,
  Input,
  Modal,
  PageHeader,
  Pagination,
  SearchInput,
  Select,
  StatusBadge,
  Textarea,
  useToast,
} from "../../components/ui";
import { formatCurrency, formatDate, titleCase } from "../../lib/utils";

// ---------------------------------------------------------------- invoices
export function Invoices() {
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [cancelId, setCancelId] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const queryClient = useQueryClient();
  const { push } = useToast();

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["invoices", page, search, status],
    queryFn: () =>
      apiList<any>(
        `/finance/invoices${qs({ page, pageSize: 20, search, status })}`,
      ),
  });

  const cancel = useMutation({
    mutationFn: () =>
      apiPost(`/finance/invoices/${cancelId}/cancel`, { reason }),
    onSuccess: () => {
      push("Invoice cancelled");
      setCancelId(null);
      setReason("");
      void queryClient.invalidateQueries({ queryKey: ["invoices"] });
    },
    onError: (err) =>
      push(
        err instanceof RequestError ? err.message : "Could not cancel",
        "error",
      ),
  });

  const columns: Column<any>[] = [
    {
      key: "invoiceNumber",
      header: "Invoice",
      render: (i) => (
        <span className="font-mono text-xs">{i.invoiceNumber}</span>
      ),
    },
    {
      key: "student",
      header: "Student",
      render: (i) => (
        <div>
          <p className="font-semibold">
            {i.student.firstName} {i.student.lastName}
          </p>
          <p className="text-2xs text-ink-muted">
            {i.student.admissionNumber} · {i.student.class?.name ?? "—"}
          </p>
        </div>
      ),
    },
    {
      key: "description",
      header: "Description",
      render: (i) => i.description ?? "Fees",
    },
    {
      key: "amount",
      header: "Amount",
      align: "right",
      render: (i) => formatCurrency(i.amount),
    },
    {
      key: "amountPaid",
      header: "Paid",
      align: "right",
      render: (i) => (
        <span className="text-success">{formatCurrency(i.amountPaid)}</span>
      ),
    },
    {
      key: "balance",
      header: "Balance",
      align: "right",
      render: (i) => (
        <span className="font-semibold">{formatCurrency(i.balance)}</span>
      ),
    },
    {
      key: "dueDate",
      header: "Due",
      render: (i) => <span className="text-xs">{formatDate(i.dueDate)}</span>,
    },
    {
      key: "status",
      header: "Status",
      render: (i) => <StatusBadge status={i.status} />,
    },
    {
      key: "actions",
      header: "",
      render: (i) =>
        ["ISSUED", "PARTIALLY_PAID"].includes(i.status) &&
        i.amountPaid === 0 ? (
          <Button
            size="sm"
            variant="ghost"
            icon={<XCircle size={13} />}
            onClick={(e) => {
              e.stopPropagation();
              setCancelId(i.id);
            }}
          >
            Cancel
          </Button>
        ) : null,
    },
  ];

  return (
    <div>
      <PageHeader
        breadcrumb="Finance"
        title="Fee invoices"
        description="Every bill issued to a student, with payment allocation."
        actions={
          <>
            <Button
              variant="secondary"
              icon={<Download size={15} />}
              onClick={() =>
                void downloadFile(
                  "/reports/invoices?format=csv",
                  "invoices.csv",
                )
              }
            >
              Export
            </Button>
            <Button
              icon={<Plus size={15} />}
              onClick={() => setCreateOpen(true)}
            >
              New invoice
            </Button>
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
            placeholder="Search invoice or student…"
            className="w-full sm:w-64"
          />
          <Select
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(1);
            }}
            className="w-full sm:w-44"
          >
            <option value="">All statuses</option>
            {[
              "ISSUED",
              "PARTIALLY_PAID",
              "PAID",
              "CANCELLED",
              "WRITTEN_OFF",
            ].map((s) => (
              <option key={s} value={s}>
                {titleCase(s)}
              </option>
            ))}
          </Select>
          {data?.meta?.totals && (
            <div className="ml-auto flex gap-4 text-2xs text-ink-muted">
              <span>
                Billed{" "}
                <strong className="text-ink">
                  {formatCurrency(data.meta.totals.billed)}
                </strong>
              </span>
              <span>
                Paid{" "}
                <strong className="text-success">
                  {formatCurrency(data.meta.totals.paid)}
                </strong>
              </span>
              <span>
                Outstanding{" "}
                <strong className="text-danger">
                  {formatCurrency(data.meta.totals.outstanding)}
                </strong>
              </span>
            </div>
          )}
        </div>
        <DataTable
          columns={columns}
          rows={data?.data ?? []}
          rowKey={(i) => i.id}
          loading={isLoading}
          error={error ? (error as Error).message : null}
          onRetry={() => void refetch()}
          emptyTitle="No invoices"
          emptyMessage="Bill a fee structure or create an invoice to get started."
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

      <CreateInvoiceDialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onDone={() => {
          push("Invoice issued");
          void queryClient.invalidateQueries({ queryKey: ["invoices"] });
        }}
      />

      <ConfirmDialog
        open={!!cancelId}
        onClose={() => setCancelId(null)}
        onConfirm={() => cancel.mutate()}
        loading={cancel.isPending}
        title="Cancel invoice"
        message="The invoice will be voided and the student's balance recalculated. This cannot be undone."
        confirmLabel="Cancel invoice"
      />
      {cancelId && (
        <div className="fixed inset-x-0 bottom-4 z-[70] mx-auto max-w-md px-4">
          <Textarea
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Reason for cancelling (required)"
            rows={2}
            className="bg-surface shadow-pop"
          />
        </div>
      )}
    </div>
  );
}

function CreateInvoiceDialog({
  open,
  onClose,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  onDone: () => void;
}) {
  const [studentId, setStudentId] = useState("");
  const [amount, setAmount] = useState("");
  const [description, setDescription] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [error, setError] = useState("");

  const { data: students } = useQuery({
    queryKey: ["students", "picker"],
    queryFn: () => apiList<any>(`/students${qs({ pageSize: 200 })}`),
    enabled: open,
  });

  const create = useMutation({
    mutationFn: () =>
      apiPost("/finance/invoices", {
        studentId,
        amount: Number(amount),
        description,
        dueDate: dueDate ? new Date(dueDate).toISOString() : undefined,
      }),
    onSuccess: () => {
      onDone();
      onClose();
      setStudentId("");
      setAmount("");
      setDescription("");
    },
    onError: (err) =>
      setError(
        err instanceof RequestError
          ? err.message
          : "Could not create the invoice",
      ),
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Issue an invoice"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            loading={create.isPending}
            onClick={() => {
              setError("");
              if (!studentId) return setError("Select a student");
              if (!Number(amount)) return setError("Enter an amount");
              if (description.trim().length < 3)
                return setError("Enter a description");
              create.mutate();
            }}
          >
            Issue invoice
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
            <option value="">Select a student…</option>
            {students?.data.map((s) => (
              <option key={s.id} value={s.id}>
                {s.firstName} {s.lastName} — {s.admissionNumber}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Amount (KES)" required>
          <Input
            type="number"
            min={1}
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
        </Field>
        <Field label="Description" required>
          <Input
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="e.g. Term 3 tuition"
          />
        </Field>
        <Field label="Due date">
          <Input
            type="date"
            value={dueDate}
            onChange={(e) => setDueDate(e.target.value)}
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

// ---------------------------------------------------------------- fee structures
export function FeeStructures() {
  const queryClient = useQueryClient();
  const { push } = useToast();
  const [createOpen, setCreateOpen] = useState(false);
  const [billId, setBillId] = useState<string | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ["fee-structures"],
    queryFn: () => apiGet<any[]>("/finance/fee-structures"),
  });

  const { data: years } = useQuery({
    queryKey: ["academic-years"],
    queryFn: () => apiGet<any[]>("/academic-years"),
  });

  const bill = useMutation({
    mutationFn: (id: string) =>
      apiPost<any>(`/finance/fee-structures/${id}/bill`, {}),
    onSuccess: (r) => {
      push(`${r.issued} invoice(s) issued, ${r.skipped} already billed`);
      setBillId(null);
      void queryClient.invalidateQueries({ queryKey: ["invoices"] });
    },
    onError: (err) =>
      push(
        err instanceof RequestError ? err.message : "Could not bill",
        "error",
      ),
  });

  return (
    <div>
      <PageHeader
        breadcrumb="Finance"
        title="Fee structures"
        description="Termly and class-based fee schedules. Billing is idempotent per student."
        actions={
          <Button icon={<Plus size={15} />} onClick={() => setCreateOpen(true)}>
            New structure
          </Button>
        }
      />

      <Card>
        <DataTable
          columns={[
            {
              key: "name",
              header: "Structure",
              render: (s) => (
                <div>
                  <p className="font-semibold">{s.name}</p>
                  <p className="text-2xs text-ink-muted">
                    {s.academicYear?.name} {s.term ? `· ${s.term.name}` : ""}
                  </p>
                </div>
              ),
            },
            {
              key: "amount",
              header: "Amount",
              align: "right",
              render: (s) => (
                <span className="font-semibold">
                  {formatCurrency(s.amount)}
                </span>
              ),
            },
            {
              key: "items",
              header: "Items",
              render: (s) => (
                <Badge tone="neutral">{s.items?.length ?? 0}</Badge>
              ),
            },
            {
              key: "billed",
              header: "Invoices",
              render: (s) => (
                <Badge tone="brand">{s._count?.invoices ?? 0}</Badge>
              ),
            },
            {
              key: "actions",
              header: "",
              render: (s) => (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => setBillId(s.id)}
                >
                  <Receipt size={13} /> Bill students
                </Button>
              ),
            },
          ]}
          rows={data ?? []}
          rowKey={(s) => s.id}
          loading={isLoading}
          emptyTitle="No fee structures"
          emptyMessage="Create a fee structure to bill students."
        />
      </Card>

      <CreateStructureDialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        years={years ?? []}
        onDone={() => {
          push("Fee structure created");
          void queryClient.invalidateQueries({ queryKey: ["fee-structures"] });
        }}
      />

      <ConfirmDialog
        open={!!billId}
        onClose={() => setBillId(null)}
        onConfirm={() => billId && bill.mutate(billId)}
        loading={bill.isPending}
        title="Bill this structure"
        message="An invoice will be issued to every active student in the matching class. Students already billed for this structure are skipped."
        confirmLabel="Bill students"
        tone="primary"
      />
    </div>
  );
}

function CreateStructureDialog({
  open,
  onClose,
  years,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  years: any[];
  onDone: () => void;
}) {
  const [name, setName] = useState("");
  const [academicYearId, setAcademicYearId] = useState("");
  const [termId, setTermId] = useState("");
  const [classId, setClassId] = useState("");
  const [amount, setAmount] = useState("");
  const [error, setError] = useState("");

  const { data: classes } = useQuery({
    queryKey: ["classes"],
    queryFn: () => apiGet<any[]>("/classes"),
    enabled: open,
  });

  const year = years.find((y) => y.id === academicYearId);

  const create = useMutation({
    mutationFn: () =>
      apiPost("/finance/fee-structures", {
        name,
        academicYearId,
        termId: termId || undefined,
        classId: classId || undefined,
        amount: Number(amount),
      }),
    onSuccess: () => {
      onDone();
      onClose();
    },
    onError: (err) =>
      setError(err instanceof RequestError ? err.message : "Could not create"),
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="New fee structure"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            loading={create.isPending}
            onClick={() => {
              setError("");
              if (name.trim().length < 3) return setError("Enter a name");
              if (!academicYearId) return setError("Select an academic year");
              if (!Number(amount)) return setError("Enter an amount");
              create.mutate();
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
            placeholder="e.g. Form 3 Term 3 Fees"
          />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Academic year" required>
            <Select
              value={academicYearId}
              onChange={(e) => {
                setAcademicYearId(e.target.value);
                setTermId("");
              }}
            >
              <option value="">Select…</option>
              {years.map((y) => (
                <option key={y.id} value={y.id}>
                  {y.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Term">
            <Select value={termId} onChange={(e) => setTermId(e.target.value)}>
              <option value="">Whole year</option>
              {year?.terms?.map((t: any) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Class" hint="Leave blank to apply to all classes.">
            <Select
              value={classId}
              onChange={(e) => setClassId(e.target.value)}
            >
              <option value="">All classes</option>
              {classes?.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Amount (KES)" required>
            <Input
              type="number"
              min={0}
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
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
