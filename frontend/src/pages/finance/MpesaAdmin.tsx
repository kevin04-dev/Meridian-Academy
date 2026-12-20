import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  CheckCircle2,
  RefreshCw,
  Smartphone,
  Wallet,
} from "lucide-react";
import { apiGet, apiList, apiPost, qs, RequestError } from "../../services/api";
import { StatCard, StatGrid } from "../../components/data/StatCard";
import { DataTable, type Column } from "../../components/data/DataTable";
import {
  Badge,
  Button,
  Card,
  CardHeader,
  Field,
  Input,
  Modal,
  PageHeader,
  Pagination,
  Select,
  StatusBadge,
  useToast,
} from "../../components/ui";
import { formatCurrency, formatDateTime, titleCase } from "../../lib/utils";

/**
 * M-Pesa administration: configuration status, transaction history and
 * reconciliation. Credentials are never shown — only whether they are set.
 */
export default function MpesaAdmin() {
  const queryClient = useQueryClient();
  const { push } = useToast();
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState("");
  const [testOpen, setTestOpen] = useState(false);

  const { data: health } = useQuery({
    queryKey: ["mpesa", "health"],
    queryFn: () => apiGet<any>("/mpesa/health"),
  });

  const { data, isLoading, refetch } = useQuery({
    queryKey: ["mpesa", "transactions", page, status],
    queryFn: () =>
      apiList<any>(`/mpesa/transactions${qs({ page, pageSize: 20, status })}`),
  });

  const reconcile = useMutation({
    mutationFn: (id: string) =>
      apiPost<any>(`/mpesa/transactions/${id}/reconcile`),
    onSuccess: (r) => {
      push(
        r.status === "SUCCESS"
          ? "Payment confirmed and posted"
          : "Still pending at Safaricom",
      );
      void queryClient.invalidateQueries({
        queryKey: ["mpesa", "transactions"],
      });
    },
    onError: (err) =>
      push(
        err instanceof RequestError ? err.message : "Reconciliation failed",
        "error",
      ),
  });

  const columns: Column<any>[] = [
    {
      key: "createdAt",
      header: "Initiated",
      render: (t) => (
        <span className="text-xs">{formatDateTime(t.createdAt)}</span>
      ),
    },
    {
      key: "student",
      header: "Student",
      render: (t) =>
        t.student ? (
          <div>
            <p className="font-semibold">
              {t.student.firstName} {t.student.lastName}
            </p>
            <p className="text-2xs text-ink-muted">
              {t.student.admissionNumber}
            </p>
          </div>
        ) : (
          "—"
        ),
    },
    {
      key: "phoneNumber",
      header: "Phone",
      render: (t) => <span className="font-mono text-xs">{t.phoneNumber}</span>,
    },
    {
      key: "amount",
      header: "Amount",
      align: "right",
      render: (t) => (
        <span className="font-semibold">{formatCurrency(t.amount)}</span>
      ),
    },
    {
      key: "mpesaReceiptNumber",
      header: "M-Pesa receipt",
      render: (t) => (
        <span className="font-mono text-2xs">
          {t.mpesaReceiptNumber ?? "—"}
        </span>
      ),
    },
    {
      key: "status",
      header: "Status",
      render: (t) => <StatusBadge status={t.status} />,
    },
    {
      key: "actions",
      header: "",
      render: (t) =>
        ["PENDING", "INITIATED"].includes(t.status) ? (
          <Button
            size="sm"
            variant="secondary"
            icon={<RefreshCw size={13} />}
            loading={reconcile.isPending && reconcile.variables === t.id}
            onClick={() => reconcile.mutate(t.id)}
          >
            Reconcile
          </Button>
        ) : null,
    },
  ];

  return (
    <div>
      <PageHeader
        breadcrumb="Finance"
        title="M-Pesa payments"
        description="Safaricom Daraja STK Push transactions, callbacks and reconciliation."
        actions={
          <Button
            variant="secondary"
            icon={<Smartphone size={15} />}
            onClick={() => setTestOpen(true)}
            disabled={!health?.configured}
          >
            Test payment
          </Button>
        }
      />

      <StatGrid>
        <StatCard
          label="Integration"
          value={health?.configured ? "Configured" : "Not configured"}
          icon={health?.configured ? CheckCircle2 : AlertTriangle}
          tone={health?.configured ? "success" : "warning"}
          hint={health ? titleCase(health.environment) : ""}
        />
        <StatCard
          label="Callback URL"
          value={health?.callbackConfigured ? "Set" : "Default"}
          icon={Wallet}
          tone={health?.callbackConfigured ? "success" : "neutral"}
        />
        <StatCard
          label="Callback secret"
          value={health?.callbackSecretSet ? "Enabled" : "Not set"}
          icon={Wallet}
          tone={health?.callbackSecretSet ? "success" : "warning"}
        />
        <StatCard
          label="Transactions"
          value={data?.meta?.total ?? 0}
          icon={Smartphone}
          tone="brand"
        />
      </StatGrid>

      {!health?.configured && (
        <Card className="mt-4 border-warning/40 bg-warning/5">
          <div className="flex gap-3 p-4">
            <AlertTriangle
              size={18}
              className="mt-0.5 shrink-0 text-[#9A6B0F]"
            />
            <div className="text-xs leading-relaxed text-ink-muted">
              <p className="font-semibold text-[#9A6B0F]">
                M-Pesa is not configured
              </p>
              <p className="mt-1">
                Add the Daraja sandbox credentials to the backend environment:
                <code className="mx-1 rounded bg-surface px-1 py-0.5 font-mono text-2xs">
                  MPESA_CONSUMER_KEY
                </code>
                <code className="mx-1 rounded bg-surface px-1 py-0.5 font-mono text-2xs">
                  MPESA_CONSUMER_SECRET
                </code>
                <code className="mx-1 rounded bg-surface px-1 py-0.5 font-mono text-2xs">
                  MPESA_SHORTCODE
                </code>
                <code className="mx-1 rounded bg-surface px-1 py-0.5 font-mono text-2xs">
                  MPESA_PASSKEY
                </code>
                . Then enable M-Pesa in Settings.
              </p>
            </div>
          </div>
        </Card>
      )}

      <Card className="mt-4">
        <CardHeader
          title="Transactions"
          description="Every STK Push request and its outcome"
          action={
            <Select
              value={status}
              onChange={(e) => {
                setStatus(e.target.value);
                setPage(1);
              }}
              className="w-40"
            >
              <option value="">All statuses</option>
              {[
                "INITIATED",
                "PENDING",
                "SUCCESS",
                "FAILED",
                "CANCELLED",
                "TIMEOUT",
              ].map((s) => (
                <option key={s} value={s}>
                  {titleCase(s)}
                </option>
              ))}
            </Select>
          }
        />
        <DataTable
          columns={columns}
          rows={data?.data ?? []}
          rowKey={(t) => t.id}
          loading={isLoading}
          onRetry={() => void refetch()}
          emptyTitle="No M-Pesa transactions"
          emptyMessage="Payments initiated by parents appear here."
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

      <TestPaymentDialog
        open={testOpen}
        onClose={() => setTestOpen(false)}
        onDone={() =>
          void queryClient.invalidateQueries({
            queryKey: ["mpesa", "transactions"],
          })
        }
      />
    </div>
  );
}

