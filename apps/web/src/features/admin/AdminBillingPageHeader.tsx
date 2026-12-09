import type { ReactNode } from "react";

export function AdminBillingPageHeader({ title, description, children }: { title: string; description: string; children?: ReactNode }) {
  return <header className="rounded-2xl border border-border/80 bg-card p-6 shadow-sm">
    <p className="text-sm font-semibold text-primary">Platform administration / Billing</p>
    <h1 className="mt-1 text-2xl font-semibold sm:text-3xl">{title}</h1>
    <p className="mt-2 max-w-3xl text-sm leading-6 text-muted-foreground">{description}</p>
    {children && <div className="mt-4 space-y-3">{children}</div>}
  </header>;
}
