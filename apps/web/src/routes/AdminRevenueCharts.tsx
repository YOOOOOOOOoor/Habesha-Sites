import { Bar, BarChart, CartesianGrid, Cell, Tooltip, XAxis, YAxis } from "recharts";
import { ChartContainer, ChartTooltipContent, InteractiveDonutChart, chartAxisTick, chartGridProps, pieChartColor } from "@/components/ui/chart";
import { cardClassName } from "@/components/ui/card";
import { PanelHeader } from "@/components/ui/panel";
import type { AdminPlatformAnalytics } from "@/features/admin/adminApi";

type RevenueDatum = { key: string; name: string; currency: string; amount: number };
type RevenueTrend = AdminPlatformAnalytics["revenue"]["trend"];
type RevenueDateBucket = AdminPlatformAnalytics["websites"]["trend"][number];
const amountFormat = (value: number) => new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(value);
const moneyFormat = (amount: number, currency: string) => new Intl.NumberFormat(undefined, { style: "currency", currency, currencyDisplay: "code", maximumFractionDigits: 2 }).format(amount);
const bucketLabel = (date: string, bucket: "day" | "month") => new Intl.DateTimeFormat(undefined, { timeZone: "UTC", ...(bucket === "month" ? { month: "short", year: "numeric" } : { month: "short", day: "numeric" }) }).format(new Date(`${date}T00:00:00.000Z`));

const chartPlaceholderClassName = "flex items-center justify-center rounded-control bg-surface-secondary px-4 text-center text-sm text-muted-foreground";

/** Counts per date bucket as columns (prototype “column chart”); the latest bucket is drawn in the strong accent. */
export function CountTrendCard({ title, description, data, bucket, loading, error, empty, unit, headingLevel = 2 }: {
  title: string;
  description: string;
  data: { date: string; value: number }[];
  bucket: "day" | "month";
  loading: boolean;
  error: boolean;
  empty: string;
  unit?: string;
  headingLevel?: 2 | 3;
}) {
  const hasActivity = data.some((item) => item.value > 0);
  const chartData = data.map((item, index) => ({ ...item, tooltipDate: bucketLabel(item.date, bucket), latest: index === data.length - 1 }));
  return <section className={cardClassName({ padding: "none", className: "min-w-0 overflow-hidden" })}>
    <PanelHeader level={headingLevel} title={title} description={description}/>
    <div className="px-5 pb-5 pt-1 sm:px-6 sm:pb-6">
      {loading ? <div aria-label={"Loading " + title.toLowerCase()} className="h-52 animate-pulse rounded-control bg-muted motion-reduce:animate-none" role="status"/>
        : error ? <p className={chartPlaceholderClassName + " h-52"}>Trend data is unavailable.</p>
        : !data.length ? <p className={chartPlaceholderClassName + " h-52"}>No date buckets are available for this period.</p>
        : !hasActivity ? <p className={chartPlaceholderClassName + " h-52"}>{empty}</p>
        : <div className="h-52 min-w-0"><ChartContainer ariaLabel={`${title} per ${bucket}`} className="h-full">
          <BarChart data={chartData} margin={{ top: 8, right: 4, bottom: 0, left: 0 }}>
            <CartesianGrid {...chartGridProps}/>
            <XAxis axisLine={false} dataKey="date" minTickGap={16} tick={chartAxisTick} tickFormatter={(value: string) => bucketLabel(value, bucket)} tickLine={false}/>
            <YAxis allowDecimals={false} axisLine={false} domain={[0, "dataMax"]} tick={chartAxisTick} tickLine={false} width={32}/>
            <Tooltip content={<ChartTooltipContent valueSuffix={unit}/>} cursor={{ fill: "var(--muted)" }} wrapperStyle={{ zIndex: 50 }}/>
            <Bar dataKey="value" maxBarSize={54} name={title} radius={[14, 14, 5, 5]}>
              {chartData.map((item) => <Cell fill={item.latest ? "var(--chart-1)" : "var(--chart-2)"} key={item.date}/>)}
            </Bar>
          </BarChart>
        </ChartContainer></div>}
    </div>
  </section>;
}

