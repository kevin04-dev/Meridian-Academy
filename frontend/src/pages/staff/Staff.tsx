import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiGet } from "../../services/api";
import { ResourcePage } from "../shared/ResourcePage";
import { Badge, Select, StatusBadge } from "../../components/ui";
import { Avatar } from "../../components/ui/Avatar";
import type { Department, StaffMember } from "../../types";

export default function Staff() {
  const [isTeaching, setIsTeaching] = useState("");
  const [departmentId, setDepartmentId] = useState("");

  const { data: departments } = useQuery({
    queryKey: ["departments"],
    queryFn: () => apiGet<Department[]>("/departments"),
  });

  return (
    <ResourcePage<StaffMember>
      breadcrumb="School"
      title="Staff"
      description="Teaching and non-teaching employees, their departments and roles."
      endpoint="/staff"
      searchPlaceholder="Search name or staff number…"
      extraQuery={{
        isTeaching: isTeaching || undefined,
        departmentId: departmentId || undefined,
      }}
      filters={
        <>
          <Select
            value={isTeaching}
            onChange={(e) => setIsTeaching(e.target.value)}
            className="w-full sm:w-40"
          >
            <option value="">All staff</option>
            <option value="true">Teaching</option>
            <option value="false">Non-teaching</option>
          </Select>
          <Select
            value={departmentId}
            onChange={(e) => setDepartmentId(e.target.value)}
            className="w-full sm:w-44"
          >
            <option value="">All departments</option>
            {departments?.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </Select>
        </>
      }
      rowKey={(s) => s.id}
      emptyTitle="No staff found"
      columns={[
        {
          key: "name",
          header: "Staff member",
          render: (s) => (
            <div className="flex items-center gap-2.5">
              <Avatar name={`${s.firstName} ${s.lastName}`} size="sm" />
              <div className="min-w-0">
                <p className="truncate font-semibold text-ink">
                  {s.firstName} {s.lastName}
                </p>
                <p className="truncate text-2xs text-ink-muted">
                  {s.user.email}
                </p>
              </div>
            </div>
          ),
        },
        {
          key: "staffNumber",
          header: "Staff no.",
          render: (s) => (
            <span className="font-mono text-xs">{s.staffNumber}</span>
          ),
        },
        {
          key: "jobTitle",
          header: "Job title",
          render: (s) => s.jobTitle ?? "—",
        },
        {
          key: "departments",
          header: "Department",
          render: (s) =>
            s.departments.length ? (
              s.departments.map((d) => (
                <Badge
                  key={d.department.id}
                  tone={d.isHod ? "gold" : "neutral"}
                  className="mr-1"
                >
                  {d.department.name}
                  {d.isHod ? " · HOD" : ""}
                </Badge>
              ))
            ) : (
              <span className="text-ink-faint">—</span>
            ),
        },
        {
          key: "role",
          header: "Role",
          render: (s) => (
            <Badge tone="brand">{s.user.role.replace(/_/g, " ")}</Badge>
          ),
        },
        {
          key: "employmentStatus",
          header: "Status",
          render: (s) => <StatusBadge status={s.employmentStatus} />,
        },
      ]}
    />
  );
}

