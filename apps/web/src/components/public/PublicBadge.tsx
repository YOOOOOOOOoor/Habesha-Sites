import type { HTMLAttributes } from "react";

export type PublicBadgeTone = "category" | "neutral" | "accent";

export interface PublicBadgeProps extends HTMLAttributes<HTMLSpanElement> {
  tone?: PublicBadgeTone;
}

const toneClasses: Record<PublicBadgeTone, string> = {
  category: "border-[var(--public-border)] bg-[var(--public-secondary-surface)] text-[var(--public-text)]",
  neutral: "border-[var(--public-border)] bg-[var(--public-surface)] text-[var(--public-muted-text)]",
  accent: "border-transparent bg-[var(--public-accent-soft)] text-[var(--public-text)]",
};

export function PublicBadge({ tone = "neutral", className = "", ...props }: PublicBadgeProps) {
  return (
    <span
      className={`inline-flex min-h-6 items-center rounded-full border px-2.5 py-1 text-xs font-medium leading-none ${toneClasses[tone]} ${className}`}
      {...props}
    />
  );
}
