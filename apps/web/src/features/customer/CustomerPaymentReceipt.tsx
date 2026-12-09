import { useEffect, useRef, useState } from "react";
import { fetchCustomerPaymentReceipt } from "@/features/customer/subscriptionApi";
import { safePaymentError } from "@/features/customer/paymentExperience";

export function CustomerPaymentReceipt({ receiptId, label = "View receipt" }: { receiptId: string; label?: string }) {
  const [open, setOpen] = useState(false);
  const [objectUrl, setObjectUrl] = useState<string>();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const triggerRef = useRef<HTMLButtonElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => { if (open) closeRef.current?.focus(); }, [open]);

  useEffect(() => {
    if (!open) return;
    let active = true;
    let createdUrl: string | undefined;
    setLoading(true);
    setError("");
    void fetchCustomerPaymentReceipt(receiptId).then((blob) => {
      if (!active) return;
      createdUrl = URL.createObjectURL(blob);
      setObjectUrl(createdUrl);
    }).catch((cause: unknown) => {
      if (active) setError(safePaymentError(cause, "The receipt could not be loaded."));
    }).finally(() => { if (active) setLoading(false); });
    return () => {
      active = false;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [open, receiptId]);

  const close = () => {
    setOpen(false);
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    setObjectUrl(undefined);
    triggerRef.current?.focus();
  };

  return <>
    <button ref={triggerRef} className="min-h-10 rounded-full border border-border px-4 text-sm font-semibold text-secondary-foreground hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" onClick={() => setOpen(true)} type="button">{label}</button>
    {open && <div aria-label="Payment receipt" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" onKeyDown={(event) => { if (event.key === "Escape") close(); }} role="dialog" tabIndex={-1}>
      <section className="max-h-[90vh] w-full max-w-3xl overflow-auto rounded-2xl border border-border bg-card p-4 text-card-foreground shadow-2xl sm:p-6">
        <div className="mb-4 flex items-center justify-between gap-3"><h2 className="text-lg font-semibold">Payment receipt</h2><button ref={closeRef} aria-label="Close receipt" className="min-h-10 rounded-full border border-border px-4 text-sm font-semibold text-secondary-foreground hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" onClick={close} type="button">Close</button></div>
        {loading && <p className="text-sm text-muted-foreground" role="status">Loading your protected receipt…</p>}
        {error && <p className="rounded-lg bg-rose-50 p-3 text-sm text-rose-900 dark:bg-rose-950 dark:text-rose-100" role="alert">{error}</p>}
        {objectUrl && <img alt="Uploaded payment receipt" className="mx-auto max-h-[72vh] rounded-lg object-contain" src={objectUrl} />}
      </section>
    </div>}
  </>;
}
