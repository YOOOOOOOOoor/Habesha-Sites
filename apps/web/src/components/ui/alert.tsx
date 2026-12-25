import type { HTMLAttributes, ReactNode } from "react";
import { cx } from "@/lib/cx";

export type AlertTone = "info" | "success" | "warning" | "danger";

const tones: Record<AlertTone, string> = {
  info: "border-info/20 bg-info-soft text-foreground",
  success: "border-success/30 bg-success-soft text-success",
  warning: "border-warning/30 bg-warning-soft text-warning",
  danger: "border-danger/30 bg-danger-soft text-danger",
};

/** Inline message box. Status text measures at least 5.2:1 on its tinted fill in both themes. */
export function alertClassName({ tone = "info", className }: { tone?: AlertTone; className?: string } = {}): string {
  return cx("rounded-xl border px-4 py-3 text-sm leading-6", tones[tone], className);
}

export function Alert({ tone = "info", title, children, className, role, ...props }: HTMLAttributes<HTMLDivElement> & { tone?: AlertTone; title?: ReactNode }) {
  return <div className={alertClassName({ tone, className })} role={role ?? (tone === "danger" ? "alert" : undefined)} {...props}>
    {title && <p className="font-semibold">{title}</p>}
    {children}
  </div>;
}
