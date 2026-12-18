import type { HTMLAttributes } from "react";
import { cx } from "@/lib/cx";

export type CardPadding = "none" | "sm" | "md";

const paddings: Record<CardPadding, string> = { none: "", sm: "p-4", md: "p-5 sm:p-6" };

/** The single surface style: white, bordered, 12px radius, hairline shadow. */
export function cardClassName({ padding = "md", className }: { padding?: CardPadding; className?: string } = {}): string {
  return cx("rounded-card border border-border bg-card text-card-foreground shadow-raised", paddings[padding], className);
}

export function Card({ padding, className, ...props }: HTMLAttributes<HTMLElement> & { padding?: CardPadding }) {
  return <section className={cardClassName({ padding, className })} {...props} />;
}
