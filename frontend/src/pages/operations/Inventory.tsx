import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Boxes, Package, Plus, Warehouse } from "lucide-react";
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
import { formatCurrency, formatDateTime, titleCase } from "../../lib/utils";

type Tab = "items" | "assets" | "alerts" | "suppliers";

export default function Inventory() {
  const [tab, setTab] = useState<Tab>("items");
  const queryClient = useQueryClient();
  const { push } = useToast();
  const [itemOpen, setItemOpen] = useState(false);
  const [assetOpen, setAssetOpen] = useState(false);
  const [supplierOpen, setSupplierOpen] = useState(false);
  const [movementItem, setMovementItem] = useState<any>(null);

  const { data: summary } = useQuery({
    queryKey: ["inventory", "summary"],
    queryFn: () => apiGet<any>("/inventory/summary"),
  });

  return (
    <div>
      <PageHeader
        breadcrumb="Operations"
        title="Inventory & assets"
        description="Stock levels, issuance, reorder alerts and fixed asset tracking."
        actions={
          <Button icon={<Plus size={15} />} onClick={() => setItemOpen(true)}>
            New item
          </Button>
        }
      />

      <StatGrid>
        <StatCard
          label="Items tracked"
          value={summary?.itemCount ?? 0}
          icon={Boxes}
        />
        <StatCard
          label="Stock value"
          value={formatCurrency(summary?.inventoryValue ?? 0)}
          icon={Warehouse}
          tone="brand"
        />
        <StatCard
          label="Low stock"
          value={summary?.lowStockItems ?? 0}
          icon={AlertTriangle}
          tone={summary?.lowStockItems ? "danger" : "success"}
        />
        <StatCard
          label="Movements (30d)"
          value={summary?.movementsLast30Days ?? 0}
          icon={Package}
          tone="info"
        />
      </StatGrid>

      <Card className="mt-4">
        <div className="px-3 pt-1">
          <Tabs
            tabs={[
              { value: "items", label: "Stock items" },
              { value: "assets", label: "Assets" },
              { value: "alerts", label: "Reorder alerts" },
              { value: "suppliers", label: "Suppliers" },
            ]}
            value={tab}
            onChange={setTab}
          />
        </div>

        {tab === "items" && <ItemsTab onMove={setMovementItem} />}
        {tab === "assets" && <AssetsTab onCreate={() => setAssetOpen(true)} />}
        {tab === "alerts" && <AlertsTab />}
        {tab === "suppliers" && (
          <SuppliersTab onCreate={() => setSupplierOpen(true)} />
        )}
      </Card>

      <ItemDialog
        open={itemOpen}
        onClose={() => setItemOpen(false)}
        onDone={() => {
          push("Item added");
          void queryClient.invalidateQueries({ queryKey: ["inventory"] });
        }}
      />
      <AssetDialog
        open={assetOpen}
        onClose={() => setAssetOpen(false)}
        onDone={() => {
          push("Asset registered");
          void queryClient.invalidateQueries({ queryKey: ["inventory"] });
        }}
      />
      <SupplierDialog
        open={supplierOpen}
        onClose={() => setSupplierOpen(false)}
        onDone={() => {
          push("Supplier added");
          void queryClient.invalidateQueries({ queryKey: ["inventory"] });
        }}
      />
      <MovementDialog
        item={movementItem}
        onClose={() => setMovementItem(null)}
        onDone={() => {
          push("Stock updated");
          void queryClient.invalidateQueries({ queryKey: ["inventory"] });
        }}
      />
    </div>
  );
}

