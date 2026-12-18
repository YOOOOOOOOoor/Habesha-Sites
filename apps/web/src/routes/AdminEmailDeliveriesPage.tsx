import { useEffect, useState } from "react";
import { Link } from "react-router";
import { MailX, ShieldQuestion } from "lucide-react";
import type { CustomerNotification } from "@habesha/contracts";
import { fetchAdminEmailDeliveries } from "@/features/admin/adminApi";
import { BaseSelect } from "@/components/ui/select";
import { buttonClassName } from "@/components/ui/button";
import { cardClassName } from "@/components/ui/card";
import { controlClassName } from "@/components/ui/field";
import { PageHeader } from "@/components/ui/panel";
import type { BadgeTone } from "@/components/ui/badge";
import { AdminEmptyState, AdminFilterChip, AdminPagination, AdminSearchField, AdminStatusBadge, AdminToolbar, adminTableHeadClassName } from "@/components/admin/AdminUI";
import { cx } from "@/lib/cx";

const statuses = ["pending", "processing", "accepted", "failed", "permanently_failed", "suppressed", "uncertain"] as const;
const notificationTypes: CustomerNotification["type"][] = ["team_invitation_received", "team_invitation_accepted", "team_invitation_expired", "team_invitation_revoked", "team_member_role_changed", "team_member_removed", "support_admin_reply", "support_status_changed", "plan_request_decided", "plan_payment_needed", "payment_approved", "payment_rejected", "payment_submitted", "website_published", "publication_approved", "publication_rejected", "trial_granted", "trial_expired", "account_activation", "account_update", "subscription_activated", "subscription_renewed", "subscription_expired", "subscription_grace_started", "subscription_cancellation_scheduled", "subscription_reactivated", "subscription_downgrade_scheduled", "subscription_downgrade_cancelled", "subscription_downgrade_applied", "business_plus_activated", "business_plus_deactivated", "business_plus_reactivated", "subscription_billing_period_changed"];

export function emailDeliveryStatusLabel(status: string) {
  const labels: Record<string, string> = { pending: "Pending", processing: "Processing", accepted: "Accepted by provider · delivery unconfirmed", failed: "Failed", permanently_failed: "Permanently failed", suppressed: "Suppressed", uncertain: "Outcome uncertain" };
  return labels[status] ?? status;
}

const statusTones: Record<string, BadgeTone> = { pending: "neutral", processing: "info", accepted: "info", failed: "warning", permanently_failed: "danger", suppressed: "neutral", uncertain: "warning" };
export function emailDeliveryStatusTone(status: string): BadgeTone { return statusTones[status] ?? "neutral"; }