/** Revenue split as horizontal bars per currency (prototype “Revenue by plan”). */
export function RevenueBarsCard({ title, description, rows, loading, error, footnote }: { title: string; description: string; rows: RevenueDatum[]; loading: boolean; error: boolean; footnote?: string }) {
  const grouped = new Map<string, RevenueDatum[]>();
  for (const row of rows) grouped.set(row.currency, [...(grouped.get(row.currency) ?? []), row]);
  const currencies = [...grouped.entries()];
  const headingId = `${title.toLowerCase().replaceAll(" ", "-")}-heading`;
  return <section aria-labelledby={headingId} className={cardClassName({ padding: "none", className: "min-w-0 overflow-hidden" })}>
    <PanelHeader id={headingId} level={3} title={title} description={description}/>
    <div className="px-5 pb-5 pt-1 sm:px-6 sm:pb-6">
      {loading ? <div aria-label={`Loading ${title.toLowerCase()}`} className="h-40 animate-pulse rounded-control bg-muted motion-reduce:animate-none" role="status"/>
        : error ? <p className={chartPlaceholderClassName + " h-40"}>Revenue data is unavailable.</p>
        : !currencies.length ? <p className={chartPlaceholderClassName + " h-40"}>No verified revenue in this period.</p>
        : <div className="grid gap-5">{currencies.map(([currency, currencyRows]) => {
          const total = currencyRows.reduce((sum, row) => sum + row.amount, 0);
          return <div className="grid gap-3" key={currency}>
            {currencies.length > 1 && <h4 className="text-xs font-semibold text-muted-foreground">{currency}</h4>}
            {currencyRows.map((row) => {
              const share = total > 0 ? Math.round((row.amount / total) * 100) : 0;
              return <div className="grid grid-cols-[minmax(6rem,8.5rem)_minmax(0,1fr)_auto] items-center gap-3 text-sm max-sm:grid-cols-[minmax(0,1fr)_auto]" key={row.key}>
                <span className="truncate font-semibold text-foreground">{row.name}</span>
                <span aria-hidden="true" className="h-2 overflow-hidden rounded-full bg-muted max-sm:order-last max-sm:col-span-2"><span className="block h-full rounded-full bg-[var(--chart-1)]" style={{ width: `${share}%` }}/></span>
                <span className="whitespace-nowrap text-right text-[13px] tabular-nums text-muted-foreground">{moneyFormat(row.amount, currency)} · {share}%</span>
              </div>;
            })}
          </div>;
        })}</div>}
      {footnote && <p className="mt-4 text-xs text-muted-foreground">{footnote}</p>}
    </div>
  </section>;
}

export function RevenueDonutCard({ title, rows, loading, error }: { title: string; rows: RevenueDatum[]; loading: boolean; error: boolean }) {
  const grouped = new Map<string, RevenueDatum[]>();
  for (const row of rows) grouped.set(row.currency, [...(grouped.get(row.currency) ?? []), row]);
  const currencies = [...grouped.entries()];

  return <section aria-labelledby={`${title.toLowerCase().replaceAll(" ", "-")}-heading`} className={cardClassName({ padding: "none", className: "min-w-0 overflow-hidden" })}>
    <PanelHeader id={`${title.toLowerCase().replaceAll(" ", "-")}-heading`} level={3} title={title} description="Verified revenue, grouped by currency"/>
    <div className="px-5 pb-4 sm:px-6 sm:pb-5">
    {loading ? <div aria-label={`Loading ${title.toLowerCase()}`} className="mt-4 h-64 animate-pulse rounded-control bg-muted motion-reduce:animate-none" role="status"/> : error ? <p className="mt-4 flex h-64 items-center justify-center rounded-control bg-surface-secondary px-4 text-center text-sm text-muted-foreground">Revenue data is unavailable.</p> : !currencies.length ? <p className="mt-4 flex h-64 items-center justify-center rounded-control bg-surface-secondary px-4 text-center text-sm text-muted-foreground">No verified revenue in this period.</p> : <div className="mt-2 grid min-w-0 gap-4">
      {currencies.map(([currency, currencyRows]) => {
        const total = currencyRows.reduce((sum, row) => sum + row.amount, 0);
        if (total <= 0) return <div className="flex min-h-64 items-center justify-center rounded-control bg-surface-secondary px-4 text-center text-sm text-muted-foreground" key={currency}>No verified revenue in {currency}.</div>;
        return <InteractiveDonutChart key={currency} ariaLabel={`${title}, ${currency}`} chartHeightClass="h-[250px]" chartMaxWidthClass="max-w-[320px]" items={currencyRows.map((row, index) => ({ key: row.key, name: row.name, value: row.amount, color: pieChartColor(index) }))} totalValue={moneyFormat(total, currency)} totalLabel="verified revenue" valueFormatter={(value) => moneyFormat(value, currency)}/>;
      })}
    </div>}
    </div>
  </section>;
}

