import { AlertDialog as AlertDialogPrimitive } from "@base-ui/react/alert-dialog";
import type { ButtonHTMLAttributes, ComponentProps, HTMLAttributes } from "react";

export const AlertDialog = AlertDialogPrimitive.Root;
export const AlertDialogTrigger = AlertDialogPrimitive.Trigger;

export function AlertDialogContent({ className = "", children, ...props }: ComponentProps<typeof AlertDialogPrimitive.Popup>) {
  return <AlertDialogPrimitive.Portal>
    <AlertDialogPrimitive.Backdrop className="fixed inset-0 z-50 bg-black/50" />
    <AlertDialogPrimitive.Viewport className="fixed inset-0 z-50 grid place-items-center overflow-y-auto p-4">
      <AlertDialogPrimitive.Popup className={`w-full max-w-lg rounded-xl border border-border bg-card p-6 text-card-foreground shadow-xl outline-none ${className}`.trim()} {...props}>{children}</AlertDialogPrimitive.Popup>
    </AlertDialogPrimitive.Viewport>
  </AlertDialogPrimitive.Portal>;
}

export function AlertDialogHeader({ className = "", ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={`flex flex-col gap-2 text-left ${className}`.trim()} {...props} />;
}

export function AlertDialogTitle({ className = "", ...props }: ComponentProps<typeof AlertDialogPrimitive.Title>) {
  return <AlertDialogPrimitive.Title className={`text-lg font-semibold tracking-tight ${className}`.trim()} {...props} />;
}

export function AlertDialogDescription({ className = "", ...props }: ComponentProps<typeof AlertDialogPrimitive.Description>) {
  return <AlertDialogPrimitive.Description className={`text-sm leading-6 text-muted-foreground ${className}`.trim()} {...props} />;
}

export function AlertDialogFooter({ className = "", ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={`mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end ${className}`.trim()} {...props} />;
}

export function AlertDialogCancel({ className = "", ...props }: ComponentProps<typeof AlertDialogPrimitive.Close>) {
  return <AlertDialogPrimitive.Close className={`inline-flex min-h-11 items-center justify-center rounded-lg border border-border bg-card px-4 text-sm font-semibold text-foreground transition-colors hover:bg-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-60 ${className}`.trim()} {...props} />;
}

export function AlertDialogAction({ className = "", ...props }: ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type="button" className={`inline-flex min-h-11 items-center justify-center rounded-lg border border-destructive/40 bg-background px-4 text-sm font-semibold text-destructive shadow-sm transition-colors hover:bg-destructive/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-60 dark:border-destructive dark:bg-destructive dark:text-destructive-foreground dark:hover:bg-destructive/90 ${className}`.trim()} {...props} />;
}
