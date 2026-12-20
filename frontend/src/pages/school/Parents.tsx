import { ResourcePage } from "../shared/ResourcePage";
import { Badge } from "../../components/ui";
import { Avatar } from "../../components/ui/Avatar";
import type { Parent } from "../../types";

export default function Parents() {
  return (
    <ResourcePage<Parent>
      breadcrumb="School"
      title="Parents"
      description="Guardian accounts, their contact details and the students linked to them."
      endpoint="/parents"
      searchPlaceholder="Search name, phone, email or admission no…"
      rowKey={(p) => p.id}
      emptyTitle="No parents found"
      emptyMessage="Parent accounts register through the parent portal."
      columns={[
        {
          key: "name",
          header: "Parent / guardian",
          render: (p) => (
            <div className="flex items-center gap-2.5">
              <Avatar name={`${p.firstName} ${p.lastName}`} size="sm" />
              <div className="min-w-0">
                <p className="truncate font-semibold text-ink">
                  {p.firstName} {p.lastName}
                </p>
                <p className="truncate text-2xs text-ink-muted">
                  {p.user?.email ?? p.occupation ?? "—"}
                </p>
              </div>
            </div>
          ),
        },
        {
          key: "phone",
          header: "Phone",
          render: (p) => (
            <div>
              <p className="font-mono text-xs">{p.phone}</p>
              {p.alternatePhone && (
                <p className="font-mono text-2xs text-ink-muted">
                  {p.alternatePhone}
                </p>
              )}
            </div>
          ),
        },
        {
          key: "children",
          header: "Children",
          render: (p) =>
            p.children.length ? (
              <div className="flex flex-wrap gap-1">
                {p.children.map((c) => (
                  <Badge
                    key={c.student.id}
                    tone={c.isPrimary ? "gold" : "neutral"}
                  >
                    {c.student.firstName} {c.student.lastName}
                    {c.student.class ? ` · ${c.student.class.name}` : ""}
                  </Badge>
                ))}
              </div>
            ) : (
              <span className="text-ink-faint">No children linked</span>
            ),
        },
        {
          key: "verified",
          header: "Verified",
          render: (p) => (
            <Badge tone={p.isVerified ? "success" : "warning"}>
              {p.isVerified ? "Verified" : "Pending"}
            </Badge>
          ),
        },
        {
          key: "account",
          header: "Account",
          render: (p) =>
            p.user ? (
              <Badge tone={p.user.isActive ? "neutral" : "danger"}>
                {p.user.isActive ? "Active" : "Disabled"}
              </Badge>
            ) : (
              <span className="text-ink-faint">—</span>
            ),
        },
      ]}
    />
  );
}