export function RevenueTrendChart({ rows, dateBuckets, bucket, loading, error, title = "Revenue trend by currency", description = "Verified revenue by date, kept separate for each currency.", chartHeightClass = "h-64" }: { rows: RevenueTrend; dateBuckets: RevenueDateBucket[]; bucket: "day" | "month"; loading: boolean; error: boolean; title?: string; description?: string; chartHeightClass?: string }) {
  const currencies = [...new Set(rows.map((row) => row.currency))];
  const labelDate = (date: string) => new Intl.DateTimeFormat(undefined, { timeZone: "UTC", ...(bucket === "month" ? { month: "short", year: "numeric" } : { month: "short", day: "numeric" }) }).format(new Date(`${date}T00:00:00.000Z`));
  return <section aria-labelledby="admin-revenue-trend-heading" className={cardClassName({ padding: "none", className: "min-w-0 overflow-hidden" })}>
    <PanelHeader id="admin-revenue-trend-heading" title={title} description={description}/>
    <div className="px-5 pb-5 pt-1 sm:px-6 sm:pb-6">
    {loading ? <div aria-label="Loading revenue trend" className="h-72 animate-pulse rounded-control bg-muted motion-reduce:animate-none" role="status"/> : error ? <p className="flex h-72 items-center justify-center rounded-control bg-surface-secondary px-4 text-center text-sm text-muted-foreground">Revenue trend is unavailable.</p> : !currencies.length ? <p className="flex h-72 items-center justify-center rounded-control bg-surface-secondary px-4 text-center text-sm text-muted-foreground">No verified revenue in this period.</p> : <div className={`grid min-w-0 gap-6 ${currencies.length > 1 ? "xl:grid-cols-2" : "grid-cols-1"}`}>
      {currencies.map((currency) => {
        const data = dateBuckets.map((bucketRow) => ({
          date: bucketRow.date,
          tooltipDate: labelDate(bucketRow.date),
          amount: rows.find((row) => row.date === bucketRow.date && row.currency === currency)?.amount ?? 0,
        }));
        const peak = Math.max(...data.map((item) => item.amount));
        return <article aria-label={`${currency} revenue trend`} className="min-w-0" key={currency}>
          <h3 className="mb-2 text-[13px] font-semibold text-muted-foreground">{currency}</h3>
          {data.length ? <div className={`${chartHeightClass} min-w-0`}><ChartContainer ariaLabel={`${currency} revenue over time`} className="h-full"><BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
            <CartesianGrid {...chartGridProps}/>
            <XAxis axisLine={false} dataKey="date" minTickGap={24} tick={chartAxisTick} tickFormatter={labelDate} tickLine={false}/>
            <YAxis allowDecimals domain={[0, "dataMax"]} axisLine={false} tick={chartAxisTick} tickFormatter={amountFormat} tickLine={false} width={46}/>
            <Tooltip content={<ChartTooltipContent hideName valueFormatter={(value) => moneyFormat(value, currency)}/>} cursor={{ fill: "var(--muted)" }} wrapperStyle={{ zIndex: 50 }}/>
            <Bar dataKey="amount" maxBarSize={54} name={currency} radius={[14, 14, 5, 5]}>{data.map((item) => <Cell fill={peak > 0 && item.amount === peak ? "var(--chart-1)" : "var(--chart-2)"} key={item.date}/>)}</Bar>
          </BarChart></ChartContainer></div> : <p className="flex h-64 items-center justify-center rounded-control bg-surface-secondary text-sm text-muted-foreground">No date buckets in this period.</p>}
        </article>;
      })}
    </div>}
    </div>
  </section>;
}
