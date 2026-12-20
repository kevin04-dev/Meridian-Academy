import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiGet } from "../../services/api";
import { ResourcePage } from "../shared/ResourcePage";
import { Badge, Modal, Select, StatusBadge } from "../../components/ui";
import { formatDate, titleCase } from "../../lib/utils";
import type { DisciplineCase } from "../../types";

export default function Discipline() {
  const [status, setStatus] = useState("");
  const [severity, setSeverity] = useState("");
  const [selected, setSelected] = useState<DisciplineCase | null>(null);

  return (
    <>
      <ResourcePage<DisciplineCase>
        breadcrumb="Operations"
        title="Discipline & welfare"
        description="Confidential student welfare and discipline records."
        endpoint="/discipline"
        searchPlaceholder="Search cases…"
        extraQuery={{
          status: status || undefined,
          severity: severity || undefined,
        }}
        filters={
          <>
            <Select
              value={status}
              onChange={(e) => setStatus(e.target.value)}
              className="w-full sm:w-40"
            >
              <option value="">All statuses</option>
              <option value="OPEN">Open</option>
              <option value="UNDER_REVIEW">Under review</option>
              <option value="AWAITING_ACTION">Awaiting action</option>
              <option value="RESOLVED">Resolved</option>
              <option value="CLOSED">Closed</option>
            </Select>
            <Select
              value={severity}
              onChange={(e) => setSeverity(e.target.value)}
              className="w-full sm:w-36"
            >
              <option value="">All severities</option>
              <option value="MINOR">Minor</option>
              <option value="MODERATE">Moderate</option>
              <option value="SERIOUS">Serious</option>
              <option value="CRITICAL">Critical</option>
            </Select>
          </>
        }
        rowKey={(c) => c.id}
        onRowClick={setSelected}
        emptyTitle="No discipline cases"
        emptyMessage="Recorded incidents will appear here."
        columns={[
          {
            key: "student",
            header: "Student",
            render: (c) => (
              <div>
                <p className="font-semibold text-ink">
                  {c.student.firstName} {c.student.lastName}
                </p>
                <p className="text-2xs text-ink-muted">
                  {c.student.admissionNumber} · {c.student.class?.name ?? "—"}
                </p>
              </div>
            ),
          },
          { key: "category", header: "Category", render: (c) => c.category },
          {
            key: "severity",
            header: "Severity",
            render: (c) => (
              <Badge
                tone={
                  c.severity === "CRITICAL" || c.severity === "SERIOUS"
                    ? "danger"
                    : c.severity === "MODERATE"
                      ? "warning"
                      : "neutral"
                }
              >
                {titleCase(c.severity)}
              </Badge>
            ),
          },
          {
            key: "status",
            header: "Status",
            render: (c) => <StatusBadge status={c.status} />,
          },
          {
            key: "occurredAt",
            header: "Date",
            render: (c) => (
              <span className="text-xs">{formatDate(c.occurredAt)}</span>
            ),
          },
          {
            key: "reportedBy",
            header: "Reported by",
            render: (c) => (
              <span className="text-xs text-ink-muted">
                {c.reportedBy?.name ?? "—"}
              </span>
            ),
          },
        ]}
      />

      <Modal
        open={!!selected}
        onClose={() => setSelected(null)}
        title={
          selected
            ? `${selected.student.firstName} ${selected.student.lastName}`
            : ""
        }
        description={
          selected
            ? `${selected.category} · ${formatDate(selected.occurredAt)}`
            : ""
        }
        size="md"
      >
        {selected && (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-1.5">
              <StatusBadge status={selected.status} />
              <Badge
                tone={selected.severity === "CRITICAL" ? "danger" : "warning"}
              >
                {titleCase(selected.severity)}
              </Badge>
            </div>
            <div>
              <p className="mb-1 text-2xs font-bold uppercase tracking-wide text-ink-faint">
                Description
              </p>
              <p className="text-[13px] leading-relaxed text-ink-muted">
                {selected.description}
              </p>
            </div>
            {selected.resolution && (
              <div>
                <p className="mb-1 text-2xs font-bold uppercase tracking-wide text-ink-faint">
                  Resolution
                </p>
                <p className="text-[13px] leading-relaxed text-ink-muted">
                  {selected.resolution}
                </p>
              </div>
            )}
            <div className="rounded-lg border border-gold/30 bg-gold-soft px-3 py-2 text-2xs text-gold-deep">
              This record is confidential and restricted to authorized staff.
            </div>
          </div>
        )}
      </Modal>
    </>
  );
}
