import { useQuery } from "@tanstack/react-query";
import { Trophy } from "lucide-react";
import { apiGet } from "../../services/api";
import { StatCard, StatGrid } from "../../components/data/StatCard";
import { ResourcePage } from "../shared/ResourcePage";
import {
  Badge,
  Card,
  CardHeader,
  EmptyState,
  LoadingSkeleton,
  PageHeader,
  StatusBadge,
} from "../../components/ui";
import { formatDate } from "../../lib/utils";
import type { SportsTeam } from "../../types";

export function Sports() {
  const { data: dashboard } = useQuery({
    queryKey: ["sports", "dashboard"],
    queryFn: () => apiGet<any>("/sports/dashboard"),
  });

  const { data: fixtures, isLoading } = useQuery({
    queryKey: ["sports", "fixtures"],
    queryFn: () => apiGet<any[]>("/sports/fixtures"),
  });

  return (
    <div>
      <PageHeader
        breadcrumb="Operations"
        title="Sports & extracurricular"
        description="Teams, fixtures, training and participation."
      />

      <StatGrid>
        <StatCard
          label="Active teams"
          value={dashboard?.teams ?? 0}
          icon={Trophy}
        />
        <StatCard
          label="Participants"
          value={dashboard?.participants ?? 0}
          icon={Trophy}
          tone="info"
        />
        <StatCard
          label="Upcoming fixtures"
          value={dashboard?.upcomingFixtures ?? 0}
          icon={Trophy}
          tone="gold"
        />
        <StatCard
          label="Outstanding equipment"
          value={dashboard?.outstandingEquipment ?? 0}
          icon={Trophy}
          tone="warning"
        />
      </StatGrid>

      <Card className="mt-4">
        <CardHeader
          title="Fixtures & results"
          description="Recent and upcoming matches"
        />
        {isLoading ? (
          <LoadingSkeleton rows={5} />
        ) : !fixtures?.length ? (
          <EmptyState
            title="No fixtures"
            message="Scheduled matches will appear here."
            illustration="events"
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Team</th>
                  <th>Opponent</th>
                  <th>Date</th>
                  <th>Score</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {fixtures.map((f) => (
                  <tr key={f.id}>
                    <td className="font-medium">{f.team.name}</td>
                    <td>{f.opponent}</td>
                    <td className="text-xs">{formatDate(f.scheduledAt)}</td>
                    <td>
                      {f.homeScore !== null
                        ? `${f.homeScore} – ${f.awayScore}`
                        : "—"}
                    </td>
                    <td>
                      <StatusBadge status={f.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

export function Teams() {
  return (
    <ResourcePage<SportsTeam>
      breadcrumb="Operations"
      title="Sports teams"
      description="Teams, coaches and registered participants."
      endpoint="/sports/teams"
      paginated={false}
      searchPlaceholder="Search teams…"
      rowKey={(t) => t.id}
      emptyTitle="No teams"
      columns={[
        {
          key: "name",
          header: "Team",
          render: (t) => (
            <span className="font-semibold text-ink">{t.name}</span>
          ),
        },
        {
          key: "sport",
          header: "Sport",
          render: (t) => <Badge tone="brand">{t.sport.name}</Badge>,
        },
        {
          key: "coach",
          header: "Coach",
          render: (t) =>
            t.coach?.name ?? <span className="text-ink-faint">Unassigned</span>,
        },
        {
          key: "members",
          header: "Members",
          render: (t) => <Badge tone="neutral">{t._count?.members ?? 0}</Badge>,
        },
        {
          key: "fixtures",
          header: "Fixtures",
          render: (t) => (
            <Badge tone="neutral">{t._count?.fixtures ?? 0}</Badge>
          ),
        },
        {
          key: "status",
          header: "Status",
          render: (t) => (
            <StatusBadge status={t.isActive ? "ACTIVE" : "INACTIVE"} />
          ),
        },
      ]}
    />
  );
}

export function Equipment() {
  return (
    <ResourcePage<any>
      breadcrumb="Operations"
      title="Sports equipment"
      description="Equipment inventory, allocations and returns."
      endpoint="/sports/equipment"
      paginated={false}
      searchPlaceholder="Search equipment…"
      rowKey={(e) => e.id}
      emptyTitle="No equipment"
      columns={[
        {
          key: "name",
          header: "Item",
          render: (e) => (
            <span className="font-semibold text-ink">{e.name}</span>
          ),
        },
        {
          key: "category",
          header: "Category",
          render: (e) => e.category ?? "—",
        },
        {
          key: "quantity",
          header: "Quantity",
          render: (e) => <Badge tone="neutral">{e.quantity}</Badge>,
        },
        {
          key: "condition",
          header: "Condition",
          render: (e) => e.condition ?? "—",
        },
        {
          key: "status",
          header: "Status",
          render: (e) => <StatusBadge status={e.status} />,
        },
      ]}
    />
  );
}
