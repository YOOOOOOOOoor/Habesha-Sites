import type { ReactNode } from "react";
import { cx } from "@/lib/cx";

/** Page title block shared by portal screens: brass eyebrow, ink title, muted description, actions on the right. */
export function PageHeader({ eyebrow, title, description, actions, className }: {
  eyebrow?: string;
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  return <header className={cx("flex min-w-0 flex-wrap items-end justify-between gap-x-4 gap-y-3", className)}>
    <div className="min-w-0">
      {eyebrow && <p className="text-xs font-semibold uppercase tracking-[0.06em] text-brass">{eyebrow}</p>}
      <h1 className="text-[clamp(1.75rem,3vw,2.875rem)] font-semibold leading-[1.14] tracking-[-0.055em] text-foreground">{title}</h1>
      {description && <p className="mt-1.5 max-w-2xl text-sm leading-6 text-muted-foreground">{description}</p>}
    </div>
    {actions && <div className="flex min-w-0 flex-wrap items-center gap-2">{actions}</div>}
  </header>;
}

/** Header row of a card: 19px title, 13px description, optional actions. */
export function PanelHeader({ id, title, description, actions, level = 2, className }: {
  id?: string;
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  level?: 2 | 3;
  className?: string;
}) {
  const Heading = level === 2 ? "h2" : "h3";
  return <div className={cx("flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-2 px-5 pb-3 pt-5 sm:px-6", className)}>
    <div className="min-w-0">
      <Heading className="text-[19px] font-semibold leading-7 tracking-[-0.035em] text-foreground" id={id}>{title}</Heading>
      {description && <p className="mt-0.5 text-[13px] leading-5 text-muted-foreground">{description}</p>}
    </div>
    {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
  </div>;
}

export type IconTileTone = "neutral" | "accent" | "success" | "warning" | "danger";

const iconTileTones: Record<IconTileTone, string> = {
  neutral: "border-transparent bg-muted text-secondary-foreground",
  accent: "border-transparent bg-brass-soft text-brass",
  success: "border-transparent bg-success-soft text-success",
  warning: "border-transparent bg-warning-soft text-warning",
  danger: "border-transparent bg-danger-soft text-danger",
};

/** Square icon holder used in list rows and KPI cards. Decorative: hidden from assistive technology. */
export function IconTile({ children, tone = "neutral", size = "md", className }: { children: ReactNode; tone?: IconTileTone; size?: "sm" | "md"; className?: string }) {
  return <span aria-hidden="true" className={cx("grid shrink-0 place-items-center rounded-control border", size === "sm" ? "size-8" : "size-9", iconTileTones[tone], className)}>{children}</span>;
}

/** A row in a card list; rows are separated by hairlines. */
export const panelRowClassName = "flex min-w-0 items-center gap-3 border-t border-border px-5 py-3.5 first:border-t-0 sm:px-6";

/** Text link inside portal content (brass, underlined on hover). */
export const panelLinkClassName = "font-semibold text-brass underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring rounded-sm";
