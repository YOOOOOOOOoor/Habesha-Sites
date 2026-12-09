import { useEffect, useState } from "react";
import { Link } from "react-router";
import type { CustomerNotification } from "@habesha/contracts";
import { fetchAdminEmailDeliveries } from "@/features/admin/adminApi";
import { BaseSelect } from "@/components/ui/select";

const statuses = ["pending", "processing", "accepted", "failed", "permanently_failed", "suppressed", "uncertain"] as const;
const notificationTypes: CustomerNotification["type"][] = ["team_invitation_received", "team_invitation_accepted", "team_invitation_expired", "team_invitation_revoked", "team_member_role_changed", "team_member_removed", "support_admin_reply", "support_status_changed", "plan_request_decided", "plan_payment_needed", "payment_approved", "payment_rejected", "payment_submitted", "website_published", "publication_approved", "publication_rejected", "trial_granted", "trial_expired", "account_activation", "account_update", "subscription_activated", "subscription_renewed", "subscription_expired", "subscription_grace_started", "subscription_cancellation_scheduled", "subscription_reactivated", "subscription_downgrade_scheduled", "subscription_downgrade_cancelled", "subscription_downgrade_applied", "business_plus_activated", "business_plus_deactivated", "business_plus_reactivated", "subscription_billing_period_changed"];

export function emailDeliveryStatusLabel(status: string) {
  const labels: Record<string, string> = { pending: "Pending", processing: "Processing", accepted: "Accepted by provider · delivery unconfirmed", failed: "Failed", permanently_failed: "Permanently failed", suppressed: "Suppressed", uncertain: "Outcome uncertain" };
  return labels[status] ?? status;
}

function timestamp(value: string) { return new Date(value).toLocaleString(); }
function utcStart(value: string) { return value ? new Date(`${value}T00:00:00.000Z`).toISOString() : undefined; }
function utcEnd(value: string) { return value ? new Date(`${value}T23:59:59.999Z`).toISOString() : undefined; }

export function AdminEmailDeliveriesPage() {
  const [status, setStatus] = useState("");
  const [q, setQ] = useState("");
  const [notificationType, setNotificationType] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [offset, setOffset] = useState(0);
  const [result, setResult] = useState<Awaited<ReturnType<typeof fetchAdminEmailDeliveries>>>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>();

  useEffect(() => {
    let live = true;
    setLoading(true); setError(undefined);
    void fetchAdminEmailDeliveries({ status: status || undefined, q: q.trim() || undefined, notificationType: notificationType || undefined, from: utcStart(from), to: utcEnd(to), limit: 25, offset })
      .then(value => { if (live) setResult(value); })
      .catch(() => { if (live) setError("Email delivery history could not be loaded. Retry or adjust the filters."); })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [status, q, notificationType, from, to, offset]);

  const resetFilters = () => { setStatus(""); setQ(""); setNotificationType(""); setFrom(""); setTo(""); setOffset(0); };
  return <div className="space-y-5">
    <header><p className="text-sm text-primary">System</p><h1 className="text-3xl font-semibold">Email delivery</h1><p className="mt-1 max-w-3xl text-sm text-muted-foreground">Review notification email attempts and investigate uncertain SMTP outcomes. “Accepted” means the provider accepted the message; it does not confirm recipient delivery.</p></header>
    <section aria-label="Email delivery filters" className="grid gap-3 rounded-2xl border border-border bg-card p-4 sm:grid-cols-2 xl:grid-cols-6">
      <label className="grid gap-1 text-sm">Customer search<input aria-label="Search customer" className="min-h-10 rounded-lg border border-border bg-background px-3" maxLength={100} onChange={event => { setQ(event.target.value); setOffset(0); }} placeholder="Name or email" value={q}/></label>
      <label className="grid gap-1 text-sm">Status<BaseSelect ariaLabel="Filter by delivery status" onValueChange={value => { setStatus(value); setOffset(0); }} options={[{ value: "", label: "All statuses" }, ...statuses.map(value => ({ value, label: emailDeliveryStatusLabel(value) }))]} value={status}/></label>
      <label className="grid gap-1 text-sm">Notification type<BaseSelect ariaLabel="Filter by notification type" onValueChange={value => { setNotificationType(value); setOffset(0); }} options={[{ value: "", label: "All types" }, ...notificationTypes.map(value => ({ value, label: value.replaceAll("_", " ") }))]} value={notificationType}/></label>
      <label className="grid gap-1 text-sm">Created from<input aria-label="Created from" className="min-h-10 rounded-lg border border-border bg-background px-3" onChange={event => { setFrom(event.target.value); setOffset(0); }} type="date" value={from}/></label>
      <label className="grid gap-1 text-sm">Created through<input aria-label="Created through" className="min-h-10 rounded-lg border border-border bg-background px-3" onChange={event => { setTo(event.target.value); setOffset(0); }} type="date" value={to}/></label>
      <div className="flex items-end gap-2"><button className="min-h-10 rounded-lg border border-border px-3 text-sm hover:bg-muted" onClick={() => { setStatus("uncertain"); setOffset(0); }} type="button">Uncertain only</button><button className="min-h-10 rounded-lg border border-border px-3 text-sm hover:bg-muted" onClick={resetFilters} type="button">Clear</button></div>
    </section>
    {error && <p className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900" role="alert">{error}</p>}
    <section aria-label="Email delivery history" className="overflow-hidden rounded-2xl border border-border bg-card">
      {loading && <p className="p-5 text-sm text-muted-foreground" role="status">Loading email deliveries…</p>}
      {!loading && result && <>
        <div className="divide-y divide-border">{result.deliveries.map(delivery => <Link className="grid gap-3 p-4 transition hover:bg-muted/50 sm:grid-cols-[minmax(12rem,1.2fr)_minmax(9rem,1fr)_minmax(12rem,1fr)_auto] sm:items-center sm:px-5" key={delivery.id} to={`/admin/email-deliveries/${encodeURIComponent(delivery.id)}`}>
          <span className="min-w-0"><strong className="block truncate">{delivery.customer.displayName}</strong><span className="block truncate text-sm text-muted-foreground">{delivery.customer.email}</span></span>
          <span className="text-sm capitalize">{delivery.notificationType.replaceAll("_", " ")}</span>
          <span><strong className="block text-sm">{emailDeliveryStatusLabel(delivery.status)}</strong><span className="text-xs text-muted-foreground">{delivery.attemptCount} {delivery.attemptCount === 1 ? "attempt" : "attempts"}</span></span>
          <time className="text-xs text-muted-foreground">{timestamp(delivery.createdAt)}</time>
          {delivery.safeError && <span className="text-xs text-amber-800 sm:col-span-4">{delivery.errorCode ? `${delivery.errorCode}: ` : ""}{delivery.safeError}</span>}
        </Link>)}
        {!result.deliveries.length && <p className="p-8 text-center text-sm text-muted-foreground">No email deliveries match these filters.</p>}</div>
        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-border p-4 text-sm"><span>Showing {result.total ? offset + 1 : 0}–{offset + result.deliveries.length} of {result.total}</span><div className="flex gap-2"><button className="rounded-lg border border-border px-3 py-2 disabled:opacity-40" disabled={!offset || loading} onClick={() => setOffset(Math.max(0, offset - 25))} type="button">Previous</button><button className="rounded-lg border border-border px-3 py-2 disabled:opacity-40" disabled={offset + result.deliveries.length >= result.total || loading} onClick={() => setOffset(offset + 25)} type="button">Next</button></div></footer>
      </>}
    </section>
  </div>;
}