function TestPaymentDialog({
  open,
  onClose,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  onDone: () => void;
}) {
  const { push } = useToast();
  const [studentId, setStudentId] = useState("");
  const [amount, setAmount] = useState("1");
  const [phone, setPhone] = useState("");
  const [error, setError] = useState("");

  const { data: students } = useQuery({
    queryKey: ["students", "picker"],
    queryFn: () => apiList<any>(`/students${qs({ pageSize: 200 })}`),
    enabled: open,
  });

  const send = useMutation({
    mutationFn: () =>
      apiPost<any>("/mpesa/stkpush", {
        studentId,
        amount: Number(amount),
        phoneNumber: phone,
      }),
    onSuccess: (r) => {
      push(r.customerMessage ?? "STK push sent");
      onDone();
      onClose();
    },
    onError: (err) =>
      setError(
        err instanceof RequestError
          ? err.message
          : "Could not send the request",
      ),
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Send a test STK push"
      description="Use the Safaricom sandbox test number 254708374149."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            loading={send.isPending}
            onClick={() => {
              setError("");
              if (!studentId) return setError("Select a student");
              if (!Number(amount)) return setError("Enter an amount");
              if (!phone) return setError("Enter a phone number");
              send.mutate();
            }}
          >
            Send request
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
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Amount (KES)" required>
            <Input
              type="number"
              min={1}
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </Field>
          <Field label="Phone number" required>
            <Input
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="254708374149"
            />
          </Field>
        </div>
        {error && (
          <p className="rounded-lg bg-danger/5 px-3 py-2 text-xs text-danger">
            {error}
          </p>
        )}
        <p className="text-2xs text-ink-muted">
          The callback must be reachable from the internet. For local testing,
          expose the API with a tunnel and set <code>MPESA_CALLBACK_URL</code>.
        </p>
      </div>
    </Modal>
  );
}
