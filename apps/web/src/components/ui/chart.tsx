import { useEffect, useRef, useState, type CSSProperties, type ReactElement, type ReactNode } from "react";
import { Cell, Label, Pie, PieChart, Sector, Tooltip as RechartsTooltip, ResponsiveContainer, type PieSectorShapeProps, type TooltipContentProps } from "recharts";

export function ChartContainer({ children, className = "", ariaLabel }: { children: ReactNode; className?: string; ariaLabel?: string }) {
  return <div aria-label={ariaLabel} className={`w-full min-w-0 ${className}`} role={ariaLabel ? "img" : undefined}><ResponsiveContainer width="100%" height="100%" minWidth={0}>{children}</ResponsiveContainer></div>;
}

export function ChartTooltip({ content, cursor = false, wrapperStyle }: { content: ReactElement; cursor?: boolean; wrapperStyle?: CSSProperties }) {
  return <RechartsTooltip content={content} cursor={cursor} wrapperStyle={wrapperStyle} />;
}

/** Shared axis and grid styling so every chart reads the same in both themes. */
export const chartAxisTick = { fill: "var(--muted-foreground)", fontSize: 11, fontWeight: 500 };
export const chartGridProps = { stroke: "var(--border)", strokeDasharray: "3 4", vertical: false } as const;

const pieColors = ["var(--chart-1)", "var(--chart-2)", "var(--chart-3)", "var(--chart-4)", "var(--chart-5)"];
export function pieChartColor(index: number) {
  const base = pieColors[index % pieColors.length]!;
  const tint = Math.floor(index / pieColors.length) * 12;
  return tint ? `color-mix(in oklab, ${base} ${100 - tint}%, var(--background) ${tint}%)` : base;
}

/**
 * Recharts restarts its sector animation whenever the Pie re-renders (every hover does), and while it runs it
 * re-keys each sector, so React mounts a fresh AnimatedPieSector. A fresh instance used to start at offset 0,
 * which made the hover-out snap back instantly. The offset therefore lives in a map owned by the chart, so a
 * remounted sector continues from where the previous one stopped and eases back with the same timing.
 */
function AnimatedPieSector({ activeIndex, offsets, ...props }: PieSectorShapeProps & { activeIndex: number; offsets: Map<number, number> }) {
  const active = props.index === activeIndex;
  const [radiusOffset, setRadiusOffset] = useState(() => offsets.get(props.index) ?? 0);
  const currentOffset = useRef(radiusOffset);
  const animationFrame = useRef<number | null>(null);
  useEffect(() => {
    if (animationFrame.current !== null) cancelAnimationFrame(animationFrame.current);
    animationFrame.current = null;
    const target = active ? 6 : 0;
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduceMotion) { currentOffset.current = target; offsets.set(props.index, target); setRadiusOffset(target); return; }
    let start: number | undefined;
    const initial = currentOffset.current;
    const animate = (now: number) => {
      start ??= now;
      const progress = Math.min(1, (now - start) / 180);
      const eased = progress * progress * (3 - 2 * progress);
      const nextOffset = initial + (target - initial) * eased;
      currentOffset.current = nextOffset;
      offsets.set(props.index, nextOffset);
      setRadiusOffset(nextOffset);
      if (progress < 1) animationFrame.current = requestAnimationFrame(animate);
      else animationFrame.current = null;
    };
    animationFrame.current = requestAnimationFrame(animate);
    return () => {
      if (animationFrame.current !== null) cancelAnimationFrame(animationFrame.current);
      animationFrame.current = null;
    };
  }, [active, offsets, props.index]);
  return <Sector {...props} outerRadius={props.outerRadius + radiusOffset}/>;
}

