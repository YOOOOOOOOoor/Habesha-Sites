import type { ReactNode } from "react";

export function AdminBillingPageHeader({ title, description, children }: { title: string; description: string; children?: ReactNode }) {
  return <header className="rounded-card border border-border/80 bg-card p-6 shadow-raised max-sm:p-5">
    <p className="text-xs font-semibold uppercase tracking-[0.06em] text-brass">Platform administration / Billing</p>
    <h1 className="mt-1.5 text-[22px] font-bold leading-tight tracking-[-0.02em] sm:text-[26px]">{title}</h1>
    <p className="mt-2 max-w-3xl text-sm leading-6 text-muted-foreground">{description}</p>
    {children && <div className="mt-4 space-y-3">{children}</div>}
  </header>;
}
