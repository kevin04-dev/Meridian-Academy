import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BookUp, CheckCircle2, RotateCcw, Search } from "lucide-react";
import { apiGet, apiList, apiPost, qs, RequestError } from "../../services/api";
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
  SearchInput,
  Select,
  StatusBadge,
  Tabs,
  useToast,
} from "../../components/ui";
import { formatDate, formatNumber } from "../../lib/utils";
import type { LibraryBook, LibraryLoan, Student } from "../../types";

type Tab = "loans" | "requests" | "renewals";

export default function Circulation() {
  const [tab, setTab] = useState<Tab>("loans");
  const [issueOpen, setIssueOpen] = useState(false);

  return (
    <div>
      <PageHeader
        breadcrumb="Library"
        title="Circulation desk"
        description="Issue books, record returns, and manage borrowing requests."
        actions={
          <Button
            icon={<BookUp size={16} />}
            onClick={() => setIssueOpen(true)}
          >
            Issue a book
          </Button>
        }
      />

      <Card>
        <div className="px-3 pt-1">
          <Tabs
            tabs={[
              { value: "loans", label: "Active loans" },
              { value: "requests", label: "Borrow requests" },
              { value: "renewals", label: "Renewals" },
            ]}
            value={tab}
            onChange={setTab}
          />
        </div>
        {tab === "loans" && <LoansTab />}
        {tab === "requests" && <RequestsTab />}
        {tab === "renewals" && <RenewalsTab />}
      </Card>

      <IssueModal open={issueOpen} onClose={() => setIssueOpen(false)} />
    </div>
  );
}