function timestamp(value: string) { return new Date(value).toLocaleString(); }
const rowGrid = "lg:grid-cols-[minmax(12rem,1.25fr)_minmax(10rem,1fr)_minmax(13rem,1.15fr)_4.5rem_minmax(9.5rem,auto)]";
const toolbarControlClassName = "h-9 min-h-9 py-1.5 pointer-coarse:min-h-11";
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
  const filtered = Boolean(status || q || notificationType || from || to);
  return <div className="space-y-6">
    <PageHeader title="Email delivery" description="Review notification email attempts and investigate uncertain SMTP outcomes. “Accepted” means the provider accepted the message; it does not confirm recipient delivery."/>
    {error && <p className="rounded-control border border-danger/30 bg-danger-soft p-4 text-sm text-danger" role="alert">{error}</p>}
    <section aria-label="Email delivery history" className={cardClassName({ padding: "none", className: "min-w-0 overflow-hidden" })}>
      <AdminToolbar label="Email delivery filters">
        <AdminSearchField label="Search customer" maxLength={100} onChange={value => { setQ(value); setOffset(0); }} placeholder="Customer name or email" value={q}/>
        <div className="w-full sm:w-48"><BaseSelect ariaLabel="Filter by delivery status" className={toolbarControlClassName} onValueChange={value => { setStatus(value); setOffset(0); }} options={[{ value: "", label: "All statuses" }, ...statuses.map(value => ({ value, label: emailDeliveryStatusLabel(value) }))]} value={status}/></div>
        <div className="w-full sm:w-52"><BaseSelect ariaLabel="Filter by notification type" className={cx(toolbarControlClassName, "capitalize")} onValueChange={value => { setNotificationType(value); setOffset(0); }} options={[{ value: "", label: "All types" }, ...notificationTypes.map(value => ({ value, label: value.replaceAll("_", " ") }))]} value={notificationType}/></div>
        <label className="flex items-center gap-1.5 text-[13px] font-semibold text-muted-foreground max-sm:w-full">From<input aria-label="Created from" className={cx(controlClassName, "h-9 min-h-9 w-[9.5rem] font-normal pointer-coarse:min-h-11 max-sm:flex-1")} onChange={event => { setFrom(event.target.value); setOffset(0); }} type="date" value={from}/></label>
        <label className="flex items-center gap-1.5 text-[13px] font-semibold text-muted-foreground max-sm:w-full">Through<input aria-label="Created through" className={cx(controlClassName, "h-9 min-h-9 w-[9.5rem] font-normal pointer-coarse:min-h-11 max-sm:flex-1")} onChange={event => { setTo(event.target.value); setOffset(0); }} type="date" value={to}/></label>
        <AdminFilterChip pressed={status === "uncertain"} onClick={() => { setStatus(status === "uncertain" ? "" : "uncertain"); setOffset(0); }}><ShieldQuestion aria-hidden="true" size={14}/>Uncertain only</AdminFilterChip>
        {filtered && <button className={buttonClassName({ variant: "ghost", size: "sm" })} onClick={resetFilters} type="button">Clear</button>}
        {result && <span className="text-[13px] text-muted-foreground lg:ml-auto">{result.total.toLocaleString()} {result.total === 1 ? "delivery" : "deliveries"}</span>}
      </AdminToolbar>
      {loading && <p className="p-5 text-sm text-muted-foreground" role="status">Loading email deliveries…</p>}
      {!loading && result && <>
        {result.deliveries.length > 0 && <div aria-hidden="true" className={cx(adminTableHeadClassName, "hidden gap-x-4 lg:grid", rowGrid)}><span>Recipient</span><span>Notification</span><span>Status</span><span className="text-right">Attempts</span><span>Created</span></div>}
        <div className="divide-y divide-border">{result.deliveries.map(delivery => <Link className={cx("grid grid-cols-2 gap-x-4 gap-y-2 px-4 py-3.5 transition-colors hover:bg-surface-secondary focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring sm:px-5 lg:items-center", rowGrid)} key={delivery.id} to={`/admin/email-deliveries/${encodeURIComponent(delivery.id)}`}>
          <span className="col-span-2 min-w-0 lg:col-span-1"><strong className="block truncate text-sm font-semibold">{delivery.customer.displayName}</strong><span className="block truncate text-[13px] text-muted-foreground">{delivery.customer.email}</span></span>
          <span className="text-sm capitalize text-secondary-foreground">{delivery.notificationType.replaceAll("_", " ")}</span>
          <span className="min-w-0"><AdminStatusBadge className="whitespace-normal!" tone={emailDeliveryStatusTone(delivery.status)}>{emailDeliveryStatusLabel(delivery.status)}</AdminStatusBadge></span>
          <span className="text-sm tabular-nums text-secondary-foreground lg:text-right">{delivery.attemptCount} <span className="lg:sr-only">{delivery.attemptCount === 1 ? "attempt" : "attempts"}</span></span>
          <time className="text-xs text-muted-foreground" dateTime={delivery.createdAt}>{timestamp(delivery.createdAt)}</time>
          {delivery.safeError && <span className="col-span-2 rounded-control bg-warning-soft px-2.5 py-1.5 text-xs text-warning lg:col-span-5">{delivery.errorCode ? `${delivery.errorCode}: ` : ""}{delivery.safeError}</span>}
        </Link>)}
        {!result.deliveries.length && <AdminEmptyState icon={<MailX size={20}/>} title="No email deliveries match these filters." description={filtered ? "Adjust or clear the filters to see more deliveries." : "Notification emails appear here once the platform sends them."}/>}</div>
        <AdminPagination summary={`Showing ${result.total ? offset + 1 : 0}–${offset + result.deliveries.length} of ${result.total}`} onPrevious={() => setOffset(Math.max(0, offset - 25))} onNext={() => setOffset(offset + 25)} previousDisabled={!offset || loading} nextDisabled={offset + result.deliveries.length >= result.total || loading}/>
      </>}
    </section>
  </div>;
}
