import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CheckCircle2,
  ClipboardList,
  PackageCheck,
  Plus,
  ShoppingCart,
  XCircle,
} from "lucide-react";
import { apiGet, apiList, apiPost, qs, RequestError } from "../../services/api";
import { StatCard, StatGrid } from "../../components/data/StatCard";
import { DataTable, type Column } from "../../components/data/DataTable";
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  Field,
  Input,
  LoadingSkeleton,
  Modal,
  PageHeader,
  Pagination,
  Select,
  StatusBadge,
  Tabs,
  Textarea,
  useToast,
} from "../../components/ui";
import { formatCurrency, formatDate, titleCase } from "../../lib/utils";

type Tab = "requests" | "orders";

export default function Procurement() {
  const [tab, setTab] = useState<Tab>("requests");
  const queryClient = useQueryClient();
  const { push } = useToast();
  const [requestOpen, setRequestOpen] = useState(false);
  const [receiveOrder, setReceiveOrder] = useState<any>(null);
  const [decision, setDecision] = useState<{
    id: string;
    type: "APPROVED" | "REJECTED";
  } | null>(null);
  const [reason, setReason] = useState("");

  const { data: summary } = useQuery({
    queryKey: ["procurement", "summary"],
    queryFn: () => apiGet<any>("/procurement/summary"),
  });

  const decide = useMutation({
    mutationFn: () =>
      apiPost(`/procurement/requests/${decision?.id}/decision`, {
        decision: decision?.type,
        reason: reason || undefined,
      }),
    onSuccess: () => {
      push(`Request ${decision?.type.toLowerCase()}`);
      setDecision(null);
      setReason("");
      void queryClient.invalidateQueries({ queryKey: ["procurement"] });
    },
    onError: (err) =>
      push(
        err instanceof RequestError ? err.message : "Could not update",
        "error",
      ),
  });

  return (
    <div>
      <PageHeader
        breadcrumb="Operations"
        title="Procurement"
        description="Requests, approvals, supplier quotations, purchase orders and goods received."
        actions={
          <Button
            icon={<Plus size={15} />}
            onClick={() => setRequestOpen(true)}
          >
            New request
          </Button>
        }
      />

      <StatGrid>
        <StatCard
          label="Awaiting approval"
          value={summary?.requestsPendingApproval ?? 0}
          icon={ClipboardList}
          tone={summary?.requestsPendingApproval ? "warning" : "success"}
        />
        <StatCard
          label="Approved requests"
          value={summary?.requestsApproved ?? 0}
          icon={CheckCircle2}
          tone="success"
        />
        <StatCard
          label="Open orders"
          value={summary?.openOrders ?? 0}
          icon={ShoppingCart}
          tone="brand"
        />
        <StatCard
          label="Committed value"
          value={formatCurrency(summary?.committedValue ?? 0)}
          icon={ShoppingCart}
          tone="gold"
          hint={`Spent ${formatCurrency(summary?.spentOnOrders ?? 0)}`}
        />
      </StatGrid>

      <Card className="mt-4">
        <div className="px-3 pt-1">
          <Tabs
            tabs={[
              { value: "requests", label: "Requests" },
              { value: "orders", label: "Purchase orders" },
            ]}
            value={tab}
            onChange={setTab}
          />
        </div>
        {tab === "requests" ? (
          <RequestsTab onDecide={(id, type) => setDecision({ id, type })} />
        ) : (
          <OrdersTab onReceive={setReceiveOrder} />
        )}
      </Card>

      <RequestDialog
        open={requestOpen}
        onClose={() => setRequestOpen(false)}
        onDone={() => {
          push("Purchase request submitted");
          void queryClient.invalidateQueries({ queryKey: ["procurement"] });
        }}
      />
      <ReceiveDialog
        order={receiveOrder}
        onClose={() => setReceiveOrder(null)}
        onDone={() => {
          push("Goods received — stock and expenditure updated");
          void queryClient.invalidateQueries({ queryKey: ["procurement"] });
          void queryClient.invalidateQueries({ queryKey: ["inventory"] });
          void queryClient.invalidateQueries({ queryKey: ["expenditure"] });
        }}
      />

      <ConfirmDialog
        open={!!decision}
        onClose={() => setDecision(null)}
        onConfirm={() => decide.mutate()}
        loading={decide.isPending}
        title={
          decision?.type === "APPROVED" ? "Approve request" : "Reject request"
        }
        message={
          decision?.type === "APPROVED"
            ? "The requester can now collect quotations and raise a purchase order."
            : "The request will be closed as rejected. Add a reason below."
        }
        confirmLabel={decision?.type === "APPROVED" ? "Approve" : "Reject"}
        tone={decision?.type === "APPROVED" ? "primary" : "danger"}
      />
      {decision && (
        <div className="fixed inset-x-0 bottom-4 z-[70] mx-auto max-w-md px-4">
          <Textarea
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Reason (optional)"
            rows={2}
            className="bg-surface shadow-pop"
          />
        </div>
      )}
    </div>
  );
}

