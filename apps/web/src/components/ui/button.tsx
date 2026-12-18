import type { ButtonHTMLAttributes } from "react";
import { cx } from "@/lib/cx";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "destructive";
export type ButtonSize = "sm" | "md" | "lg";

const base = "inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-control border font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-55 [&_svg]:shrink-0";

const variants: Record<ButtonVariant, string> = {
  primary: "border-primary bg-primary text-primary-foreground hover:border-primary-hover hover:bg-primary-hover",
  secondary: "border-border-strong bg-card text-foreground shadow-raised hover:border-faint-foreground hover:bg-surface-secondary",
  ghost: "border-transparent bg-transparent text-secondary-foreground hover:bg-muted hover:text-foreground",
  destructive: "border-danger/30 bg-card text-danger hover:border-danger/60 hover:bg-danger-soft",
};

// Touch screens get at least a 44px target.
const sizes: Record<ButtonSize, string> = {
  sm: "min-h-8 px-3 text-[13px] pointer-coarse:min-h-11",
  md: "min-h-9 px-3.5 text-sm pointer-coarse:min-h-11",
  lg: "min-h-11 px-5 text-sm",
};

/** Class names for anything that should look like a button, such as a router Link. */
export function buttonClassName({ variant = "primary", size = "md", className }: { variant?: ButtonVariant; size?: ButtonSize; className?: string } = {}): string {
  return cx(base, variants[variant], sizes[size], className);
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
}

export function Button({ variant, size, className, type = "button", ...props }: ButtonProps) {
  return <button className={buttonClassName({ variant, size, className })} type={type} {...props} />;
}