function ItemsTab({ onMove }: { onMove: (item: any) => void }) {
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["inventory", "items", page, search],
    queryFn: () =>
      apiList<any>(`/inventory/items${qs({ page, pageSize: 20, search })}`),
  });

  const columns: Column<any>[] = [
    {
      key: "name",
      header: "Item",
      render: (i) => (
        <div>
          <p className="font-semibold">{i.name}</p>
          <p className="font-mono text-2xs text-ink-muted">{i.code}</p>
        </div>
      ),
    },
    {
      key: "category",
      header: "Category",
      render: (i) => i.category?.name ?? "—",
    },
    {
      key: "quantity",
      header: "In stock",
      align: "right",
      render: (i) => (
        <span
          className={
            i.needsReorder ? "font-semibold text-danger" : "font-semibold"
          }
        >
          {i.quantity} {i.unit}
        </span>
      ),
    },
    {
      key: "reorderLevel",
      header: "Reorder at",
      align: "right",
      render: (i) => i.reorderLevel,
    },
    {
      key: "value",
      header: "Value",
      align: "right",
      render: (i) => formatCurrency(i.value),
    },
    {
      key: "actions",
      header: "",
      render: (i) => (
        <Button size="sm" variant="secondary" onClick={() => onMove(i)}>
          Movement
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
          placeholder="Search item or code…"
          className="w-full sm:w-64"
        />
      </div>
      <DataTable
        columns={columns}
        rows={data?.data ?? []}
        rowKey={(i) => i.id}
        loading={isLoading}
        error={error ? (error as Error).message : null}
        onRetry={() => void refetch()}
        emptyTitle="No items"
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

function AssetsTab({ onCreate }: { onCreate: () => void }) {
  const [page, setPage] = useState(1);
  const { data, isLoading } = useQuery({
    queryKey: ["inventory", "assets", page],
    queryFn: () =>
      apiList<any>(`/inventory/assets${qs({ page, pageSize: 20 })}`),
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
          Register asset
        </Button>
      </div>
      <DataTable
        columns={[
          {
            key: "assetTag",
            header: "Asset",
            render: (a) => (
              <div>
                <p className="font-semibold">{a.name}</p>
                <p className="font-mono text-2xs text-ink-muted">
                  {a.assetTag}
                </p>
              </div>
            ),
          },
          {
            key: "category",
            header: "Category",
            render: (a) => a.category ?? "—",
          },
          {
            key: "location",
            header: "Location",
            render: (a) => a.location ?? "—",
          },
          {
            key: "currentValue",
            header: "Value",
            align: "right",
            render: (a) => formatCurrency(a.currentValue),
          },
          {
            key: "condition",
            header: "Condition",
            render: (a) => <Badge tone="neutral">{a.condition}</Badge>,
          },
          {
            key: "status",
            header: "Status",
            render: (a) => <StatusBadge status={a.status} />,
          },
        ]}
        rows={data?.data ?? []}
        rowKey={(a) => a.id}
        loading={isLoading}
        emptyTitle="No assets registered"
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

function AlertsTab() {
  const { data, isLoading } = useQuery({
    queryKey: ["inventory", "alerts"],
    queryFn: () => apiGet<any[]>("/inventory/reorder-alerts"),
  });

  if (isLoading) return <LoadingSkeleton rows={4} />;
  if (!data?.length)
    return (
      <EmptyState
        title="Nothing to reorder"
        message="All items are above their reorder level."
        illustration="data"
      />
    );

  return (
    <ul className="divide-y divide-line/70">
      {data.map((i) => (
        <li
          key={i.id}
          className="flex flex-wrap items-center justify-between gap-2 px-4 py-3"
        >
          <div>
            <p className="text-[13px] font-semibold">{i.name}</p>
            <p className="text-2xs text-ink-muted">
              {i.code} · supplier {i.supplier?.name ?? "—"}{" "}
              {i.supplier?.phone ? `· ${i.supplier.phone}` : ""}
            </p>
          </div>
          <Badge tone="danger">
            {i.quantity} left (reorder at {i.reorderLevel})
          </Badge>
        </li>
      ))}
    </ul>
  );
}

function SuppliersTab({ onCreate }: { onCreate: () => void }) {
  const { data, isLoading } = useQuery({
    queryKey: ["inventory", "suppliers"],
    queryFn: () => apiGet<any[]>("/inventory/suppliers"),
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
          Add supplier
        </Button>
      </div>
      {isLoading ? (
        <LoadingSkeleton rows={3} />
      ) : !data?.length ? (
        <EmptyState title="No suppliers" illustration="students" />
      ) : (
        <ul className="divide-y divide-line/70">
          {data.map((s) => (
            <li
              key={s.id}
              className="flex flex-wrap items-center justify-between gap-2 px-4 py-3"
            >
              <div>
                <p className="text-[13px] font-semibold">{s.name}</p>
                <p className="text-2xs text-ink-muted">
                  {[s.contactName, s.phone, s.email]
                    .filter(Boolean)
                    .join(" · ") || "No contact details"}
                </p>
              </div>
              <div className="flex gap-2">
                <Badge tone="neutral">{s._count?.items ?? 0} items</Badge>
                <Badge tone="neutral">
                  {s._count?.purchaseOrders ?? 0} orders
                </Badge>
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

// ---------------------------------------------------------------- dialogs
function ItemDialog({
  open,
  onClose,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  onDone: () => void;
}) {
  const [form, setForm] = useState({
    code: "",
    name: "",
    categoryId: "",
    unit: "piece",
    quantity: "0",
    reorderLevel: "0",
    unitCost: "0",
    location: "",
    supplierId: "",
  });
  const [error, setError] = useState("");

  const { data: categories } = useQuery({
    queryKey: ["inventory", "categories"],
    queryFn: () => apiGet<any[]>("/inventory/categories"),
    enabled: open,
  });
  const { data: suppliers } = useQuery({
    queryKey: ["inventory", "suppliers"],
    queryFn: () => apiGet<any[]>("/inventory/suppliers"),
    enabled: open,
  });

  const save = useMutation({
    mutationFn: () =>
      apiPost("/inventory/items", {
        code: form.code,
        name: form.name,
        categoryId: form.categoryId || undefined,
        unit: form.unit,
        quantity: Number(form.quantity),
        reorderLevel: Number(form.reorderLevel),
        unitCost: Number(form.unitCost),
        location: form.location || undefined,
        supplierId: form.supplierId || undefined,
      }),
    onSuccess: () => {
      onDone();
      onClose();
      setForm({ ...form, code: "", name: "", quantity: "0" });
    },
    onError: (err) =>
      setError(err instanceof RequestError ? err.message : "Could not save"),
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="New inventory item"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            loading={save.isPending}
            onClick={() => {
              setError("");
              if (form.code.trim().length < 2)
                return setError("Enter an item code");
              if (form.name.trim().length < 2) return setError("Enter a name");
              save.mutate();
            }}
          >
            Add item
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Code" required>
            <Input
              value={form.code}
              onChange={(e) =>
                setForm({ ...form, code: e.target.value.toUpperCase() })
              }
              className="font-mono"
            />
          </Field>
          <Field label="Unit">
            <Input
              value={form.unit}
              onChange={(e) => setForm({ ...form, unit: e.target.value })}
            />
          </Field>
        </div>
        <Field label="Name" required>
          <Input
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
          />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Category">
            <Select
              value={form.categoryId}
              onChange={(e) => setForm({ ...form, categoryId: e.target.value })}
            >
              <option value="">Uncategorised</option>
              {categories?.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Supplier">
            <Select
              value={form.supplierId}
              onChange={(e) => setForm({ ...form, supplierId: e.target.value })}
            >
              <option value="">None</option>
              {suppliers?.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Opening stock">
            <Input
              type="number"
              min={0}
              value={form.quantity}
              onChange={(e) => setForm({ ...form, quantity: e.target.value })}
            />
          </Field>
          <Field label="Reorder level">
            <Input
              type="number"
              min={0}
              value={form.reorderLevel}
              onChange={(e) =>
                setForm({ ...form, reorderLevel: e.target.value })
              }
            />
          </Field>
          <Field label="Unit cost">
            <Input
              type="number"
              min={0}
              value={form.unitCost}
              onChange={(e) => setForm({ ...form, unitCost: e.target.value })}
            />
          </Field>
        </div>
        <Field label="Location">
          <Input
            value={form.location}
            onChange={(e) => setForm({ ...form, location: e.target.value })}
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

function AssetDialog({
  open,
  onClose,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  onDone: () => void;
}) {
  const [form, setForm] = useState({
    assetTag: "",
    name: "",
    category: "",
    serialNumber: "",
    purchaseCost: "",
    currentValue: "",
    location: "",
  });
  const [error, setError] = useState("");

  const save = useMutation({
    mutationFn: () =>
      apiPost("/inventory/assets", {
        assetTag: form.assetTag,
        name: form.name,
        category: form.category || undefined,
        serialNumber: form.serialNumber || undefined,
        purchaseCost: Number(form.purchaseCost) || 0,
        currentValue:
          Number(form.currentValue) || Number(form.purchaseCost) || 0,
        location: form.location || undefined,
      }),
    onSuccess: () => {
      onDone();
      onClose();
      setForm({ ...form, assetTag: "", name: "" });
    },
    onError: (err) =>
      setError(err instanceof RequestError ? err.message : "Could not save"),
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Register asset"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            loading={save.isPending}
            onClick={() => {
              setError("");
              if (form.assetTag.trim().length < 2)
                return setError("Enter an asset tag");
              if (form.name.trim().length < 2) return setError("Enter a name");
              save.mutate();
            }}
          >
            Register
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Asset tag" required>
            <Input
              value={form.assetTag}
              onChange={(e) =>
                setForm({ ...form, assetTag: e.target.value.toUpperCase() })
              }
              className="font-mono"
            />
          </Field>
          <Field label="Serial number">
            <Input
              value={form.serialNumber}
              onChange={(e) =>
                setForm({ ...form, serialNumber: e.target.value })
              }
            />
          </Field>
        </div>
        <Field label="Name" required>
          <Input
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
          />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Category">
            <Input
              value={form.category}
              onChange={(e) => setForm({ ...form, category: e.target.value })}
            />
          </Field>
          <Field label="Location">
            <Input
              value={form.location}
              onChange={(e) => setForm({ ...form, location: e.target.value })}
            />
          </Field>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Purchase cost">
            <Input
              type="number"
              min={0}
              value={form.purchaseCost}
              onChange={(e) =>
                setForm({ ...form, purchaseCost: e.target.value })
              }
            />
          </Field>
          <Field label="Current value">
            <Input
              type="number"
              min={0}
              value={form.currentValue}
              onChange={(e) =>
                setForm({ ...form, currentValue: e.target.value })
              }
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

function SupplierDialog({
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
    contactName: "",
    phone: "",
    email: "",
  });
  const [error, setError] = useState("");

  const save = useMutation({
    mutationFn: () =>
      apiPost("/inventory/suppliers", {
        name: form.name,
        contactName: form.contactName || undefined,
        phone: form.phone || undefined,
        email: form.email || undefined,
      }),
    onSuccess: () => {
      onDone();
      onClose();
      setForm({ name: "", contactName: "", phone: "", email: "" });
    },
    onError: (err) =>
      setError(err instanceof RequestError ? err.message : "Could not save"),
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Add supplier"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            loading={save.isPending}
            onClick={() => {
              setError("");
              if (form.name.trim().length < 2)
                return setError("Enter the supplier name");
              save.mutate();
            }}
          >
            Add supplier
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Supplier name" required>
          <Input
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
          />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Contact person">
            <Input
              value={form.contactName}
              onChange={(e) =>
                setForm({ ...form, contactName: e.target.value })
              }
            />
          </Field>
          <Field label="Phone">
            <Input
              value={form.phone}
              onChange={(e) => setForm({ ...form, phone: e.target.value })}
            />
          </Field>
        </div>
        <Field label="Email">
          <Input
            type="email"
            value={form.email}
            onChange={(e) => setForm({ ...form, email: e.target.value })}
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

function MovementDialog({
  item,
  onClose,
  onDone,
}: {
  item: any;
  onClose: () => void;
  onDone: () => void;
}) {
  const [type, setType] = useState("ISSUE");
  const [quantity, setQuantity] = useState("");
  const [issuedTo, setIssuedTo] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");

  const save = useMutation({
    mutationFn: () =>
      apiPost(`/inventory/items/${item.id}/movements`, {
        type,
        quantity: Number(quantity),
        issuedTo: issuedTo || undefined,
        reason: reason || undefined,
      }),
    onSuccess: () => {
      onDone();
      onClose();
      setQuantity("");
      setIssuedTo("");
      setReason("");
    },
    onError: (err) =>
      setError(err instanceof RequestError ? err.message : "Could not record"),
  });

  return (
    <Modal
      open={!!item}
      onClose={onClose}
      title={item ? `Stock movement — ${item.name}` : ""}
      description={
        item ? `Currently ${item.quantity} ${item.unit} in stock` : ""
      }
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            loading={save.isPending}
            onClick={() => {
              setError("");
              if (!Number(quantity) || Number(quantity) <= 0)
                return setError("Enter a quantity");
              save.mutate();
            }}
          >
            Record
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Movement type" required>
          <Select value={type} onChange={(e) => setType(e.target.value)}>
            <option value="RECEIPT">Receipt (stock in)</option>
            <option value="ISSUE">Issue (stock out)</option>
            <option value="RETURN">Return (stock in)</option>
            <option value="ADJUSTMENT">Adjustment</option>
            <option value="DAMAGE">Damaged write-off</option>
            <option value="DISPOSAL">Disposal</option>
          </Select>
        </Field>
        <Field label="Quantity" required>
          <Input
            type="number"
            min={1}
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
          />
        </Field>
        <Field label="Issued to">
          <Input
            value={issuedTo}
            onChange={(e) => setIssuedTo(e.target.value)}
            placeholder="e.g. Science department"
          />
        </Field>
        <Field label="Reason / reference">
          <Textarea
            value={reason}
            onChange={(e) => setReason(e.target.value)}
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
