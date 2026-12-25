import type { ButtonHTMLAttributes, HTMLAttributes, PropsWithChildren, ReactNode } from "react";
import { Link } from "react-router";
import { Star } from "lucide-react";
import { buttonClassName, type ButtonVariant } from "@/components/ui/button";
import { cardClassName, type CardPadding } from "@/components/ui/card";
import { badgeClassName, type BadgeTone } from "@/components/ui/badge";
import { alertClassName } from "@/components/ui/alert";
import { cx } from "@/lib/cx";

type ClassName = { className?: string };

export function CustomerPortalPageHeader({ eyebrow, title, description, actions, className = "" }: {
  eyebrow?: string;
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
} & ClassName) {
  return <header className={`flex min-w-0 flex-wrap items-start justify-between gap-x-4 gap-y-3 ${className}`}>
    <div className="min-w-0">{eyebrow && <p className="mb-1 text-xs font-semibold uppercase tracking-[0.06em] text-brass">{eyebrow}</p>}<h1 className="text-[clamp(1.75rem,3vw,2.875rem)] font-semibold leading-[1.14] tracking-[-0.055em] text-foreground">{title}</h1>{description && <p className="mt-1 max-w-2xl text-sm leading-6 text-muted-foreground">{description}</p>}</div>
    {actions && <div className="flex min-w-0 max-w-full shrink-0 flex-wrap items-center justify-end gap-2">{actions}</div>}
  </header>;
}

export function CustomerPortalCard({ children, className = "", padding, ...props }: PropsWithChildren<ClassName & { padding?: CardPadding }> & HTMLAttributes<HTMLElement>) {
  return <section className={cardClassName({ padding, className })} {...props}>{children}</section>;
}

