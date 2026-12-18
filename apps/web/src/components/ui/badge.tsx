import type { HTMLAttributes } from "react";
import { cx } from "@/lib/cx";

export type BadgeTone = "neutral" | "accent" | "success" | "warning" | "danger" | "info";

const tones: Record<BadgeTone, string> = {
  neutral: "border-border bg-muted text-secondary-foreground",
  accent: "border-brass/20 bg-brass-soft text-brass",
  success: "border-success/25 bg-success-soft text-success",
  warning: "border-warning/25 bg-warning-soft text-warning",
  danger: "border-danger/25 bg-danger-soft text-danger",
  info: "border-info/20 bg-info-soft text-info",
};

/** Status label: a small 6px-radius tag, as in the approved prototype. */
export function badgeClassName({ tone = "neutral", className }: { tone?: BadgeTone; className?: string } = {}): string {
  return cx("inline-flex w-fit items-center gap-1 whitespace-nowrap rounded-md border px-2 py-0.5 text-xs font-semibold leading-5", tones[tone], className);
}

export function Badge({ tone, className, ...props }: HTMLAttributes<HTMLSpanElement> & { tone?: BadgeTone }) {
  return <span className={badgeClassName({ tone, className })} {...props} />;
}

/** Small numeric counter (unread, pending). Brass fill, bold 12px numerals. */
export const countBadgeClassName = "inline-flex h-5 min-w-5 items-center justify-center rounded-md bg-highlight px-1.5 text-xs font-bold leading-none text-highlight-foreground tabular-nums";
