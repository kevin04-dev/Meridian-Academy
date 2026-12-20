import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CheckCircle2,
  Clock,
  Download,
  Loader2,
  Receipt,
  Smartphone,
  Wallet,
  XCircle,
} from "lucide-react";
import {
  apiGet,
  apiPost,
  downloadFile,
  RequestError,
} from "../../services/api";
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
  StatusBadge,
  useToast,
} from "../../components/ui";
import { formatCurrency, formatDate, formatDateTime } from "../../lib/utils";
import { useParent, type ParentChild } from "../../context/ParentContext";

// ---------------------------------------------------------------- statement page
export default function ParentFees() {
  const { selectedChild, children, selectChild } = useParent();
  const childId = selectedChild?.id;

  const { data, isLoading, refetch } = useQuery({
    queryKey: ["parent", "fees", childId],
    queryFn: () => apiGet<any>(`/parent/children/${childId}/fees`),
    enabled: !!childId,
  });

  const [payOpen, setPayOpen] = useState(false);

  if (!selectedChild) {
    return (
      <Card>
        <EmptyState title="No child selected" illustration="students" />
      </Card>
    );
  }

  return (
    <div>
      <PageHeader
        breadcrumb="Parent portal"
        title="Fees & payments"
        description="Balances, invoices and receipts for your child."
        actions={
          <Button icon={<Wallet size={15} />} onClick={() => setPayOpen(true)}>
            Pay with M-Pesa
          </Button>
        }
      />

      {children.length > 1 && (
        <div className="mb-4 flex flex-wrap gap-2">
          {children.map((c) => (
            <button
              key={c.id}
              onClick={() => selectChild(c.id)}
              className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
                c.id === childId
                  ? "border-brand bg-brand-soft text-brand"
                  : "border-line bg-surface text-ink-muted hover:border-brand/40"
              }`}
            >
              {c.firstName} {c.lastName}
            </button>
          ))}
        </div>
      )}

      {isLoading ? (
        <Card>
          <LoadingSkeleton rows={5} />
        </Card>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            <Tile
              label="Total billed"
              value={formatCurrency(data?.account?.totalBilled ?? 0)}
            />
            <Tile
              label="Total paid"
              value={formatCurrency(data?.account?.totalPaid ?? 0)}
              tone="success"
            />
            <Tile
              label="Outstanding"
              value={formatCurrency(data?.account?.balance ?? 0)}
              tone={(data?.account?.balance ?? 0) > 0 ? "danger" : "success"}
            />
          </div>

          <Card className="mt-4">
            <CardHeader
              title="Invoices"
              description="Termly bills issued to this student"
            />
            {!data?.invoices?.length ? (
              <EmptyState
                title="No invoices"
                message="Invoices appear here once the school bills fees."
                illustration="data"
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Invoice</th>
                      <th>Description</th>
                      <th>Due</th>
                      <th className="text-right">Amount</th>
                      <th className="text-right">Paid</th>
                      <th className="text-right">Balance</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.invoices.map((i: any) => (
                      <tr key={i.id}>
                        <td className="font-mono text-2xs">
                          {i.invoiceNumber}
                        </td>
                        <td>{i.description ?? "Fees"}</td>
                        <td className="text-xs">{formatDate(i.dueDate)}</td>
                        <td className="text-right">
                          {formatCurrency(i.amount)}
                        </td>
                        <td className="text-right text-success">
                          {formatCurrency(i.amountPaid)}
                        </td>
                        <td className="text-right font-semibold">
                          {formatCurrency(i.balance)}
                        </td>
                        <td>
                          <StatusBadge status={i.status} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          <Card className="mt-4">
            <CardHeader
              title="Payment history"
              description="Confirmed payments and receipts"
            />
            {!data?.payments?.length ? (
              <EmptyState title="No payments yet" illustration="data" />
            ) : (
              <div className="overflow-x-auto">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Reference</th>
                      <th>Method</th>
                      <th className="text-right">Amount</th>
                      <th>Status</th>
                      <th>Receipt</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.payments.map((p: any) => (
                      <tr key={p.id}>
                        <td className="text-xs">{formatDate(p.paidAt)}</td>
                        <td className="font-mono text-2xs">{p.reference}</td>
                        <td>
                          <Badge tone="neutral">
                            {p.method.replace("_", " ")}
                          </Badge>
                        </td>
                        <td className="text-right font-semibold">
                          {formatCurrency(p.amount)}
                        </td>
                        <td>
                          <StatusBadge status={p.status} />
                        </td>
                        <td>
                          {p.status === "CONFIRMED" ? (
                            <Button
                              size="sm"
                              variant="ghost"
                              icon={<Download size={13} />}
                              onClick={() =>
                                void downloadFile(
                                  `/parent/children/${childId}/receipts/${p.id}`,
                                  `receipt-${p.receipt?.receiptNumber ?? p.reference}.pdf`,
                                )
                              }
                            >
                              {p.receipt?.receiptNumber ?? "Download"}
                            </Button>
                          ) : (
                            "—"
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </>
      )}

      <PayFeesDialog
        open={payOpen}
        onClose={() => setPayOpen(false)}
        child={selectedChild}
        balance={data?.account?.balance ?? 0}
        onPaid={() => void refetch()}
      />
    </div>
  );
}

function Tile({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone?: "success" | "danger";
}) {
  const color =
    tone === "success"
      ? "text-success"
      : tone === "danger"
        ? "text-danger"
        : "text-ink";
  return (
    <div className="card p-4">
      <p className="text-2xs font-semibold uppercase tracking-wide text-ink-faint">
        {label}
      </p>
      <p className={`mt-1 text-xl font-bold ${color}`}>{value}</p>
    </div>
  );
}

// ---------------------------------------------------------------- M-Pesa dialog
type Phase = "form" | "pending" | "success" | "failed";

export function PayFeesDialog({
  open,
  onClose,
  child,
  balance,
  onPaid,
}: {
  open: boolean;
  onClose: () => void;
  child: ParentChild;
  balance: number;
  onPaid: () => void;
}) {
  const { push } = useToast();
  const queryClient = useQueryClient();
  const [amount, setAmount] = useState("");
  const [phone, setPhone] = useState("");
  const [phase, setPhase] = useState<Phase>("form");
  const [message, setMessage] = useState("");
  const [txnId, setTxnId] = useState<string | null>(null);

  const { data: config } = useQuery({
    queryKey: ["mpesa", "config"],
    queryFn: () => apiGet<any>("/mpesa/config"),
    enabled: open,
  });

  useEffect(() => {
    if (open) {
      setPhase("form");
      setMessage("");
      setTxnId(null);
      setAmount(balance > 0 ? String(Math.round(balance)) : "");
    }
  }, [open, balance]);

  // Poll the transaction while the parent approves the prompt on their phone.
  const { data: txn } = useQuery({
    queryKey: ["mpesa", "txn", txnId],
    queryFn: () => apiGet<any>(`/mpesa/transactions/${txnId}`),
    enabled: !!txnId && phase === "pending",
    refetchInterval: (query) => {
      const status = (query.state.data as any)?.status;
      return status === "PENDING" || status === "INITIATED" ? 3000 : false;
    },
  });

  useEffect(() => {
    if (!txn) return;
    if (txn.status === "SUCCESS") {
      setPhase("success");
      setMessage(
        `Payment received. Receipt ${txn.mpesaReceiptNumber ?? txn.payment?.reference ?? ""}.`,
      );
      push("Payment received");
      onPaid();
      void queryClient.invalidateQueries({ queryKey: ["parent", "fees"] });
      void queryClient.invalidateQueries({ queryKey: ["parent", "overview"] });
    } else if (["FAILED", "CANCELLED", "TIMEOUT"].includes(txn.status)) {
      setPhase("failed");
      setMessage(
        txn.failureReason ?? txn.resultDesc ?? "The payment was not completed.",
      );
    }
  }, [txn, onPaid, push, queryClient]);

  const initiate = useMutation({
    mutationFn: () =>
      apiPost<any>("/mpesa/stkpush", {
        studentId: child.id,
        amount: Number(amount),
        phoneNumber: phone,
      }),
    onSuccess: (data) => {
      setTxnId(data.id);
      setPhase("pending");
      setMessage(
        data.customerMessage ?? "Check your phone and enter your M-Pesa PIN.",
      );
    },
    onError: (err) => {
      setPhase("failed");
      setMessage(
        err instanceof RequestError
          ? err.message
          : "Could not start the payment",
      );
    },
  });

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const value = Number(amount);
    if (!value || value <= 0) {
      setMessage("Enter an amount greater than zero");
      return;
    }
    if (config && (value < config.minAmount || value > config.maxAmount)) {
      setMessage(
        `Amount must be between ${config.minAmount} and ${config.maxAmount}`,
      );
      return;
    }
    setMessage("");
    initiate.mutate();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Pay school fees with M-Pesa"
      description={`${child.firstName} ${child.lastName} · ${child.admissionNumber}`}
      size="sm"
    >
      {!config?.enabled ? (
        <div className="rounded-lg border border-warning/30 bg-warning/5 p-3 text-xs text-ink-muted">
          <p className="font-semibold text-[#9A6B0F]">
            M-Pesa is not available
          </p>
          <p className="mt-1">
            {config?.configured
              ? "The school has not enabled M-Pesa payments yet. Please pay at the school office."
              : "The school has not finished configuring M-Pesa. Please pay at the school office."}
          </p>
        </div>
      ) : phase === "success" ? (
        <div className="py-4 text-center">
          <div className="mx-auto mb-3 grid h-12 w-12 place-items-center rounded-full bg-success/10 text-success">
            <CheckCircle2 size={24} />
          </div>
          <p className="text-sm font-semibold">Payment successful</p>
          <p className="mt-1 text-xs text-ink-muted">{message}</p>
          <Button className="mt-4 w-full" onClick={onClose}>
            Done
          </Button>
        </div>
      ) : phase === "pending" ? (
        <div className="py-4 text-center">
          <div className="mx-auto mb-3 grid h-12 w-12 place-items-center rounded-full bg-brand-soft text-brand">
            <Loader2 size={22} className="animate-spin" />
          </div>
          <p className="text-sm font-semibold">Waiting for confirmation</p>
          <p className="mt-1 text-xs text-ink-muted">{message}</p>
          <p className="mt-3 inline-flex items-center gap-1.5 text-2xs text-ink-faint">
            <Clock size={12} /> This page updates automatically
          </p>
        </div>
      ) : phase === "failed" ? (
        <div className="py-4 text-center">
          <div className="mx-auto mb-3 grid h-12 w-12 place-items-center rounded-full bg-danger/10 text-danger">
            <XCircle size={24} />
          </div>
          <p className="text-sm font-semibold">Payment not completed</p>
          <p className="mt-1 text-xs text-ink-muted">{message}</p>
          <Button
            className="mt-4 w-full"
            variant="secondary"
            onClick={() => setPhase("form")}
          >
            Try again
          </Button>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          <div className="rounded-lg bg-canvas/70 p-3 text-xs">
            <div className="flex justify-between">
              <span className="text-ink-muted">Outstanding balance</span>
              <span className="font-semibold">{formatCurrency(balance)}</span>
            </div>
          </div>

          <Field
            label="Amount (KES)"
            required
            hint="Partial payments are accepted."
          >
            <Input
              type="number"
              min={1}
              step="1"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="e.g. 5000"
            />
          </Field>

          <Field
            label="M-Pesa phone number"
            required
            hint="The number that will receive the payment prompt."
          >
            <div className="relative">
              <Smartphone
                size={15}
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-faint"
              />
              <Input
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="0712 345 678"
                className="pl-9"
                inputMode="tel"
              />
            </div>
          </Field>

          {message && (
            <p className="rounded-lg bg-danger/5 px-3 py-2 text-xs text-danger">
              {message}
            </p>
          )}

          <Button type="submit" loading={initiate.isPending} className="w-full">
            <Receipt size={15} /> Send payment request
          </Button>
          <p className="text-2xs leading-relaxed text-ink-faint">
            You will receive an M-Pesa prompt on your phone. Enter your PIN to
            complete the payment. Your receipt appears here immediately after
            confirmation.
          </p>
        </form>
      )}
    </Modal>
  );
}

// ---------------------------------------------------------------- receipt view
export function ParentReceipt({
  studentId,
  paymentId,
  onClose,
}: {
  studentId: string;
  paymentId: string | null;
  onClose: () => void;
}) {
  const { data, isLoading } = useQuery({
    queryKey: ["parent", "receipt", studentId, paymentId],
    queryFn: () =>
      apiGet<any>(`/parent/children/${studentId}/receipts/${paymentId}`),
    enabled: !!paymentId,
  });

  return (
    <Modal
      open={!!paymentId}
      onClose={onClose}
      title="Payment receipt"
      size="md"
    >
      {isLoading || !data ? (
        <LoadingSkeleton rows={5} />
      ) : (
        <div className="space-y-3 text-[13px]">
          <div className="text-center">
            <p className="font-display text-base font-bold text-brand">
              {data.school?.schoolName ?? "Meridian Academy"}
            </p>
            <p className="text-2xs text-ink-muted">Official fee receipt</p>
          </div>
          <dl className="divide-y divide-line rounded-lg border border-line">
            <Row
              label="Receipt number"
              value={data.payment.receipt?.receiptNumber ?? "—"}
            />
            <Row
              label="Student"
              value={`${data.payment.student.firstName} ${data.payment.student.lastName}`}
            />
            <Row
              label="Admission number"
              value={data.payment.student.admissionNumber}
            />
            <Row
              label="Class"
              value={data.payment.student.class?.name ?? "—"}
            />
            <Row label="Amount" value={formatCurrency(data.payment.amount)} />
            <Row label="Method" value={data.payment.method.replace("_", " ")} />
            <Row label="Reference" value={data.payment.reference} />
            <Row label="Date" value={formatDateTime(data.payment.paidAt)} />
          </dl>
          <Button
            className="w-full"
            icon={<Download size={15} />}
            onClick={() =>
              void downloadFile(
                `/parent/children/${studentId}/receipts/${paymentId}`,
                `receipt-${data.payment.receipt?.receiptNumber ?? paymentId}.pdf`,
              )
            }
          >
            Download receipt
          </Button>
        </div>
      )}
    </Modal>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-3 px-3 py-2">
      <dt className="text-ink-muted">{label}</dt>
      <dd className="text-right font-medium">{value}</dd>
    </div>
  );
}
