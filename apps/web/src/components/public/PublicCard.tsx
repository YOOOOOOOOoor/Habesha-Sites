import type { HTMLAttributes, ReactNode } from "react";

export interface PublicCardProps extends HTMLAttributes<HTMLDivElement> {
  variant?: "standard" | "template";
  media?: ReactNode;
  mediaClassName?: string;
  interactive?: boolean;
}

export function PublicCard({
  variant = "standard",
  media,
  mediaClassName = "",
  interactive = false,
  className = "",
  children,
  ...props
}: PublicCardProps) {
  const shape = variant === "template" ? "rounded-3xl" : "rounded-2xl";
  const hover = interactive ? "transition duration-200 hover:-translate-y-0.5 hover:shadow-[var(--public-shadow-md)]" : "";

  return (
    <div
      className={`overflow-hidden border border-[var(--public-border)] bg-[var(--public-surface)] shadow-[var(--public-shadow-sm)] ${shape} ${hover} ${className}`}
      {...props}
    >
      {media != null && <div className={`overflow-hidden ${mediaClassName}`}>{media}</div>}
      {children}
    </div>
  );
}
