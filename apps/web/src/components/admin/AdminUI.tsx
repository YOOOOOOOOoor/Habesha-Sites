import type { ReactNode } from "react";
import { Search, TrendingDown, TrendingUp, Minus, X } from "lucide-react";
import { badgeClassName, type BadgeTone } from "@/components/ui/badge";
import { buttonClassName } from "@/components/ui/button";
import { cardClassName } from "@/components/ui/card";
import { controlClassName } from "@/components/ui/field";
import { cx } from "@/lib/cx";

/*
 * Shared building blocks for admin pages, matching the approved admin prototype:
 * KPI cards and strips, sparklines, change pills, segmented controls, toolbars with
 * search and filter chips, status badges with a dot, list-table headers, empty states
 * and pagination footers. Presentation only: no data fetching here.
 */

/** Tiny decorative line chart for KPI cards. Renders nothing with fewer than two points. */
export function Sparkline({ values, width = 64, height = 24, className }: { values: number[]; width?: number; height?: number; className?: string }) {
  if (values.length < 2) return null;
  const max = Math.max(...values);
  const min = Math.min(...values);
  const span = max - min || 1;
  const step = width / (values.length - 1);
  const points = values.map((value, index) => `${(index * step).toFixed(1)},${(height - 2 - ((value - min) / span) * (height - 4)).toFixed(1)}`).join(" ");
  return <svg aria-hidden="true" className={cx("shrink-0 overflow-visible", className)} focusable="false" height={height} viewBox={`0 0 ${width} ${height}`} width={width}>
    <polyline fill="none" points={points} stroke="var(--chart-1)" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.75"/>
  </svg>;
}

export type AdminDeltaDirection = "up" | "down" | "flat";

/** Small change pill (for example “12% increase”). Only for figures the API actually returns. */
export function AdminDelta({ direction, children }: { direction: AdminDeltaDirection; children: ReactNode }) {
  const Icon = direction === "up" ? TrendingUp : direction === "down" ? TrendingDown : Minus;
  return <span className={cx("inline-flex w-fit items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-bold tabular-nums", direction === "up" ? "bg-success-soft text-success" : direction === "down" ? "bg-danger-soft text-danger" : "bg-muted text-secondary-foreground")}>
    <Icon aria-hidden="true" size={13}/>{children}
  </span>;
}

/** KPI card: label, large value, one muted line of context and an optional sparkline. */
export function AdminKpiCard({ label, value, suffix, meta, spark, loading = false }: {
  label: string;
  value?: ReactNode;
  suffix?: ReactNode;
  meta?: ReactNode;
  spark?: number[];
  loading?: boolean;
}) {
  return <article className={cardClassName({ padding: "none", className: "flex min-w-0 flex-col px-4 py-4 sm:px-[18px]" })}>
    <p className="truncate text-[13px] font-semibold leading-5 text-muted-foreground">{label}</p>
    {loading
      ? <span aria-label={"Loading " + label.toLowerCase()} className="mt-2.5 h-[30px] w-24 animate-pulse rounded-md bg-muted motion-reduce:animate-none" role="status"/>
      : <p className="mt-2.5 text-2xl font-bold leading-[1.1] tracking-[-0.03em] tabular-nums text-foreground sm:text-[28px]">{value ?? "—"}{suffix && <small className="ml-1 text-[15px] font-semibold tracking-normal text-muted-foreground">{suffix}</small>}</p>}
    <div className="mt-2.5 flex min-w-0 items-center gap-2 text-xs text-muted-foreground sm:text-[13px]">
      {meta && <span className="min-w-0 truncate">{meta}</span>}
      {!loading && spark && <Sparkline className="ml-auto max-sm:hidden" values={spark}/>}
    </div>
  </article>;
}

/** A card holding several figures side by side, separated by hairlines (prototype “kpi-strip”). */
export function AdminKpiStrip({ label, children, className }: { label?: string; children: ReactNode; className?: string }) {
  return <section aria-label={label} className={cardClassName({ padding: "none", className: cx("grid min-w-0 grid-cols-2 gap-px overflow-hidden bg-border xl:grid-cols-4", className) })}>{children}</section>;
}

