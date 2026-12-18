import { useId } from "react";
import { Minus, TrendingDown, TrendingUp } from "lucide-react";
import { Area, ComposedChart, CartesianGrid, Line, Tooltip, XAxis, YAxis, type TooltipContentProps } from "recharts";
import { ChartContainer, chartAxisTick, chartGridProps } from "@/components/ui/chart";
import { analyticsDate, analyticsShortDate, periodChangeText, previousPeriodIsComplete, type AnalyticsReport, type PeriodChange } from "./analyticsComparison";

/** Compact "▲ 14% vs previous 30 days" line, or an honest "insufficient data" state. */
export function PeriodChangeLabel({ change, periodLabel, className = "" }: { change: PeriodChange; periodLabel: string; className?: string }) {
  if (change.kind === "change") {
    const Icon = change.direction === "up" ? TrendingUp : change.direction === "down" ? TrendingDown : Minus;
    const tone = change.direction === "up" ? "bg-success-soft text-success" : change.direction === "down" ? "bg-danger-soft text-danger" : "bg-muted text-secondary-foreground";
    return <span className={`inline-flex min-w-0 flex-wrap items-center gap-1.5 text-[13px] leading-5 text-muted-foreground ${className}`}>
      <span className={`inline-flex items-center gap-1 rounded-full px-1.5 py-px text-xs font-semibold tabular-nums ${tone}`}><Icon aria-hidden="true" size={12}/><span className="sr-only">{change.direction === "up" ? "Up" : change.direction === "down" ? "Down" : "No change"}</span>{change.percent}%</span>
      vs {periodLabel}
    </span>;
  }
  return <span className={`text-[13px] leading-5 text-muted-foreground ${className}`}>{periodChangeText(change, periodLabel)}</span>;
}

type ComparisonPoint = { date: string; endDate?: string; pageViews: number; previousDate?: string; previousViews?: number };

function ComparisonTooltip({ active, payload }: Partial<TooltipContentProps<number, string>>) {
  if (!active || !payload?.length) return null;
  const point = payload[0]!.payload as ComparisonPoint;
  const range = (start: string, end?: string) => end && end !== start ? `${analyticsDate(start)} – ${analyticsDate(end)}` : analyticsDate(start);
  return <div className="min-w-44 rounded-control bg-tooltip px-3 py-2 text-sm text-tooltip-foreground shadow-overlay">
    <p className="flex items-center gap-2"><span aria-hidden="true" className="size-2.5 rounded-[3px] bg-[var(--chart-1)]"/><span className="text-xs opacity-75">{range(point.date, point.endDate)}</span><strong className="ml-auto tabular-nums">{point.pageViews.toLocaleString()}</strong></p>
    {point.previousDate && <p className="mt-1 flex items-center gap-2"><span aria-hidden="true" className="size-2.5 rounded-[3px] bg-[var(--chart-3)]"/><span className="text-xs opacity-75">{analyticsDate(point.previousDate)}</span><strong className="ml-auto tabular-nums">{(point.previousViews ?? 0).toLocaleString()}</strong></p>}
  </div>;
}

/** True when the report has daily buckets and a fully recorded previous period to overlay. */
export function canCompareTraffic(report: AnalyticsReport) {
  return report.interval === "daily" && previousPeriodIsComplete(report.previousPeriod) && report.previousPeriod.traffic.length === report.traffic.length;
}

export function TrafficLegend({ compare, currentLabel, previousLabel }: { compare: boolean; currentLabel: string; previousLabel: string }) {
  return <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
    <span className="inline-flex items-center gap-1.5"><span aria-hidden="true" className="h-0.5 w-3.5 rounded-full bg-[var(--chart-1)]"/>{currentLabel}</span>
    {compare && <span className="inline-flex items-center gap-1.5"><span aria-hidden="true" className="h-0 w-3.5 border-t-2 border-dashed border-[var(--chart-3)]"/>{previousLabel}</span>}
  </div>;
}

/** Page views over the report's period, with the previous period's daily views as a dashed line when available. */
export function TrafficComparisonChart({ report, className = "h-[240px] sm:h-[280px]" }: { report: AnalyticsReport; className?: string }) {
  const gradientId = `traffic-compare-${useId().replace(/:/gu, "")}`;
  const compare = canCompareTraffic(report);
  const data: ComparisonPoint[] = report.traffic.map((bucket, index) => ({
    date: bucket.date, endDate: bucket.endDate, pageViews: bucket.pageViews,
    ...(compare ? { previousDate: report.previousPeriod!.traffic[index]!.date, previousViews: report.previousPeriod!.traffic[index]!.pageViews } : {}),
  }));
  const tickEvery = Math.max(1, Math.ceil(data.length / 7));
  return <ChartContainer ariaLabel={`Page views from ${analyticsDate(report.from)} to ${analyticsDate(report.to)}${compare ? `, compared with ${analyticsDate(report.previousPeriod!.from)} to ${analyticsDate(report.previousPeriod!.to)}` : ""}`} className={`px-2 pb-3 pt-4 sm:px-4 ${className}`}>
    <ComposedChart accessibilityLayer data={data} margin={{ left: 0, right: 8, top: 4 }}>
      <defs><linearGradient id={gradientId} x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor="var(--chart-1)" stopOpacity={0.22}/><stop offset="100%" stopColor="var(--chart-1)" stopOpacity={0}/></linearGradient></defs>
      <CartesianGrid {...chartGridProps}/>
      <XAxis axisLine={false} dataKey="date" tickLine={false} tickMargin={8} interval={tickEvery - 1} tick={chartAxisTick} tickFormatter={analyticsShortDate}/>
      <YAxis axisLine={false} tickLine={false} tick={chartAxisTick} width={40} domain={[0, "auto"]} allowDecimals={false}/>
      <Tooltip cursor={{ stroke: "var(--border)" }} content={<ComparisonTooltip/>}/>
      {compare && <Line dataKey="previousViews" name="Previous period" type="monotone" stroke="var(--chart-3)" strokeDasharray="4 4" strokeWidth={1.5} dot={false} activeDot={{ r: 3, fill: "var(--chart-3)", stroke: "var(--card)", strokeWidth: 2 }} isAnimationActive={false}/>}
      <Area dataKey="pageViews" name="Page views" type="monotone" baseValue={0} fill={`url(#${gradientId})`} stroke="var(--chart-1)" strokeWidth={2} activeDot={{ r: 4, fill: "var(--chart-1)", stroke: "var(--card)", strokeWidth: 2 }}/>
    </ComposedChart>
  </ChartContainer>;
}