function RequestsTab({
  onDecide,
}: {
  onDecide: (id: string, type: "APPROVED" | "REJECTED") => void;
}) {
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState("");

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["procurement", "requests", page, status],
    queryFn: () =>
      apiList<any>(
        `/procurement/requests${qs({ page, pageSize: 20, status })}`,
      ),
  });

  const columns: Column<any>[] = [
    {
      key: "reference",
      header: "Request",
      render: (r) => (
        <div>
          <p className="font-semibold">{r.title}</p>
          <p className="font-mono text-2xs text-ink-muted">{r.reference}</p>
        </div>
      ),
    },
    {
      key: "value",
      header: "Estimated",
      align: "right",
      render: (r) => (
        <span className="font-semibold">
          {formatCurrency(
            r.lines.reduce(
              (a: number, l: any) => a + l.estimatedUnitCost * l.quantity,
              0,
            ),
          )}
        </span>
      ),
    },
    {
      key: "priority",
      header: "Priority",
      render: (r) => <Badge tone="neutral">{titleCase(r.priority)}</Badge>,
    },
    {
      key: "requestedBy",
      header: "Requested by",
      render: (r) => (
        <span className="text-xs">{r.requestedBy?.name ?? "—"}</span>
      ),
    },
    {
      key: "createdAt",
      header: "Date",
      render: (r) => <span className="text-xs">{formatDate(r.createdAt)}</span>,
    },
    {
      key: "status",
      header: "Status",
      render: (r) => <StatusBadge status={r.status} />,
    },
    {
      key: "actions",
      header: "",
      render: (r) =>
        r.status === "SUBMITTED" ? (
          <div className="flex gap-1" onClick={(e) => e.stopPropagation()}>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => onDecide(r.id, "APPROVED")}
            >
              <CheckCircle2 size={13} /> Approve
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => onDecide(r.id, "REJECTED")}
            >
              <XCircle size={13} /> Reject
            </Button>
          </div>
        ) : null,
    },
  ];

  return (
    <>
      <div className="flex items-center gap-2 border-b border-line p-3">
        <Select
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            setPage(1);
          }}
          className="w-48"
        >
          <option value="">All statuses</option>
          {[
            "DRAFT",
            "SUBMITTED",
            "APPROVED",
            "REJECTED",
            "ORDERED",
            "RECEIVED",
            "CANCELLED",
          ].map((s) => (
            <option key={s} value={s}>
              {titleCase(s)}
            </option>
          ))}
        </Select>
      </div>
      <DataTable
        columns={columns}
        rows={data?.data ?? []}
        rowKey={(r) => r.id}
        loading={isLoading}
        error={error ? (error as Error).message : null}
        onRetry={() => void refetch()}
        emptyTitle="No purchase requests"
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

