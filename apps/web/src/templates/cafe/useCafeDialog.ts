import { useCallback, useEffect, useRef, useState } from "react";

const focusableSelector = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Behaviour for a native modal `<dialog>` used by the café templates (menu photo cards, the
 * condensed bar's navigation sheet). `showModal()` makes the rest of the page inert; on top of
 * that, Tab and Shift+Tab loop inside the dialog, Escape and a click on the backdrop close it,
 * the page behind stops scrolling, and focus returns to the control that opened it.
 * Nothing runs during server rendering: the dialog markup stays closed until a click opens it.
 */
export function useCafeDialog<T>() {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const triggerRef = useRef<HTMLElement | null>(null);
  const restoreOverflow = useRef<string | null>(null);
  const [value, setValue] = useState<T | null>(null);

  const unlock = useCallback(() => {
    const html = dialogRef.current?.ownerDocument.documentElement;
    if (html && restoreOverflow.current !== null) html.style.overflow = restoreOverflow.current;
    restoreOverflow.current = null;
  }, []);

  const close = useCallback(() => {
    const dialog = dialogRef.current;
    if (dialog?.open) dialog.close();
  }, []);

  const open = useCallback((next: T, trigger?: HTMLElement | null) => {
    triggerRef.current = trigger ?? null;
    setValue(next);
    const dialog = dialogRef.current;
    if (!dialog || dialog.open) return;
    const html = dialog.ownerDocument.documentElement;
    if (restoreOverflow.current === null) {
      restoreOverflow.current = html.style.overflow;
      html.style.overflow = "hidden";
    }
    if (typeof dialog.showModal === "function") dialog.showModal();
    else dialog.setAttribute("open", "");
  }, []);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const onClose = () => {
      unlock();
      const trigger = triggerRef.current;
      triggerRef.current = null;
      if (trigger?.isConnected) trigger.focus();
    };
    const onCancel = (event: Event) => { event.preventDefault(); close(); };
    const onClick = (event: MouseEvent) => { if (event.target === dialog) close(); };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Tab") return;
      const items = Array.from(dialog.querySelectorAll<HTMLElement>(focusableSelector)).filter((item) => item.getClientRects().length > 0);
      if (!items.length) { event.preventDefault(); return; }
      const first = items[0]!;
      const last = items[items.length - 1]!;
      const active = dialog.ownerDocument.activeElement;
      if (event.shiftKey && (active === first || !dialog.contains(active))) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && (active === last || !dialog.contains(active))) { event.preventDefault(); first.focus(); }
    };
    dialog.addEventListener("close", onClose);
    dialog.addEventListener("cancel", onCancel);
    dialog.addEventListener("click", onClick);
    dialog.addEventListener("keydown", onKeyDown);
    return () => {
      dialog.removeEventListener("close", onClose);
      dialog.removeEventListener("cancel", onCancel);
      dialog.removeEventListener("click", onClick);
      dialog.removeEventListener("keydown", onKeyDown);
      unlock();
    };
  }, [close, unlock]);

  return { dialogRef, value, open, close };
}
