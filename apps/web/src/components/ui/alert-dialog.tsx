import { AlertDialog as AlertDialogPrimitive } from "@base-ui/react/alert-dialog";
import type { ButtonHTMLAttributes, ComponentProps, HTMLAttributes } from "react";
import { buttonClassName } from "@/components/ui/button";

export const AlertDialog = AlertDialogPrimitive.Root;
export const AlertDialogTrigger = AlertDialogPrimitive.Trigger;

export function AlertDialogContent({ className = "", children, ...props }: ComponentProps<typeof AlertDialogPrimitive.Popup>) {
  return <AlertDialogPrimitive.Portal>
    <AlertDialogPrimitive.Backdrop className="fixed inset-0 z-50 bg-black/45" />
    <AlertDialogPrimitive.Viewport className="fixed inset-0 z-50 flex items-end justify-center overflow-y-auto sm:items-center sm:p-4">
      <AlertDialogPrimitive.Popup className={`max-h-[calc(100dvh-1rem)] w-full max-w-lg overflow-y-auto rounded-t-sheet border border-border bg-card p-5 text-card-foreground shadow-overlay outline-none sm:rounded-sheet sm:p-6 ${className}`.trim()} {...props}>{children}</AlertDialogPrimitive.Popup>
    </AlertDialogPrimitive.Viewport>
  </AlertDialogPrimitive.Portal>;
}

export function AlertDialogHeader({ className = "", ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={`flex flex-col gap-2 text-left ${className}`.trim()} {...props} />;
}

export function AlertDialogTitle({ className = "", ...props }: ComponentProps<typeof AlertDialogPrimitive.Title>) {
  return <AlertDialogPrimitive.Title className={`text-lg font-bold tracking-[-0.01em] ${className}`.trim()} {...props} />;
}

export function AlertDialogDescription({ className = "", ...props }: ComponentProps<typeof AlertDialogPrimitive.Description>) {
  return <AlertDialogPrimitive.Description className={`text-sm leading-6 text-muted-foreground ${className}`.trim()} {...props} />;
}

export function AlertDialogFooter({ className = "", ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={`mt-6 flex flex-col-reverse gap-2 border-t border-border pt-5 sm:flex-row sm:justify-end ${className}`.trim()} {...props} />;
}

export function AlertDialogCancel({ className = "", ...props }: ComponentProps<typeof AlertDialogPrimitive.Close>) {
  return <AlertDialogPrimitive.Close className={buttonClassName({ variant: "secondary", className: `min-h-10 pointer-coarse:min-h-11 ${className}`.trim() })} {...props} />;
}

export function AlertDialogAction({ className = "", ...props }: ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type="button" className={buttonClassName({ variant: "destructive", className: `min-h-10 pointer-coarse:min-h-11 ${className}`.trim() })} {...props} />;
}