function LoansTab() {
  const { push } = useToast();
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState("ON_LOAN");
  const [search, setSearch] = useState("");

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["library", "loans", page, status, search],
    queryFn: () =>
      apiList<LibraryLoan>(
        `/library/loans${qs({ page, pageSize: 20, status, search })}`,
      ),
  });

  const returnBook = useMutation({
    mutationFn: (id: string) =>
      apiPost<{ fineAmount: number }>(`/library/loans/${id}/return`, {
        condition: "GOOD",
      }),
    onSuccess: (res) => {
      push(
        res.fineAmount > 0
          ? `Book returned. Fine of ${res.fineAmount} recorded.`
          : "Book returned successfully",
      );
      void queryClient.invalidateQueries({ queryKey: ["library"] });
    },
    onError: (err) =>
      push(
        err instanceof RequestError
          ? err.message
          : "Could not record the return",
        "error",
      ),
  });

  const columns: Column<LibraryLoan>[] = [
    {
      key: "book",
      header: "Book",
      render: (l) => (
        <div>
          <p className="font-semibold text-ink">{l.book.title}</p>
          <p className="text-2xs text-ink-muted">Copy {l.copy.copyCode}</p>
        </div>
      ),
    },
    {
      key: "borrower",
      header: "Borrower",
      render: (l) =>
        l.borrower ? (
          <div>
            <p className="text-ink">
              {l.borrower.firstName} {l.borrower.lastName}
            </p>
            <p className="text-2xs text-ink-muted">
              {l.borrower.admissionNumber} · {l.borrower.class?.name ?? "—"}
            </p>
          </div>
        ) : (
          "—"
        ),
    },
    {
      key: "issuedAt",
      header: "Issued",
      render: (l) => <span className="text-xs">{formatDate(l.issuedAt)}</span>,
    },
    {
      key: "dueAt",
      header: "Due",
      render: (l) => {
        const overdue =
          new Date(l.dueAt) < new Date() && l.status !== "RETURNED";
        return (
          <span
            className={
              overdue ? "text-xs font-semibold text-danger" : "text-xs"
            }
          >
            {formatDate(l.dueAt)}
          </span>
        );
      },
    },
    {
      key: "status",
      header: "Status",
      render: (l) => <StatusBadge status={l.status} />,
    },
    {
      key: "actions",
      header: "",
      align: "right",
      render: (l) =>
        l.status !== "RETURNED" ? (
          <Button
            size="sm"
            variant="secondary"
            icon={<RotateCcw size={13} />}
            loading={returnBook.isPending}
            onClick={() => returnBook.mutate(l.id)}
          >
            Return
          </Button>
        ) : null,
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
          placeholder="Search book or borrower…"
          className="w-full sm:w-64"
        />
        <Select
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            setPage(1);
          }}
          className="w-full sm:w-40"
        >
          <option value="ON_LOAN">On loan</option>
          <option value="OVERDUE">Overdue</option>
          <option value="RETURNED">Returned</option>
          <option value="LOST">Lost</option>
        </Select>
      </div>
      <DataTable
        columns={columns}
        rows={data?.data ?? []}
        rowKey={(l) => l.id}
        loading={isLoading}
        error={error ? (error as Error).message : null}
        onRetry={() => void refetch()}
        emptyTitle="No loans found"
        emptyMessage="Issue a book to get started."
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

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["library", "requests", "PENDING"],
    queryFn: () => apiGet<any[]>("/library/requests?status=PENDING"),
  });

  const review = useMutation({
    mutationFn: ({
      id,
      decision,
    }: {
      id: string;
      decision: "APPROVED" | "REJECTED";
    }) => apiPost(`/library/requests/${id}/review`, { decision }),
    onSuccess: (_, v) => {
      push(`Request ${v.decision.toLowerCase()}`);
      void queryClient.invalidateQueries({ queryKey: ["library"] });
    },
    onError: (err) =>
      push(
        err instanceof RequestError
          ? err.message
          : "Could not review the request",
        "error",
      ),
  });

  const columns: Column<any>[] = [
    {
      key: "book",
      header: "Book",
      render: (r) => <span className="font-medium">{r.book.title}</span>,
    },
    {
      key: "student",
      header: "Student",
      render: (r) => (
        <div>
          <p>
            {r.student.firstName} {r.student.lastName}
          </p>
          <p className="text-2xs text-ink-muted">
            {r.student.admissionNumber} · {r.student.class?.name ?? "—"}
          </p>
        </div>
      ),
    },
    {
      key: "note",
      header: "Note",
      render: (r) => (
        <span className="text-xs text-ink-muted">{r.note ?? "—"}</span>
      ),
    },
    {
      key: "createdAt",
      header: "Requested",
      render: (r) => <span className="text-xs">{formatDate(r.createdAt)}</span>,
    },
    {
      key: "actions",
      header: "",
      align: "right",
      render: (r) => (
        <div className="flex justify-end gap-1.5">
          <Button
            size="sm"
            variant="secondary"
            onClick={() => review.mutate({ id: r.id, decision: "REJECTED" })}
          >
            Reject
          </Button>
          <Button
            size="sm"
            onClick={() => review.mutate({ id: r.id, decision: "APPROVED" })}
          >
            Approve
          </Button>
        </div>
      ),
    },
  ];

  return (
    <DataTable
      columns={columns}
      rows={data ?? []}
      rowKey={(r) => r.id}
      loading={isLoading}
      error={error ? (error as Error).message : null}
      onRetry={() => void refetch()}
      emptyTitle="No pending requests"
      emptyMessage="Student borrowing requests will appear here."
    />
  );
}