/** Card header row: title, optional description and actions (use inside a `padding="none"` card). */
export function CustomerPortalCardHead({ title, titleId, description, actions, as: Heading = "h2", className = "" }: ClassName & {
  title: ReactNode;
  titleId?: string;
  description?: ReactNode;
  actions?: ReactNode;
  as?: "h2" | "h3";
}) {
  return <div className={cx("flex min-w-0 flex-wrap items-start justify-between gap-x-3 gap-y-2 px-5 pb-3 pt-5 sm:px-6", className)}>
    <div className="min-w-0"><Heading className="text-[19px] font-semibold leading-7 tracking-[-0.035em] text-foreground" id={titleId}>{title}</Heading>{description && <p className="mt-0.5 text-[13px] leading-5 text-muted-foreground">{description}</p>}</div>
    {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
  </div>;
}

/** KPI tile: label, large value, optional hint line and trailing action. */
export function CustomerPortalKpi({ label, value, hint, action, className = "" }: ClassName & { label: string; value: ReactNode; hint?: ReactNode; action?: ReactNode }) {
  return <div className={cardClassName({ padding: "none", className: cx("metric", className) })}>
    <p className="metric-top">{label}</p>
    <p className="metric-number">{value}</p>
    {(hint || action) && <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-2 gap-y-1 text-[13px] leading-5 text-muted-foreground"><span className="min-w-0">{hint}</span>{action}</div>}
  </div>;
}

export function CustomerPortalTable({ children, caption, className = "" }: PropsWithChildren<ClassName & { caption: string }>) {
  return <div className="customer-portal-table-wrap"><table className={`customer-portal-table text-sm ${className}`}><caption className="sr-only">{caption}</caption>{children}</table></div>;
}

// Portal button variants map onto the shared Button; "outline" is kept as an alias.
const buttonVariants: Record<"primary" | "secondary" | "outline" | "ghost" | "destructive", ButtonVariant> = {
  primary: "primary",
  secondary: "secondary",
  outline: "secondary",
  ghost: "ghost",
  destructive: "destructive",
};

export function CustomerPortalButton({ variant = "primary", className = "", ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: keyof typeof buttonVariants }) {
  return <button className={buttonClassName({ variant: buttonVariants[variant], className })} {...props} />;
}

const badgeVariants: Record<"neutral" | "accent" | "success" | "warning" | "error" | "info", BadgeTone> = {
  neutral: "neutral",
  accent: "accent",
  success: "success",
  warning: "warning",
  error: "danger",
  info: "info",
};

export function CustomerPortalStatusBadge({ children, tone = "neutral", className = "" }: PropsWithChildren<ClassName & { tone?: keyof typeof badgeVariants }>) {
  return <span className={badgeClassName({ tone: badgeVariants[tone], className })}>{children}</span>;
}

export type CustomerPortalSegmentOption<T extends string> = { value: T; label: string };

/** Compact segmented filter (single choice), matching the admin toolbar control. */
export function CustomerPortalSegmented<T extends string>({ label, options, value, onChange, className = "" }: ClassName & {
  label: string;
  options: readonly CustomerPortalSegmentOption<T>[];
  value: T;
  onChange: (value: T) => void;
}) {
  return <div aria-label={label} className={cx("inline-flex max-w-full gap-0.5 overflow-x-auto rounded-full border border-border bg-muted p-[3px]", className)} role="group">
    {options.map((option) => <button aria-pressed={option.value === value} className="min-h-8 shrink-0 whitespace-nowrap rounded-full px-3.5 text-[13px] font-semibold text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring aria-pressed:bg-foreground aria-pressed:text-background pointer-coarse:min-h-10" key={option.value} onClick={() => onChange(option.value)} type="button">{option.label}</button>)}
  </div>;
}

/** Initials avatar for people rows (members, reviewers). Decorative: the name is always shown beside it. */
export function CustomerPortalAvatar({ name, className = "" }: ClassName & { name: string }) {
  const initials = name.trim().split(/\s+/u).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase() ?? "").join("") || "?";
  return <span aria-hidden="true" className={cx("grid size-8 shrink-0 place-items-center rounded-full bg-brass-soft text-[11px] font-semibold text-brass", className)}>{initials}</span>;
}

/** Five-star rating row with an accessible "n out of 5 stars" label. */
export function CustomerPortalRating({ rating, className = "" }: ClassName & { rating: number }) {
  const rounded = Math.round(rating);
  return <span aria-label={`${rating} out of 5 stars`} className={cx("inline-flex items-center gap-0.5 text-star", className)} role="img">{[1, 2, 3, 4, 5].map((value) => <Star aria-hidden="true" className={value <= rounded ? "fill-current" : "text-border"} key={value} size={13} strokeWidth={value <= rounded ? 1.5 : 2}/>)}</span>;
}

/** Horizontal bar list: label, proportional bar, value. Values stay as text, so nothing is chart-only. */
export function CustomerPortalBarList({ rows, valueLabel, emptyText, className = "" }: ClassName & { rows: ReadonlyArray<{ key: string; label: string; value: number; display?: string }>; valueLabel: (value: number) => string; emptyText: string }) {
  if (!rows.length) return <p className={cx("px-5 py-6 text-center text-sm text-muted-foreground sm:px-6", className)}>{emptyText}</p>;
  const max = Math.max(1, ...rows.map((row) => row.value));
  return <ul className={cx("grid gap-3 px-5 py-4 sm:px-6", className)}>{rows.map((row) => <li className="grid grid-cols-[minmax(0,9rem)_minmax(0,1fr)_auto] items-center gap-3 text-sm max-sm:grid-cols-[minmax(0,1fr)_auto]" key={row.key}>
    <span className="min-w-0 truncate text-foreground" title={row.label}>{row.label}</span>
    <span aria-hidden="true" className="h-2 overflow-hidden rounded-full bg-muted max-sm:order-3 max-sm:col-span-2"><span className="block h-full rounded-full bg-brass-strong" style={{ width: `${row.value / max * 100}%` }}/></span>
    <span className="whitespace-nowrap text-[13px] tabular-nums text-muted-foreground">{row.display ?? valueLabel(row.value)}</span>
  </li>)}</ul>;
}

export function CustomerFirstWebsitePrompt({ loadError, onRetry }: { loadError?: string; onRetry?: () => void }) {
  return <div className="mx-auto max-w-2xl space-y-3">
    <CustomerPortalState className="text-center" kind="empty" title="Let’s bring your business online.">
      Complete the guided setup to create your first website. You can return here anytime before your website is created.
      <div className="mt-4"><Link className={buttonClassName({ size: "lg" })} to="/customer/onboarding">Create your website</Link></div>
    </CustomerPortalState>
    {loadError && <CustomerPortalState kind="error" title="Workspace details are unavailable" actions={onRetry ? <CustomerPortalButton onClick={onRetry} type="button" variant="outline">Try again</CustomerPortalButton> : undefined}>{loadError} Your new account state is confirmed, but some workspace details could not be loaded.</CustomerPortalState>}
  </div>;
}
export function CustomerPortalState({ kind, title, children, actions, className = "" }: PropsWithChildren<ClassName & {
  kind: "loading" | "empty" | "error";
  title: string;
  actions?: ReactNode;
}>) {
  const role = kind === "error" ? "alert" : kind === "loading" ? "status" : undefined;
  return <section aria-live={kind === "loading" ? "polite" : undefined} className={kind === "error" ? alertClassName({ tone: "danger", className: `p-5 sm:p-6 ${className}` }) : cardClassName({ className })} role={role}>
    <h2 className="text-base font-semibold">{title}</h2>{children && <div className={`mt-2 text-sm leading-6 ${kind === "error" ? "text-foreground" : "text-secondary-foreground"}`}>{children}</div>}{actions && <div className="mt-4 flex flex-wrap gap-2">{actions}</div>}
  </section>;
}
