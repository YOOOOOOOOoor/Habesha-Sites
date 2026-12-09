import type { ButtonHTMLAttributes, HTMLAttributes, PropsWithChildren, ReactNode } from "react";
import { Link } from "react-router";

type ClassName = { className?: string };

export function CustomerPortalPageHeader({ eyebrow, title, description, actions, className = "" }: {
  eyebrow?: string;
  title: string;
  description?: string;
  actions?: ReactNode;
} & ClassName) {
  return <header className={`flex min-w-0 items-start justify-between gap-3 ${className}`}>
    <div className="min-w-0">{eyebrow && <p className="text-xs font-semibold uppercase tracking-wide text-primary">{eyebrow}</p>}<h1 className="mt-1 text-xl font-semibold tracking-tight text-foreground sm:text-2xl">{title}</h1>{description && <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">{description}</p>}</div>
    {actions && <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">{actions}</div>}
  </header>;
}

export function CustomerPortalCard({ children, className = "", ...props }: PropsWithChildren<ClassName> & HTMLAttributes<HTMLElement>) {
  return <section className={`rounded-2xl border border-border/80 bg-card p-5 text-card-foreground sm:p-6 ${className}`} {...props}>{children}</section>;
}

export function CustomerPortalTable({ children, caption, className = "" }: PropsWithChildren<ClassName & { caption: string }>) {
  return <div className="customer-portal-table-wrap"><table className={`customer-portal-table text-sm ${className}`}><caption className="sr-only">{caption}</caption>{children}</table></div>;
}

const buttonVariants = {
  primary: "border border-primary bg-primary text-primary-foreground hover:bg-primary-hover",
  secondary: "border border-border bg-secondary text-secondary-foreground hover:bg-accent hover:text-accent-foreground",
  outline: "border border-border bg-card text-foreground hover:bg-muted",
  ghost: "border border-transparent bg-transparent text-secondary-foreground hover:bg-muted hover:text-foreground",
  destructive: "border border-rose-300 bg-rose-50 text-rose-800 hover:bg-rose-100 dark:border-rose-900 dark:bg-rose-950 dark:text-rose-200 dark:hover:bg-rose-900",
} as const;

export function CustomerPortalButton({ variant = "primary", className = "", ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: keyof typeof buttonVariants }) {
  return <button className={`inline-flex min-h-10 items-center justify-center gap-2 rounded-lg px-4 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${buttonVariants[variant]} ${className}`} {...props} />;
}

const badgeVariants = {
  neutral: "border-border bg-muted text-secondary-foreground",
  accent: "border-primary/25 bg-primary/10 text-primary",
  success: "border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-200",
  warning: "border-amber-200 bg-amber-50 text-amber-950 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200",
  error: "border-rose-200 bg-rose-50 text-rose-900 dark:border-rose-900 dark:bg-rose-950 dark:text-rose-200",
  info: "border-border bg-muted text-secondary-foreground",
} as const;

export function CustomerPortalStatusBadge({ children, tone = "neutral", className = "" }: PropsWithChildren<ClassName & { tone?: keyof typeof badgeVariants }>) {
  return <span className={`inline-flex w-fit items-center rounded-full border px-2.5 py-1 text-xs font-medium leading-4 ${badgeVariants[tone]} ${className}`}>{children}</span>;
}

export function CustomerFirstWebsitePrompt({ loadError, onRetry }: { loadError?: string; onRetry?: () => void }) {
  return <div className="mx-auto max-w-2xl space-y-3">
    <CustomerPortalState className="text-center" kind="empty" title="Let’s bring your business online.">
      Complete the guided setup to create your first website. You can return here anytime before your website is created.
      <div className="mt-4"><Link className="inline-flex min-h-11 items-center justify-center rounded-lg bg-primary px-5 text-sm font-semibold text-primary-foreground transition hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" to="/customer/onboarding">Create your website</Link></div>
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
  return <section aria-live={kind === "loading" ? "polite" : undefined} className={`rounded-2xl border ${kind === "error" ? "border-rose-200 bg-rose-50 text-rose-950 dark:border-rose-900 dark:bg-rose-950 dark:text-rose-100" : "border-border/80 bg-card text-card-foreground"} p-5 sm:p-6 ${className}`} role={role}>
    <h2 className="text-base font-semibold">{title}</h2>{children && <div className="mt-2 text-sm leading-6 text-secondary-foreground">{children}</div>}{actions && <div className="mt-4 flex flex-wrap gap-2">{actions}</div>}
  </section>;
}