function RenewalsTab() {
  const { push } = useToast();
  const queryClient = useQueryClient();

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["library", "renewals"],
    queryFn: () =>
      apiList<LibraryLoan>("/library/loans?status=ON_LOAN&pageSize=50"),
  });

  const renew = useMutation({
    mutationFn: (id: string) => apiPost(`/library/loans/${id}/renew`),
    onSuccess: () => {
      push("Renewal request created");
      void queryClient.invalidateQueries({ queryKey: ["library"] });
    },
    onError: (err) =>
      push(
        err instanceof RequestError ? err.message : "Could not renew",
        "error",
      ),
  });

  const columns: Column<LibraryLoan>[] = [
    {
      key: "book",
      header: "Book",
      render: (l) => <span className="font-medium">{l.book.title}</span>,
    },
    {
      key: "borrower",
      header: "Borrower",
      render: (l) =>
        l.borrower ? `${l.borrower.firstName} ${l.borrower.lastName}` : "—",
    },
    {
      key: "dueAt",
      header: "Due",
      render: (l) => <span className="text-xs">{formatDate(l.dueAt)}</span>,
    },
    {
      key: "renewalsCount",
      header: "Renewals",
      render: (l) => <Badge tone="neutral">{l.renewalsCount}</Badge>,
    },
    {
      key: "actions",
      header: "",
      align: "right",
      render: (l) => (
        <Button
          size="sm"
          variant="secondary"
          onClick={() => renew.mutate(l.id)}
        >
          Renew
        </Button>
      ),
    },
  ];

  return (
    <DataTable
      columns={columns}
      rows={data?.data ?? []}
      rowKey={(l) => l.id}
      loading={isLoading}
      error={error ? (error as Error).message : null}
      onRetry={() => void refetch()}
      emptyTitle="No active loans"
      emptyMessage="Loans eligible for renewal will appear here."
    />
  );
}

function IssueModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { push } = useToast();
  const queryClient = useQueryClient();
  const [bookSearch, setBookSearch] = useState("");
  const [studentSearch, setStudentSearch] = useState("");
  const [bookId, setBookId] = useState("");
  const [studentId, setStudentId] = useState("");
  const [error, setError] = useState("");

  const { data: books } = useQuery({
    queryKey: ["library", "books", "issue", bookSearch],
    queryFn: () =>
      apiList<LibraryBook>(
        `/library/books${qs({ search: bookSearch, pageSize: 10 })}`,
      ),
    enabled: open,
  });

  const { data: students } = useQuery({
    queryKey: ["students", "issue", studentSearch],
    queryFn: () =>
      apiList<Student>(
        `/students${qs({ search: studentSearch, pageSize: 10 })}`,
      ),
    enabled: open,
  });

  const issue = useMutation({
    mutationFn: () => apiPost("/library/loans", { bookId, studentId }),
    onSuccess: () => {
      push("Book issued successfully");
      void queryClient.invalidateQueries({ queryKey: ["library"] });
      onClose();
      setBookId("");
      setStudentId("");
      setBookSearch("");
      setStudentSearch("");
    },
    onError: (err) =>
      setError(
        err instanceof RequestError ? err.message : "Could not issue the book",
      ),
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Issue a book"
      description="Select a title and a student. An available copy is assigned automatically."
      size="md"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            disabled={!bookId || !studentId}
            loading={issue.isPending}
            onClick={() => issue.mutate()}
          >
            Issue book
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Book" required>
          <div className="relative mb-1.5">
            <Search
              size={14}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-faint"
            />
            <Input
              value={bookSearch}
              onChange={(e) => setBookSearch(e.target.value)}
              placeholder="Search titles…"
              className="pl-9"
            />
          </div>
          <Select value={bookId} onChange={(e) => setBookId(e.target.value)}>
            <option value="">Select a title</option>
            {books?.data
              .filter((b) => b.availableCopies > 0)
              .map((b) => (
                <option key={b.id} value={b.id}>
                  {b.title} — {b.availableCopies} available
                </option>
              ))}
          </Select>
        </Field>

        <Field label="Student" required>
          <div className="relative mb-1.5">
            <Search
              size={14}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-faint"
            />
            <Input
              value={studentSearch}
              onChange={(e) => setStudentSearch(e.target.value)}
              placeholder="Search students…"
              className="pl-9"
            />
          </div>
          <Select
            value={studentId}
            onChange={(e) => setStudentId(e.target.value)}
          >
            <option value="">Select a student</option>
            {students?.data.map((s) => (
              <option key={s.id} value={s.id}>
                {s.firstName} {s.lastName} — {s.admissionNumber}
              </option>
            ))}
          </Select>
        </Field>

        {error && (
          <p className="rounded-lg border border-danger/20 bg-danger/5 px-3 py-2 text-xs font-medium text-danger">
            {error}
          </p>
        )}
      </div>
    </Modal>
  );
}