export type InteractiveDonutItem = { key: string; name: string; value: number; color?: string; note?: string };
export function InteractiveDonutChart({ items, totalLabel, valueSuffix = "", valueFormatter, chartHeightClass = "h-[230px]", chartMaxWidthClass = "max-w-[280px]", ariaLabel, stackOnXl = false }: {
  items: InteractiveDonutItem[];
  totalValue?: string;
  totalLabel: string;
  valueSuffix?: string;
  valueFormatter?: (value: number) => string;
  chartHeightClass?: string;
  chartMaxWidthClass?: string;
  ariaLabel: string;
  /** Put the legend under the chart from the xl breakpoint, for narrow side columns. */
  stackOnXl?: boolean;
}) {
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);
  const [legendHoveredIndex, setLegendHoveredIndex] = useState<number | null>(null);
  const hoverClearTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const sectorOffsets = useRef(new Map<number, number>());
  const setActiveKey = (key: string | null) => {
    if (hoverClearTimer.current) clearTimeout(hoverClearTimer.current);
    hoverClearTimer.current = undefined;
    setHoveredKey(key);
  };
  const scheduleClear = () => {
    if (hoverClearTimer.current) clearTimeout(hoverClearTimer.current);
    hoverClearTimer.current = setTimeout(() => { setHoveredKey(null); hoverClearTimer.current = undefined; }, 80);
  };
  useEffect(() => () => { if (hoverClearTimer.current) clearTimeout(hoverClearTimer.current); }, []);
  const hoveredIndex = items.findIndex((item) => item.key === hoveredKey);
  const chartData = items.map((item, index) => ({ ...item, fill: item.color ?? pieChartColor(index) }));
  const totalAmount = items.reduce((sum, item) => sum + item.value, 0);
  const centerTotal = valueFormatter?.(totalAmount) ?? totalAmount.toLocaleString();
  const formatValue = (value: number) => valueFormatter?.(value) ?? value.toLocaleString();
  return <div className={`mt-3 grid min-w-0 items-center gap-3 sm:grid-cols-[minmax(190px,0.9fr)_minmax(0,1.1fr)]${stackOnXl ? " xl:grid-cols-1" : ""}`}>
    <div aria-label={`${ariaLabel}: ${centerTotal} ${totalLabel}`} className={`relative mx-auto ${chartHeightClass} w-full ${chartMaxWidthClass}`}>
      <ChartContainer className="h-full"><PieChart accessibilityLayer><Pie data={chartData} dataKey="value" nameKey="name" cx="50%" cy="50%" innerRadius="62%" outerRadius="82%" paddingAngle={2} shape={(props: PieSectorShapeProps) => { const { key: sectorKey, ...sectorProps } = props as PieSectorShapeProps & { key?: string | number }; return <AnimatedPieSector key={sectorKey} {...sectorProps} activeIndex={hoveredIndex} offsets={sectorOffsets.current}/>; }} onMouseEnter={(_entry, index) => setActiveKey(items[index]?.key ?? null)} onMouseLeave={scheduleClear}>{chartData.map((item) => <Cell fill={item.fill} key={item.key}/>) }<Label position="center" content={({ viewBox }) => {
        const { cx, cy } = (viewBox ?? {}) as { cx?: number; cy?: number };
        if (typeof cx !== "number" || typeof cy !== "number") return null;
        return <g aria-hidden="true" textAnchor="middle"><text x={cx} y={cy - 5} className="fill-foreground" style={{ fontSize: centerTotal.length > 12 ? 13 : centerTotal.length > 8 ? 15 : 18, fontWeight: 600, fontVariantNumeric: "tabular-nums" }}>{centerTotal}</text><text x={cx} y={cy + 15} className="fill-muted-foreground" style={{ fontSize: 10 }}>{totalLabel}</text></g>;
      }}/></Pie><ChartTooltip content={<ChartTooltipContent hideLabel valueFormatter={valueFormatter} valueSuffix={valueSuffix}/>} wrapperStyle={{ zIndex: 50 }}/></PieChart></ChartContainer>
      {legendHoveredIndex !== null && <div className="pointer-events-none absolute left-1/2 top-1/2 z-50 -translate-x-1/2 -translate-y-1/2"><ChartTooltipContent active payload={[{ name: items[legendHoveredIndex]?.name, value: items[legendHoveredIndex]?.value, color: chartData[legendHoveredIndex]?.fill, payload: { name: items[legendHoveredIndex]?.name } }]} hideLabel valueFormatter={valueFormatter} valueSuffix={valueSuffix}/></div>}
    </div>
    <ol aria-label={`${ariaLabel} legend`} className="grid min-w-0 gap-1.5">{items.map((item, index) => <li key={item.key}><button aria-describedby={`${ariaLabel.replaceAll(/[^a-z0-9]+/giu, "-")}-legend-value-${index}`} className={`grid w-full grid-cols-[10px_minmax(0,1fr)_auto] items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring ${hoveredIndex === index ? "bg-muted" : ""}`} onFocus={() => { setActiveKey(item.key); setLegendHoveredIndex(index); }} onBlur={() => { scheduleClear(); setLegendHoveredIndex(null); }} onMouseEnter={() => { setActiveKey(item.key); setLegendHoveredIndex(index); }} onMouseLeave={() => { scheduleClear(); setLegendHoveredIndex(null); }} type="button"><i aria-hidden="true" className="size-2.5 rounded-[3px]" style={{ backgroundColor: chartData[index]?.fill }}/><span className="min-w-0 truncate">{item.name}{item.note ?? ""}</span><strong className="tabular-nums" id={`${ariaLabel.replaceAll(/[^a-z0-9]+/giu, "-")}-legend-value-${index}`}>{formatValue(item.value)}{valueSuffix ? ` ${valueSuffix}` : ""}</strong></button></li>)}</ol>
  </div>;
}

type ChartTooltipEntry = { name?: unknown; value?: unknown; color?: string; payload?: { tooltipDate?: string; name?: string } };
type ChartTooltipProps = Partial<Pick<TooltipContentProps<number, string>, "active" | "label">> & { payload?: readonly ChartTooltipEntry[]; hideLabel?: boolean; hideName?: boolean; valueSuffix?: string; valueFormatter?: (value: number) => string };

export function ChartTooltipContent({ active, label, payload, hideLabel = false, hideName = false, valueSuffix = "", valueFormatter }: ChartTooltipProps) {
  if (!active || !payload?.length) return null;
  const entry = payload[0]!;
  // Pie tooltip entries retain the source datum in `payload`; use its actual
  // name first, then Recharts' resolved nameKey value as a fallback.
  const name = String(entry.payload?.name ?? entry.name ?? "");
  const title = hideLabel ? "" : entry.payload?.tooltipDate ?? (label !== undefined && String(label) !== name ? String(label) : "");
  const value = typeof entry.value === "number" ? valueFormatter?.(entry.value) ?? entry.value.toLocaleString() : String(entry.value ?? "\u2014");
  return <div className="min-w-32 rounded-control bg-tooltip px-3 py-2 text-tooltip-foreground shadow-overlay">
    {title && <p className="mb-1 text-xs font-medium opacity-70">{title}</p>}
    <div className="flex items-center gap-2 text-sm"><span aria-hidden="true" className="size-2.5 rounded-[3px] ring-1 ring-tooltip-foreground/30" style={{ backgroundColor: entry.color ?? "var(--chart-1)" }}/>{!hideName && <span className="font-medium">{name}</span>}<strong className="ml-auto tabular-nums">{value}{valueSuffix ? ` ${valueSuffix}${value === "1" ? "" : "s"}` : ""}</strong></div>
  </div>;
}