/** One figure inside an AdminKpiStrip. */
export function AdminKpiCell({ label, value, meta, spark }: { label: string; value: ReactNode; meta?: ReactNode; spark?: number[] }) {
  return <article className="min-w-0 bg-card px-4 py-4 sm:px-5">
    <p className="truncate text-[13px] font-semibold leading-5 text-muted-foreground">{label}</p>
    <p className="mt-2 break-words text-xl font-bold leading-tight tracking-[-0.03em] tabular-nums text-foreground sm:text-2xl">{value}</p>
    {(meta || spark) && <div className="mt-2 flex min-w-0 flex-wrap items-center gap-2 text-xs text-muted-foreground sm:text-[13px]">{meta}{spark && <Sparkline className="ml-auto max-sm:hidden" values={spark}/>}</div>}
  </article>;
}

export type AdminSegmentOption<T extends string> = { value: T; label: string; ariaLabel?: string };

/** Segmented control (prototype “seg”): one pressed option at a time. */
export function AdminSegmented<T extends string>({ label, options, value, onChange, className }: {
  label: string;
  options: readonly AdminSegmentOption<T>[];
  value: T;
  onChange: (value: T) => void;
  className?: string;
}) {
  return <div aria-label={label} className={cx("inline-flex min-h-10 max-w-full flex-wrap items-center gap-1 rounded-xl border border-border bg-muted/70 p-1", className)} role="group">
    {options.map((option) => <button aria-label={option.ariaLabel} aria-pressed={option.value === value} className="min-h-8 shrink-0 whitespace-nowrap rounded-lg px-3 text-[13px] font-semibold text-muted-foreground transition-[background-color,color,box-shadow] duration-200 hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring aria-pressed:bg-card aria-pressed:text-foreground aria-pressed:shadow-raised sm:min-h-9 sm:px-3.5 pointer-coarse:min-h-10 motion-reduce:transition-none" key={option.value} onClick={() => onChange(option.value)} type="button">{option.label}</button>)}
  </div>;
}

/** Status label with a leading dot, as in the prototype tables. */
export function AdminStatusBadge({ tone = "neutral", dot = true, children, className }: { tone?: BadgeTone; dot?: boolean; children: ReactNode; className?: string }) {
  return <span className={badgeClassName({ tone, className: cx("gap-1.5", className) })}>{dot && <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-current opacity-90"/>}{children}</span>;
}

/** Filter row at the top of a list card. */
export function AdminToolbar({ label, children, className }: { label?: string; children: ReactNode; className?: string }) {
  return <div aria-label={label} className={cx("flex min-w-0 flex-wrap items-center gap-2.5 border-b border-border px-4 py-3 sm:gap-3 sm:px-5", className)} role={label ? "group" : undefined}>{children}</div>;
}

/** Search box with a leading icon. `label` is the accessible name. */
export function AdminSearchField({ label, value, onChange, placeholder, maxLength, className }: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  maxLength?: number;
  className?: string;
}) {
  return <label className={cx("relative block w-full min-w-0 sm:w-72", className)}>
    <span className="sr-only">{label}</span>
    <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" size={15}/>
    <input aria-label={label} className={cx(controlClassName, "h-9 min-h-9 pl-9! font-normal pointer-coarse:min-h-11")} maxLength={maxLength} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} type="search" value={value}/>
  </label>;
}

/** Toggle-style filter chip: dashed when off, solid when on. */
export function AdminFilterChip({ pressed, onClick, children }: { pressed: boolean; onClick: () => void; children: ReactNode }) {
  return <button aria-pressed={pressed} className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-xl border border-border-strong bg-card px-3 text-[13px] font-semibold text-secondary-foreground transition-[background-color,color,border-color] duration-200 hover:border-faint-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring aria-pressed:border-primary/30 aria-pressed:bg-primary/5 aria-pressed:text-primary pointer-coarse:min-h-10 motion-reduce:transition-none" onClick={onClick} type="button">{children}</button>;
}

