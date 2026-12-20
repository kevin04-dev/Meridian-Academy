import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Card, CardHeader, EmptyState } from "../ui";
import { useTheme } from "../../context/ThemeContext";

/** Reads a CSS theme variable as an rgb() string so charts follow the theme. */
function themeColor(name: string, alpha = 1): string {
  const raw = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  if (!raw) return "#6B7785";
  const [r, g, b] = raw.split(/\s+/).map(Number);
  return alpha === 1 ? `rgb(${r}, ${g}, ${b})` : `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/**
 * Palette + axis/tooltip styling resolved from the active theme. Called inside
 * each chart component so a theme switch re-renders with the right colours.
 */
function useChartTheme() {
  const { resolved } = useTheme();

  // `resolved` is a dependency so this recomputes when the theme toggles.
  const palette = [
    themeColor("--brand"),
    themeColor("--brand-secondary"),
    themeColor("--gold"),
    themeColor("--info"),
    themeColor("--success"),
    themeColor("--warning"),
    themeColor("--ink-faint"),
    "#8B6BB1",
  ];

  return {
    palette,
    brand: palette[0],
    grid: themeColor("--line"),
    axis: { fill: themeColor("--ink-faint"), fontSize: 11 },
    tooltip: {
      background: themeColor("--surface"),
      border: `1px solid ${themeColor("--line")}`,
      borderRadius: 10,
      fontSize: 12,
      color: themeColor("--ink"),
      boxShadow: resolved === "dark" ? "0 8px 24px rgba(0,0,0,0.5)" : "0 4px 16px rgba(16,40,30,0.08)",
      padding: "8px 10px",
    },
    legend: { fontSize: 11, color: themeColor("--ink-muted") },
  };
}

export function ChartCard({
  title,
  description,
  action,
  children,
  height = 260,
  empty,
  autoHeight = false,
}: {
  title: string;
  description?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
  height?: number;
  empty?: boolean;
  /** Let the content decide its own height instead of filling a fixed box. */
  autoHeight?: boolean;
}) {
  return (
    <Card className="flex h-full flex-col">
      <CardHeader title={title} description={description} action={action} />
      <div
        className={
          autoHeight
            ? "flex flex-1 items-center justify-center p-4"
            : "min-h-0 flex-1 p-4"
        }
        style={autoHeight ? undefined : { height }}
      >
        {empty ? (
          <EmptyState
            title="No data yet"
            message="This chart will populate once records exist."
           illustration="data" />
        ) : autoHeight ? (
          // Fixed-size charts (donut) size themselves; a ResponsiveContainer
          // would collapse here because the parent has no height.
          children
        ) : (
          // The wrapper must be a definite, non-padded box: ResponsiveContainer
          // measures its parent, and padding here would make the SVG taller
          // than the area it is clipped to, pushing bars out of view.
          <div className="h-full w-full">
            <ResponsiveContainer width="100%" height="100%">
              {children as React.ReactElement}
            </ResponsiveContainer>
          </div>
        )}
      </div>
    </Card>
  );
}

export function AreaTrend({
  data,
  xKey,
  series,
}: {
  data: Record<string, unknown>[];
  xKey: string;
  series: { key: string; name: string; color?: string }[];
}) {
  const theme = useChartTheme();
  return (
    <AreaChart data={data} margin={{ top: 6, right: 8, left: -20, bottom: 0 }}>
      <defs>
        {series.map((s, i) => (
          <linearGradient
            key={s.key}
            id={`grad-${s.key}-${i}`}
            x1="0"
            y1="0"
            x2="0"
            y2="1"
          >
            <stop
              offset="0%"
              stopColor={s.color ?? theme.palette[i]}
              stopOpacity={0.18}
            />
            <stop
              offset="100%"
              stopColor={s.color ?? theme.palette[i]}
              stopOpacity={0}
            />
          </linearGradient>
        ))}
      </defs>
      <CartesianGrid strokeDasharray="3 5" vertical={false} stroke={theme.grid} />
      <XAxis
        dataKey={xKey}
        axisLine={false}
        tickLine={false}
        tick={theme.axis}
        dy={8}
      />
      <YAxis axisLine={false} tickLine={false} tick={theme.axis} />
      <Tooltip contentStyle={theme.tooltip} />
      {series.map((s, i) => (
        <Area
          key={s.key}
          type="monotone"
          dataKey={s.key}
          name={s.name}
          stroke={s.color ?? theme.palette[i]}
          strokeWidth={2}
          fill={`url(#grad-${s.key}-${i})`}
          activeDot={{ r: 4 }}
        />
      ))}
    </AreaChart>
  );
}

