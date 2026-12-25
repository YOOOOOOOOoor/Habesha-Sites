import type { InputHTMLAttributes, LabelHTMLAttributes, PropsWithChildren, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from "react";
import { cx } from "@/lib/cx";

/** The shared text-control look: 3.3:1 border, blue focus ring, 16px text on phones. */
export const controlClassName = "w-full min-w-0 rounded-control border border-input bg-card px-3.5 text-sm text-foreground placeholder:text-muted-foreground transition-colors hover:border-secondary-foreground focus-visible:border-ring focus-visible:outline-3 focus-visible:outline-offset-0 focus-visible:outline-ring/25 disabled:cursor-not-allowed disabled:opacity-60 aria-[invalid=true]:border-danger max-sm:text-base";

export function TextInput({ className, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return <input className={cx(controlClassName, "min-h-10", className)} {...props} />;
}

export function NativeSelect({ className, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select className={cx(controlClassName, "min-h-10", className)} {...props} />;
}

export function TextArea({ className, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={cx(controlClassName, "min-h-24 py-2 leading-6", className)} {...props} />;
}

export const labelClassName = "text-sm font-medium text-foreground";
/** Small secondary text: 12px is the smallest size used anywhere in the interface. */
export const hintClassName = "text-xs leading-5 text-muted-foreground";

export function FieldLabel({ className, ...props }: LabelHTMLAttributes<HTMLLabelElement>) {
  return <label className={cx(labelClassName, className)} {...props} />;
}

/** A labelled control with optional hint and error, stacked with consistent spacing. */
export function Field({ label, htmlFor, hint, error, children, className }: PropsWithChildren<{ label: ReactNode; htmlFor?: string; hint?: ReactNode; error?: ReactNode; className?: string }>) {
  return <div className={cx("grid gap-1.5", className)}>
    <FieldLabel htmlFor={htmlFor}>{label}</FieldLabel>
    {children}
    {hint && !error && <p className={hintClassName}>{hint}</p>}
    {error && <p className="text-xs leading-5 font-medium text-danger" role="alert">{error}</p>}
  </div>;
}