/** Column header row for list-tables (prototype “table th”). */
export const adminTableHeadClassName = "border-b border-border bg-surface-secondary px-4 py-2.5 text-xs font-semibold text-muted-foreground sm:px-5";

/** Centered empty state with an icon tile, title, text and optional action. */
export function AdminEmptyState({ icon, title, description, action, className }: { icon?: ReactNode; title: string; description?: ReactNode; action?: ReactNode; className?: string }) {
  return <div className={cx("grid justify-items-center gap-2 px-6 py-10 text-center", className)}>
    {icon && <span aria-hidden="true" className="mb-1.5 grid size-11 place-items-center rounded-control border border-border bg-muted text-secondary-foreground">{icon}</span>}
    <h3 className="text-base font-semibold text-foreground">{title}</h3>
    {description && <p className="max-w-[380px] text-sm leading-6 text-muted-foreground">{description}</p>}
    {action && <div className="mt-2">{action}</div>}
  </div>;
}

/** Footer row of a list card: a summary on the left, Previous / Next on the right. */
export function AdminPagination({ summary, onPrevious, onNext, previousDisabled, nextDisabled }: {
  summary: ReactNode;
  onPrevious: () => void;
  onNext: () => void;
  previousDisabled: boolean;
  nextDisabled: boolean;
}) {
  return <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-border bg-surface-secondary px-4 py-3 text-[13px] text-muted-foreground sm:px-5">
    <span>{summary}</span>
    <div className="flex gap-2">
      <button className={buttonClassName({ variant: "secondary", size: "sm" })} disabled={previousDisabled} onClick={onPrevious} type="button">Previous</button>
      <button className={buttonClassName({ variant: "secondary", size: "sm" })} disabled={nextDisabled} onClick={onNext} type="button">Next</button>
    </div>
  </footer>;
}

/** Footer note inside a card (prototype “card-foot”). */
export function AdminCardFoot({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx("flex min-w-0 flex-wrap items-center justify-between gap-3 border-t border-border bg-surface-secondary px-4 py-3 text-xs leading-5 text-muted-foreground sm:px-5", className)}>{children}</div>;
}

/**
 * Right-hand review sheet (prototype “sheet”): header with a close button, a scrolling
 * body and an optional footer that stays visible at the bottom. Full screen on phones.
 */
export function AdminSheet({ label, eyebrow, title, description, onClose, closeDisabled = false, footer, children }: {
  label: string;
  eyebrow?: string;
  title: ReactNode;
  description?: ReactNode;
  onClose: () => void;
  closeDisabled?: boolean;
  footer?: ReactNode;
  children: ReactNode;
}) {
  return <div className="fixed inset-0 z-50 flex justify-end bg-black/45">
    <section aria-label={label} aria-modal="true" className="flex h-dvh w-full max-w-[560px] flex-col border-l border-border bg-card text-foreground shadow-overlay" role="dialog">
      <header className="flex shrink-0 items-start justify-between gap-3 border-b border-border px-5 py-4 sm:px-6">
        <div className="min-w-0">
          {eyebrow && <p className="text-xs font-semibold uppercase tracking-[0.06em] text-brass">{eyebrow}</p>}
          <h2 className="mt-0.5 break-words text-lg font-semibold tracking-[-0.01em]">{title}</h2>
          {description && <div className="mt-0.5 text-sm text-muted-foreground">{description}</div>}
        </div>
        <button aria-label="Close" className={buttonClassName({ variant: "ghost", size: "sm", className: "shrink-0 px-2" })} disabled={closeDisabled} onClick={onClose} type="button"><X aria-hidden="true" size={18}/></button>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-5 sm:px-6">{children}</div>
      {footer && <footer className="shrink-0 border-t border-border bg-surface-secondary px-5 py-3.5 sm:px-6">{footer}</footer>}
    </section>
  </div>;
}
