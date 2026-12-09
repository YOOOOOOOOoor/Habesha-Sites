import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { Link } from "react-router";
import type { DashboardPaymentNotice } from "@/features/customer/paymentExperience";

const dismissalStorageKey = (customerId: string) => `habesha-customer-dismissed-payment-notices:${customerId}`;
type DismissedNotices = { customerId?: string; keys: Set<string> };

const tones = {
  amber: "border-amber-200 bg-amber-50 text-amber-950",
  terracotta: "border-primary/20 bg-primary/10 text-foreground",
  rose: "border-rose-200 bg-rose-50 text-rose-950",
  blue: "border-sky-200 bg-sky-50 text-sky-950",
} as const;

export function CustomerPaymentNotices({ notices, customerId }: { notices: DashboardPaymentNotice[]; customerId?: string }) {
  const [dismissed, setDismissed] = useState<DismissedNotices>({ keys: new Set() });

  useEffect(() => {
    if (!customerId) {
      setDismissed({ keys: new Set() });
      return;
    }
    let keys = new Set<string>();
    try {
      const stored: unknown = JSON.parse(localStorage.getItem(dismissalStorageKey(customerId)) ?? "[]");
      if (Array.isArray(stored)) keys = new Set(stored.filter((key): key is string => typeof key === "string"));
    } catch { /* Dismissals are a convenience and may be unavailable or malformed. */ }
    setDismissed({ customerId, keys });
  }, [customerId]);

  const dismiss = (key: string) => {
    const keys = new Set(dismissed.customerId === customerId ? dismissed.keys : []);
    keys.add(key);
    setDismissed({ customerId, keys });
    if (customerId) {
      try { localStorage.setItem(dismissalStorageKey(customerId), JSON.stringify([...keys])); }
      catch { /* Keep the notice dismissed for this page view if storage is unavailable. */ }
    }
  };

  const visibleNotices = notices.filter((notice) => dismissed.customerId !== customerId || !dismissed.keys.has(notice.key));
  if (visibleNotices.length === 0) return null;
  return <section aria-label="Plan and payment updates" className="mt-6 grid gap-3">{visibleNotices.map((notice) => <article className={`grid items-center gap-3 rounded-2xl border p-4 ${notice.dismissible ? "grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-3 sm:grid-cols-[minmax(0,1fr)_auto_auto]" : "grid-cols-1 sm:grid-cols-[minmax(0,1fr)_auto]"} ${tones[notice.tone]}`} key={notice.key}>
    <div className="min-w-0"><h2 className="font-semibold">{notice.title}</h2><p className="mt-1 text-sm leading-6">{notice.message}</p></div>
    <Link className={`inline-flex min-h-10 shrink-0 items-center justify-center rounded-full border border-current px-4 text-sm font-semibold hover:bg-background/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${notice.dismissible ? "col-start-1 row-start-2 sm:col-start-2 sm:row-start-1" : "sm:col-start-2 sm:row-start-1"}`} to="/customer/subscription">Review plan &amp; payments</Link>
    {notice.dismissible && <button aria-label={`Dismiss notification: ${notice.title}`} className="col-start-2 row-start-1 inline-flex size-8 items-center justify-center self-center rounded-lg text-current/70 transition hover:bg-background/60 hover:text-current focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:col-start-3" onClick={() => dismiss(notice.key)} title="Dismiss notification" type="button"><X aria-hidden="true" size={16}/></button>}
  </article>)}</section>;
}