export function BarSeries({
  data,
  xKey,
  series,
  layout = "horizontal",
}: {
  data: Record<string, unknown>[];
  xKey: string;
  series: { key: string; name: string; color?: string }[];
  layout?: "horizontal" | "vertical";
}) {
  const theme = useChartTheme();
  return (
    <BarChart
      data={data}
      layout={layout}
      margin={{
        top: 6,
        right: 8,
        left: layout === "vertical" ? 10 : -20,
        bottom: 0,
      }}
    >
      <CartesianGrid
        strokeDasharray="3 5"
        vertical={layout === "vertical"}
        horizontal={layout === "horizontal"}
        stroke={theme.grid}
      />
      {layout === "horizontal" ? (
        <>
          <XAxis
            dataKey={xKey}
            axisLine={false}
            tickLine={false}
            tick={theme.axis}
            dy={8}
          />
          <YAxis axisLine={false} tickLine={false} tick={theme.axis} />
        </>
      ) : (
        <>
          <XAxis
            type="number"
            axisLine={false}
            tickLine={false}
            tick={theme.axis}
          />
          <YAxis
            type="category"
            dataKey={xKey}
            axisLine={false}
            tickLine={false}
            tick={theme.axis}
            width={90}
          />
        </>
      )}
      <Tooltip
        contentStyle={theme.tooltip}
        cursor={{ fill: "rgba(23,76,60,0.04)" }}
      />
      {series.map((s, i) => (
        <Bar
          key={s.key}
          dataKey={s.key}
          name={s.name}
          fill={s.color ?? theme.palette[i]}
          radius={[4, 4, 0, 0]}
          maxBarSize={38}
        />
      ))}
    </BarChart>
  );
}

export function LineSeries({
  data,
  xKey,
  series,
}: {
  data: Record<string, unknown>[];
  xKey: string;
  series: { key: string; name: string; color?: string }[];
}) {
  const theme = useChartTheme();
  return (
    <LineChart data={data} margin={{ top: 6, right: 8, left: -20, bottom: 0 }}>
      <CartesianGrid strokeDasharray="3 5" vertical={false} stroke={theme.grid} />
      <XAxis
        dataKey={xKey}
        axisLine={false}
        tickLine={false}
        tick={theme.axis}
        dy={8}
      />
      <YAxis axisLine={false} tickLine={false} tick={theme.axis} />
      <Tooltip contentStyle={theme.tooltip} />
      {series.map((s, i) => (
        <Line
          key={s.key}
          type="monotone"
          dataKey={s.key}
          name={s.name}
          stroke={s.color ?? theme.palette[i]}
          strokeWidth={2}
          dot={{ r: 2.5 }}
          activeDot={{ r: 4 }}
        />
      ))}
    </LineChart>
  );
}

export function DonutChart({
  data,
  nameKey = "name",
  valueKey = "value",
  size = 190,
}: {
  data: Record<string, unknown>[];
  nameKey?: string;
  valueKey?: string;
  /** Fixed diameter in pixels — percentage radii overflow tall cards. */
  size?: number;
}) {
  const theme = useChartTheme();
  const total = data.reduce((sum, d) => sum + Number(d[valueKey] ?? 0), 0);

  return (
    <div className="flex h-full flex-col items-center justify-center gap-4 sm:flex-row">
      {/* The overlay is positioned relative to this box only, so it centres on
          the ring rather than the whole row. */}
      <div className="relative shrink-0" style={{ width: size, height: size }}>
        <PieChart width={size} height={size}>
          <Pie
            data={data}
            dataKey={valueKey}
            nameKey={nameKey}
            cx="50%"
            cy="50%"
            innerRadius={size * 0.3}
            outerRadius={size * 0.46}
            paddingAngle={2}
            strokeWidth={0}
          >
            {data.map((_, i) => (
              <Cell key={i} fill={theme.palette[i % theme.palette.length]} />
            ))}
          </Pie>
          <Tooltip contentStyle={theme.tooltip} />
        </PieChart>

        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
          <span className="nums text-xl font-bold leading-none text-ink">{total}</span>
          <span className="mt-0.5 text-2xs uppercase tracking-wide text-ink-faint">total</span>
        </div>
      </div>

      <ul className="w-full min-w-0 space-y-2 sm:w-auto sm:min-w-[110px]">
        {data.map((d, i) => (
          <li key={String(d[nameKey])} className="flex items-center gap-2 text-xs text-ink-muted">
            <span
              className="h-2 w-2 shrink-0 rounded-full"
              style={{ background: theme.palette[i % theme.palette.length] }}
            />
            <span className="truncate">{String(d[nameKey])}</span>
            <span className="ml-auto nums font-semibold text-ink">{String(d[valueKey])}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}