function OrdersTab({ onReceive }: { onReceive: (order: any) => void }) {
  const [page, setPage] = useState(1);
  const { data, isLoading } = useQuery({
    queryKey: ["procurement", "orders", page],
    queryFn: () =>
      apiList<any>(`/procurement/orders${qs({ page, pageSize: 20 })}`),
  });

  const columns: Column<any>[] = [
    {
      key: "orderNumber",
      header: "Order",
      render: (o) => (
        <div>
          <p className="font-mono font-semibold">{o.orderNumber}</p>
          <p className="text-2xs text-ink-muted">{o.request?.title ?? "—"}</p>
        </div>
      ),
    },
    { key: "supplier", header: "Supplier", render: (o) => o.supplier.name },
    {
      key: "totalAmount",
      header: "Value",
      align: "right",
      render: (o) => (
        <span className="font-semibold">{formatCurrency(o.totalAmount)}</span>
      ),
    },
    {
      key: "progress",
      header: "Received",
      render: (o) => {
        const ordered = o.lines.reduce(
          (a: number, l: any) => a + l.quantity,
          0,
        );
        const received = o.lines.reduce(
          (a: number, l: any) => a + l.receivedQuantity,
          0,
        );
        return (
          <span className="text-xs">
            {received}/{ordered}
          </span>
        );
      },
    },
    {
      key: "status",
      header: "Status",
      render: (o) => <StatusBadge status={o.status} />,
    },
    {
      key: "actions",
      header: "",
      render: (o) =>
        ["ISSUED", "PARTIALLY_RECEIVED"].includes(o.status) ? (
          <Button size="sm" variant="secondary" onClick={() => onReceive(o)}>
            <PackageCheck size={13} /> Receive
          </Button>
        ) : null,
    },
  ];

  return (
    <DataTable
      columns={columns}
      rows={data?.data ?? []}
      rowKey={(o) => o.id}
      loading={isLoading}
      emptyTitle="No purchase orders"
      emptyMessage="Award a quotation on an approved request to create an order."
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
  );
}

