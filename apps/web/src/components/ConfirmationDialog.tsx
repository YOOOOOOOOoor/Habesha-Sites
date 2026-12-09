import { useEffect, useId, useRef, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";

export interface ConfirmationDialogProps {
  title: string;
  description: string;
  confirmLabel: string;
  cancelLabel?: string;
  busy?: boolean;
  error?: string;
  visualVariant?: "default" | "customer";
  confirmTone?: "primary" | "destructive";
  onCancel: () => void;
  onConfirm: () => void;
}

/** A focused, keyboard-accessible confirmation dialog styled with dashboard tokens. */
export function ConfirmationDialog({ title, description, confirmLabel, cancelLabel = "Cancel", busy = false, error, visualVariant = "default", confirmTone = "primary", onCancel, onConfirm }: ConfirmationDialogProps) {
  const titleId = useId();
  const descriptionId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : undefined;
    cancelRef.current?.focus();
    return () => {
      if (previouslyFocused?.isConnected) previouslyFocused.focus();
    };
  }, []);

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      if (!busy) onCancel();
      return;
    }
    if (event.key !== "Tab") return;
    const buttons = dialogRef.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)");
    if (!buttons?.length) return;
    const first = buttons[0]!;
    const last = buttons[buttons.length - 1]!;
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  const dialog = <div className={`confirmation-dialog-backdrop${visualVariant === "customer" ? " customer-confirmation-dialog-backdrop" : ""}`} onClick={(event) => { if (event.target === event.currentTarget && !busy) onCancel(); }}>
    <div aria-labelledby={titleId} aria-describedby={descriptionId} aria-modal="true" aria-busy={busy} className={`confirmation-dialog-surface${visualVariant === "customer" ? " customer-confirmation-dialog-surface" : ""}`} onKeyDown={handleKeyDown} ref={dialogRef} role="alertdialog" tabIndex={-1}>
      <h2 className="text-lg font-semibold tracking-tight" id={titleId}>{title}</h2>
      <p className="mt-2 text-sm leading-6 text-muted-foreground" id={descriptionId}>{description}</p>
      {error && <p className="mt-4 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm leading-5 text-rose-900" role="alert">{error}</p>}
      <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <button className="inline-flex min-h-11 items-center justify-center rounded-lg border border-border bg-card px-4 text-sm font-semibold text-foreground transition-colors hover:bg-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-60" disabled={busy} onClick={onCancel} ref={cancelRef} type="button">{cancelLabel}</button>
        <button className={`inline-flex min-h-11 items-center justify-center rounded-lg px-4 text-sm font-semibold shadow-sm transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-60 ${confirmTone === "destructive" ? "border border-rose-300 bg-rose-50 text-rose-800 hover:bg-rose-100 dark:border-rose-900 dark:bg-rose-950 dark:text-rose-200 dark:hover:bg-rose-900" : "bg-primary text-primary-foreground hover:bg-primary/90"}`} disabled={busy} onClick={onConfirm} type="button">{busy ? "Publishing…" : confirmLabel}</button>
      </div>
    </div>
  </div>;
  // The editor workspace has overflow clipping and a preview iframe. Portaling
  // the modal to body keeps the overlay and opaque dialog above both layers.
  return typeof document === "undefined" ? dialog : createPortal(dialog, document.body);
}
