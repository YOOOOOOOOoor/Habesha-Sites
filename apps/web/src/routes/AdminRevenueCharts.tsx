import { Area, AreaChart, CartesianGrid, Tooltip, XAxis, YAxis } from "recharts";
import { ChartContainer, ChartTooltipContent, InteractiveDonutChart, pieChartColor } from "@/components/ui/chart";
import type { AdminPlatformAnalytics } from "@/features/admin/adminApi";

type RevenueDatum = { key: string; name: string; currency: string; amount: number };
type RevenueTrend = AdminPlatformAnalytics["revenue"]["trend"];
type RevenueDateBucket = AdminPlatformAnalytics["websites"]["trend"][number];
const amountFormat = (value: number) => new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(value);
const moneyFormat = (amount: number, currency: string) => new Intl.NumberFormat(undefined, { style: "currency", currency, currencyDisplay: "code", maximumFractionDigits: 2 }).format(amount);

export function RevenueDonutCard({ title, rows, loading, error }: { title: string; rows: RevenueDatum[]; loading: boolean; error: boolean }) {
  const grouped = new Map<string, RevenueDatum[]>();
  for (const row of rows) grouped.set(row.currency, [...(grouped.get(row.currency) ?? []), row]);
  const currencies = [...grouped.entries()];

  return <section aria-labelledby={`${title.toLowerCase().replaceAll(" ", "-")}-heading`} className="min-w-0 rounded-2xl border border-border bg-card p-4 sm:p-5">
    <h3 className="text-base font-semibold" id={`${title.toLowerCase().replaceAll(" ", "-")}-heading`}>{title}</h3>
    {loading ? <div aria-label={`Loading ${title.toLowerCase()}`} className="mt-4 h-64 animate-pulse rounded-xl bg-muted" role="status"/> : error ? <p className="mt-4 flex h-64 items-center justify-center rounded-xl bg-muted/50 px-4 text-center text-sm text-muted-foreground">Revenue data is unavailable.</p> : !currencies.length ? <p className="mt-4 flex h-64 items-center justify-center rounded-xl bg-muted/50 px-4 text-center text-sm text-muted-foreground">No verified revenue in this period.</p> : <div className="mt-2 grid min-w-0 gap-4">
      {currencies.map(([currency, currencyRows]) => {
        const total = currencyRows.reduce((sum, row) => sum + row.amount, 0);
        if (total <= 0) return <div className="flex min-h-64 items-center justify-center rounded-xl bg-muted/40 px-4 text-center text-sm text-muted-foreground" key={currency}>No verified revenue in {currency}.</div>;
        return <InteractiveDonutChart key={currency} ariaLabel={`${title}, ${currency}`} chartHeightClass="h-[250px]" chartMaxWidthClass="max-w-[320px]" items={currencyRows.map((row, index) => ({ key: row.key, name: row.name, value: row.amount, color: pieChartColor(index) }))} totalValue={moneyFormat(total, currency)} totalLabel="verified revenue" valueFormatter={(value) => moneyFormat(value, currency)}/>;
      })}
    </div>}
  </section>;
}

export function RevenueTrendChart({ rows, dateBuckets, bucket, loading, error }: { rows: RevenueTrend; dateBuckets: RevenueDateBucket[]; bucket: "day" | "month"; loading: boolean; error: boolean }) {
  const currencies = [...new Set(rows.map((row) => row.currency))];
  const labelDate = (date: string) => new Intl.DateTimeFormat(undefined, { timeZone: "UTC", ...(bucket === "month" ? { month: "short", year: "numeric" } : { month: "short", day: "numeric" }) }).format(new Date(`${date}T00:00:00.000Z`));
  return <section aria-labelledby="admin-revenue-trend-heading" className="rounded-2xl border border-border bg-card p-4 sm:p-5">
    <div><h2 className="text-base font-semibold" id="admin-revenue-trend-heading">Revenue trend by currency</h2><p className="mt-1 text-xs text-muted-foreground">Verified revenue by date, kept separate for each currency.</p></div>
    {loading ? <div aria-label="Loading revenue trend" className="mt-4 h-72 animate-pulse rounded-xl bg-muted" role="status"/> : error ? <p className="mt-4 flex h-72 items-center justify-center rounded-xl bg-muted/50 text-sm text-muted-foreground">Revenue trend is unavailable.</p> : !currencies.length ? <p className="mt-4 flex h-72 items-center justify-center rounded-xl bg-muted/50 text-sm text-muted-foreground">No verified revenue in this period.</p> : <div className={`mt-4 grid min-w-0 gap-6 ${currencies.length > 1 ? "xl:grid-cols-2" : "grid-cols-1"}`}>
      {currencies.map((currency, index) => {
        const color = pieChartColor(index);
        const data = dateBuckets.map((bucketRow) => ({
          date: bucketRow.date,
          tooltipDate: labelDate(bucketRow.date),
          amount: rows.find((row) => row.date === bucketRow.date && row.currency === currency)?.amount ?? 0,
        }));
        return <article aria-label={`${currency} revenue trend`} className="min-w-0" key={currency}>
          <h3 className="mb-1 text-sm font-semibold">{currency}</h3>
          {data.length ? <div className="h-64 min-w-0"><ChartContainer ariaLabel={`${currency} revenue over time`} className="h-full"><AreaChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
            <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" vertical={false}/>
            <XAxis axisLine={false} dataKey="date" minTickGap={24} tick={{ fill: "var(--muted-foreground)", fontSize: 10 }} tickFormatter={labelDate} tickLine={false}/>
            <YAxis allowDecimals domain={[0, "dataMax"]} axisLine={false} tick={{ fill: "var(--muted-foreground)", fontSize: 10 }} tickFormatter={amountFormat} tickLine={false} width={46}/>
            <Tooltip content={<ChartTooltipContent hideName valueFormatter={(value) => moneyFormat(value, currency)}/>} cursor={false} wrapperStyle={{ zIndex: 50 }}/>
            <Area baseValue={0} dataKey="amount" fill={color} fillOpacity={0.3} name={currency} stroke={color} strokeWidth={2} type="monotone"/>
          </AreaChart></ChartContainer></div> : <p className="flex h-64 items-center justify-center rounded-xl bg-muted/40 text-sm text-muted-foreground">No date buckets in this period.</p>}
        </article>;
      })}
    </div>}
  </section>;
}
