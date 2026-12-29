import type { HTMLAttributes } from "react";
import { cx } from "@/lib/cx";

export type BadgeTone = "neutral" | "accent" | "success" | "warning" | "danger" | "info";

const tones: Record<BadgeTone, string> = {
  neutral: "border-transparent bg-muted text-secondary-foreground",
  accent: "border-transparent bg-brass-soft text-brass",
  success: "border-transparent bg-success-soft text-success",
  warning: "border-transparent bg-warning-soft text-warning",
  danger: "border-transparent bg-danger-soft text-danger",
  info: "border-transparent bg-info-soft text-info",
};

/** Status label: a small tinted pill. */
export function badgeClassName({ tone = "neutral", className }: { tone?: BadgeTone; className?: string } = {}): string {
  return cx("inline-flex w-fit items-center gap-1 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-semibold leading-5", tones[tone], className);
}

export function Badge({ tone, className, ...props }: HTMLAttributes<HTMLSpanElement> & { tone?: BadgeTone }) {
  return <span className={badgeClassName({ tone, className })} {...props} />;
}

/** Small numeric counter (unread, pending). Accent fill, bold 12px numerals. */
export const countBadgeClassName = "inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-highlight px-1.5 text-xs font-bold leading-none text-highlight-foreground tabular-nums";