function RequestDialog({
  open,
  onClose,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  onDone: () => void;
}) {
  const [title, setTitle] = useState("");
  const [justification, setJustification] = useState("");
  const [priority, setPriority] = useState("NORMAL");
  const [lines, setLines] = useState([
    { itemId: "", description: "", quantity: "1", estimatedUnitCost: "" },
  ]);
  const [error, setError] = useState("");

  const { data: items } = useQuery({
    queryKey: ["inventory", "items", "picker"],
    queryFn: () => apiList<any>(`/inventory/items${qs({ pageSize: 200 })}`),
    enabled: open,
  });

  const total = lines.reduce(
    (a, l) =>
      a + (Number(l.quantity) || 0) * (Number(l.estimatedUnitCost) || 0),
    0,
  );

  const save = useMutation({
    mutationFn: () =>
      apiPost("/procurement/requests", {
        title,
        justification: justification || undefined,
        priority,
        lines: lines
          .filter((l) => l.description)
          .map((l) => ({
            itemId: l.itemId || undefined,
            description: l.description,
            quantity: Number(l.quantity),
            estimatedUnitCost: Number(l.estimatedUnitCost) || 0,
          })),
      }),
    onSuccess: () => {
      onDone();
      onClose();
      setTitle("");
      setLines([
        { itemId: "", description: "", quantity: "1", estimatedUnitCost: "" },
      ]);
    },
    onError: (err) =>
      setError(err instanceof RequestError ? err.message : "Could not submit"),
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="New purchase request"
      size="lg"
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
              if (!lines.some((l) => l.description))
                return setError("Add at least one line");
              save.mutate();
            }}
          >
            Submit request
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Title" required>
          <Input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. Laboratory reagents"
          />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Priority">
            <Select
              value={priority}
              onChange={(e) => setPriority(e.target.value)}
            >
              {["LOW", "NORMAL", "HIGH", "URGENT"].map((p) => (
                <option key={p} value={p}>
                  {titleCase(p)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Estimated total">
            <Input value={formatCurrency(total)} readOnly />
          </Field>
        </div>
        <Field label="Justification">
          <Textarea
            value={justification}
            onChange={(e) => setJustification(e.target.value)}
            rows={2}
          />
        </Field>

        <div>
          <p className="mb-2 text-2xs font-bold uppercase tracking-wide text-ink-faint">
            Lines
          </p>
          <div className="space-y-2">
            {lines.map((l, i) => (
              <div
                key={i}
                className="grid grid-cols-[1.2fr_1.6fr_0.6fr_0.8fr] gap-2"
              >
                <Select
                  value={l.itemId}
                  onChange={(e) => {
                    const next = [...lines];
                    const item = items?.data.find(
                      (x) => x.id === e.target.value,
                    );
                    next[i] = {
                      ...l,
                      itemId: e.target.value,
                      description: item ? item.name : l.description,
                      estimatedUnitCost: item
                        ? String(item.unitCost)
                        : l.estimatedUnitCost,
                    };
                    setLines(next);
                  }}
                >
                  <option value="">Free text</option>
                  {items?.data.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
                </Select>
                <Input
                  value={l.description}
                  placeholder="Description"
                  onChange={(e) => {
                    const next = [...lines];
                    next[i] = { ...l, description: e.target.value };
                    setLines(next);
                  }}
                />
                <Input
                  type="number"
                  min={1}
                  value={l.quantity}
                  placeholder="Qty"
                  onChange={(e) => {
                    const next = [...lines];
                    next[i] = { ...l, quantity: e.target.value };
                    setLines(next);
                  }}
                />
                <Input
                  type="number"
                  min={0}
                  value={l.estimatedUnitCost}
                  placeholder="Unit cost"
                  onChange={(e) => {
                    const next = [...lines];
                    next[i] = { ...l, estimatedUnitCost: e.target.value };
                    setLines(next);
                  }}
                />
              </div>
            ))}
          </div>
          <Button
            size="sm"
            variant="ghost"
            className="mt-2"
            onClick={() =>
              setLines([
                ...lines,
                {
                  itemId: "",
                  description: "",
                  quantity: "1",
                  estimatedUnitCost: "",
                },
              ])
            }
          >
            <Plus size={13} /> Add line
          </Button>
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

function ReceiveDialog({
  order,
  onClose,
  onDone,
}: {
  order: any;
  onClose: () => void;
  onDone: () => void;
}) {
  const { push } = useToast();
  const [quantities, setQuantities] = useState<Record<string, string>>({});
  const [notes, setNotes] = useState("");
  const [error, setError] = useState("");

  const { data } = useQuery({
    queryKey: ["procurement", "order", order?.id],
    queryFn: () => apiGet<any>(`/procurement/orders/${order.id}`),
    enabled: !!order?.id,
  });

  const save = useMutation({
    mutationFn: () =>
      apiPost<any>(`/procurement/orders/${order.id}/receive`, {
        notes: notes || undefined,
        lines: Object.entries(quantities)
          .filter(([, q]) => Number(q) > 0)
          .map(([orderLineId, q]) => ({ orderLineId, quantity: Number(q) })),
      }),
    onSuccess: (r) => {
      push(`Received — ${formatCurrency(r.value)} recorded as expenditure`);
      onDone();
      onClose();
    },
    onError: (err) =>
      setError(err instanceof RequestError ? err.message : "Could not receive"),
  });

  const lines = data?.lines ?? [];
  const receivesSomething = Object.values(quantities).some(
    (q) => Number(q) > 0,
  );

  return (
    <Modal
      open={!!order}
      onClose={onClose}
      title={order ? `Receive goods — ${order.orderNumber}` : ""}
      description="Receiving increases stock and records the expenditure."
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            loading={save.isPending}
            disabled={!receivesSomething}
            onClick={() => {
              setError("");
              if (!receivesSomething)
                return setError("Enter at least one quantity");
              save.mutate();
            }}
          >
            Confirm receipt
          </Button>
        </>
      }
    >
      {!data ? (
        <LoadingSkeleton rows={4} />
      ) : (
        <div className="space-y-3">
          <div className="overflow-hidden rounded-lg border border-line">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Item</th>
                  <th className="text-right">Ordered</th>
                  <th className="text-right">Already received</th>
                  <th className="text-right">Receiving now</th>
                </tr>
              </thead>
              <tbody>
                {lines.map((l: any) => {
                  const outstanding = l.quantity - l.receivedQuantity;
                  return (
                    <tr key={l.id}>
                      <td>{l.description}</td>
                      <td className="text-right">{l.quantity}</td>
                      <td className="text-right">{l.receivedQuantity}</td>
                      <td className="text-right">
                        <Input
                          type="number"
                          min={0}
                          max={outstanding}
                          value={quantities[l.id] ?? ""}
                          placeholder={String(outstanding)}
                          onChange={(e) =>
                            setQuantities((q) => ({
                              ...q,
                              [l.id]: e.target.value,
                            }))
                          }
                          className="w-24 text-right"
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <Field label="Delivery notes">
            <Textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={2}
            />
          </Field>
          {error && (
            <p className="rounded-lg bg-danger/5 px-3 py-2 text-xs text-danger">
              {error}
            </p>
          )}
        </div>
      )}
    </Modal>
  );
}
