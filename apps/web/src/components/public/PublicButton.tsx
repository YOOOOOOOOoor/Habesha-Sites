import type { ButtonHTMLAttributes, ReactNode } from "react";

export type PublicButtonVariant = "primary" | "secondary" | "outline" | "ghost";
export type PublicButtonSize = "sm" | "md" | "lg";

export interface PublicButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: PublicButtonVariant;
  size?: PublicButtonSize;
  leadingIcon?: ReactNode;
  trailingIcon?: ReactNode;
  fullWidthOnMobile?: boolean;
}

const variantClasses: Record<PublicButtonVariant, string> = {
  primary: "border-transparent bg-[var(--public-primary)] text-primary-foreground hover:bg-[var(--public-primary-hover)]",
  secondary: "border-transparent bg-[var(--public-accent-soft)] text-[var(--public-text)] hover:bg-[var(--public-accent)]",
  outline: "border-[var(--public-border)] bg-[var(--public-surface)] text-[var(--public-text)] hover:border-[var(--public-primary)] hover:text-[var(--public-primary)]",
  ghost: "border-transparent bg-transparent text-[var(--public-text)] hover:bg-[var(--public-secondary-surface)]",
};

const sizeClasses: Record<PublicButtonSize, string> = {
  sm: "min-h-9 gap-2 rounded-lg px-3.5 text-sm",
  md: "min-h-11 gap-2 rounded-xl px-5 text-sm sm:text-base",
  lg: "min-h-12 gap-2.5 rounded-full px-6 text-base sm:min-h-14 sm:px-7",
};

export function PublicButton({
  variant = "primary",
  size = "md",
  leadingIcon,
  trailingIcon,
  fullWidthOnMobile = false,
  className = "",
  type = "button",
  children,
  ...props
}: PublicButtonProps) {
  const mobileWidth = fullWidthOnMobile ? "w-full sm:w-auto" : "w-auto";
  return (
    <button
      className={`inline-flex ${mobileWidth} items-center justify-center border font-medium transition duration-150 ease-out hover:-translate-y-px active:translate-y-0 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--public-focus-ring)] disabled:pointer-events-none disabled:opacity-50 ${sizeClasses[size]} ${variantClasses[variant]} ${className}`}
      type={type}
      {...props}
    >
      {leadingIcon && <span aria-hidden="true" className="inline-flex shrink-0">{leadingIcon}</span>}
      {children}
      {trailingIcon && <span aria-hidden="true" className="inline-flex shrink-0">{trailingIcon}</span>}
    </button>
  );
}
