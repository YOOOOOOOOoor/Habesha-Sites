import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router";
import type { AdminEmailDeliveryDetailSchema } from "@habesha/contracts";
import { fetchAdminEmailDelivery, reconcileAdminEmailDelivery, requestAdminEmailDeliveryResend } from "@/features/admin/adminApi";
import { ApiError } from "@/lib/apiClient";
import { emailDeliveryStatusLabel, emailDeliveryStatusTone } from "./AdminEmailDeliveriesPage";
import { AdminStatusBadge } from "@/components/admin/AdminUI";
import { PageHeader } from "@/components/ui/panel";
import { buttonClassName } from "@/components/ui/button";
import { controlClassName } from "@/components/ui/field";
import { cx } from "@/lib/cx";

type Delivery = typeof AdminEmailDeliveryDetailSchema extends { _output: infer T } ? T : never;
const timestamp = (value: string | null) => value ? new Date(value).toLocaleString() : "Not recorded";

export function AdminEmailDeliveryDetailPage() {
  const { deliveryId = "" } = useParams();
  const [delivery, setDelivery] = useState<Delivery>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>();
  const [message, setMessage] = useState<string>();
  const [decision, setDecision] = useState<"confirmed_accepted" | "confirmed_not_accepted" | "left_uncertain">("left_uncertain");
  const [reason, setReason] = useState("");
  const [evidenceReference, setEvidenceReference] = useState("");
  const [resendReason, setResendReason] = useState("");
  const [duplicateRiskAcknowledged, setDuplicateRiskAcknowledged] = useState(false);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true); setError(undefined);
    try { setDelivery(await fetchAdminEmailDelivery(deliveryId)); }
    catch { setError("Delivery details could not be loaded. Retry or return to the email delivery list."); }
    finally { setLoading(false); }
  }, [deliveryId]);
  useEffect(() => { void load(); }, [load]);

  const reconcile = async (event: React.FormEvent) => {
    event.preventDefault(); setSaving(true); setError(undefined); setMessage(undefined);
    try {
      await reconcileAdminEmailDelivery(deliveryId, { decision, reason, ...(decision === "left_uncertain" ? {} : { evidenceReference }) });
      setMessage(decision === "left_uncertain" ? "The delivery remains uncertain. Your review was recorded." : decision === "confirmed_accepted" ? "External evidence was recorded. Status is Accepted by provider; recipient delivery is not confirmed." : "External evidence was recorded. The delivery is marked Failed; its uncertain attempt history remains available.");
      setReason(""); setEvidenceReference(""); await load();
    } catch (cause) { setError(cause instanceof ApiError ? cause.message : "Reconciliation could not be saved. Retry after refreshing the delivery."); }
    finally { setSaving(false); }
  };

  const resend = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!duplicateRiskAcknowledged || !window.confirm("The original message may already have been accepted. Queueing a resend can send a duplicate. Continue?")) return;
    setSaving(true); setError(undefined); setMessage(undefined);
    try {
      await requestAdminEmailDeliveryResend(deliveryId, { reason: resendReason, acknowledgeDuplicateRisk: true });
      setMessage("A separate resend operation was queued. The original delivery remains uncertain and its history is preserved.");
      setResendReason(""); setDuplicateRiskAcknowledged(false); await load();
    } catch (cause) { setError(cause instanceof ApiError ? cause.message : "The resend could not be queued. Refresh before trying again."); }
    finally { setSaving(false); }
  };

  if (loading && !delivery) return <p className="p-5 text-sm text-muted-foreground" role="status">Loading delivery details…</p>;
  if (!delivery) return <div className="space-y-4"><Link className="text-sm font-semibold text-brass underline underline-offset-2" to="/admin/email-deliveries">Back to email delivery</Link><p className="rounded-control border border-danger/30 bg-danger-soft p-4 text-sm text-danger" role="alert">{error ?? "Delivery not found."}</p><button className={buttonClassName({ variant: "secondary", size: "sm" })} onClick={() => void load()} type="button">Retry</button></div>;

  const canReconcile = delivery.resendOfDeliveryId === null && delivery.status === "uncertain";
  return <div className="space-y-6">
    <div><Link className="inline-flex items-center text-[13px] font-semibold text-muted-foreground hover:text-foreground" to="/admin/email-deliveries">← Email delivery history</Link>
    <PageHeader className="mt-3" title="Email delivery details" description="A provider acceptance is not proof that the recipient received the message." actions={<AdminStatusBadge tone={emailDeliveryStatusTone(delivery.status)}>{emailDeliveryStatusLabel(delivery.status)}</AdminStatusBadge>}/></div>
    {error && <p className="rounded-control border border-danger/30 bg-danger-soft p-4 text-sm text-danger" role="alert">{error}</p>}
    {message && <p className="rounded-control border border-success/30 bg-success-soft p-4 text-sm text-success" role="status">{message}</p>}
    <section className="grid gap-5 rounded-card border border-border bg-card shadow-raised p-5 sm:grid-cols-2 sm:p-6">
      <div><h2 className="text-[15px] font-semibold">Delivery</h2><dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm"><dt className="text-muted-foreground">Status</dt><dd className="font-medium">{emailDeliveryStatusLabel(delivery.status)}</dd><dt className="text-muted-foreground">Notification</dt><dd className="capitalize">{delivery.notificationType.replaceAll("_", " ")}</dd><dt className="text-muted-foreground">Created</dt><dd>{timestamp(delivery.createdAt)}</dd><dt className="text-muted-foreground">Last attempt</dt><dd>{timestamp(delivery.lastAttemptAt)}</dd><dt className="text-muted-foreground">Attempts</dt><dd>{delivery.attemptCount}</dd><dt className="text-muted-foreground">Provider message ID</dt><dd className="break-all font-mono text-xs">{delivery.providerMessageId ?? "Not available"}</dd>{delivery.safeError && <><dt className="text-muted-foreground">Last provider outcome</dt><dd>{delivery.errorCode ? `${delivery.errorCode}: ` : ""}{delivery.safeError}</dd></>}</dl></div>
      <div><h2 className="text-[15px] font-semibold">Customer</h2><p className="mt-3 font-medium">{delivery.customer.displayName}</p><p className="text-sm text-muted-foreground">{delivery.customer.email}</p><p className="mt-4 text-sm text-muted-foreground">Notification content is not displayed here. Delivery status reflects provider and administrator evidence only.</p>{delivery.resendOfDeliveryId && <p className="mt-4 text-sm">Resend of <Link className="font-semibold text-brass underline underline-offset-2" to={`/admin/email-deliveries/${encodeURIComponent(delivery.resendOfDeliveryId)}`}>{delivery.resendOfDeliveryId}</Link></p>}</div>
    </section>

    {canReconcile && <section className="grid gap-5 lg:grid-cols-2">
      <form className="space-y-3 rounded-card border border-border bg-card shadow-raised p-5 sm:p-6" onSubmit={event => void reconcile(event)}>
        <div><h2 className="text-[15px] font-semibold">Record reconciliation</h2><p className="mt-1 text-sm text-muted-foreground">Use external SMTP/provider evidence. Do not mark a message delivered based only on SMTP acceptance.</p></div>
        <label className="grid gap-1.5 text-sm font-medium">Outcome<select className={cx(controlClassName, "min-h-10 font-normal pointer-coarse:min-h-11")} onChange={event => setDecision(event.target.value as typeof decision)} value={decision}><option value="left_uncertain">Still unknown — keep uncertain</option><option value="confirmed_accepted">Confirmed accepted by SMTP/provider</option><option value="confirmed_not_accepted">Confirmed not accepted</option></select></label>
        <label className="grid gap-1.5 text-sm font-medium">Reason<textarea className={cx(controlClassName, "min-h-20 py-2.5 font-normal leading-6")} maxLength={500} onChange={event => setReason(event.target.value)} required value={reason}/></label>
        {decision !== "left_uncertain" && <label className="grid gap-1.5 text-sm font-medium">External evidence reference<input className={cx(controlClassName, "min-h-10 font-normal pointer-coarse:min-h-11")} maxLength={200} onChange={event => setEvidenceReference(event.target.value)} pattern="[A-Za-z0-9][A-Za-z0-9._:/#-]*" required value={evidenceReference}/><span className="text-xs text-muted-foreground">Enter a ticket or provider-log reference, not credentials or message content.</span></label>}
        <button className={buttonClassName({})} disabled={saving} type="submit">{saving ? "Saving…" : "Record outcome"}</button>
      </form>
      <form className="space-y-3 rounded-card border border-warning/30 bg-warning-soft p-5 sm:p-6" onSubmit={event => void resend(event)}>
        <div><h2 className="text-[15px] font-semibold text-warning">Request a separate resend</h2><p className="mt-1 text-sm text-warning">The original message may already have been accepted. A resend can create a duplicate email. The original remains uncertain; this action creates a new linked delivery operation.</p></div>
        <label className="grid gap-1.5 text-sm font-medium">Reason<textarea className={cx(controlClassName, "min-h-20 py-2.5 font-normal leading-6")} maxLength={500} onChange={event => setResendReason(event.target.value)} required value={resendReason}/></label>
        <label className="flex items-start gap-2 text-sm text-warning"><input checked={duplicateRiskAcknowledged} onChange={event => setDuplicateRiskAcknowledged(event.target.checked)} required type="checkbox"/><span>I understand the original may already have been accepted and this resend may deliver a duplicate.</span></label>
        <button className={buttonClassName({ variant: "secondary", className: "text-warning" })} disabled={saving || !duplicateRiskAcknowledged} type="submit">{saving ? "Queueing…" : "Queue resend"}</button>
      </form>
    </section>}

    <section className="overflow-hidden rounded-card border border-border bg-card shadow-raised"><div className="border-b border-border px-4 py-3.5 sm:px-5"><h2 className="text-[15px] font-semibold">Attempt history</h2><p className="mt-1 text-sm text-muted-foreground">Attempts are immutable. The uncertain attempt remains visible after reconciliation.</p></div>{delivery.attempts.length ? <div className="divide-y divide-border">{delivery.attempts.map(attempt => <article className="grid gap-2 px-4 py-3.5 sm:grid-cols-[6rem_1fr_1fr] sm:px-5" key={attempt.id}><strong className="text-sm">Attempt {attempt.attemptNumber}</strong><div className="text-sm"><p className="capitalize">{attempt.status.replaceAll("_", " ")}</p><p className="text-xs text-muted-foreground">Claimed {timestamp(attempt.claimedAt)} · send started {timestamp(attempt.sendStartedAt)} · finished {timestamp(attempt.finishedAt)}</p></div><div className="text-xs text-muted-foreground">{attempt.providerMessageId && <p className="break-all font-mono">Provider ID: {attempt.providerMessageId}</p>}{attempt.safeError && <p>{attempt.errorCode ? `${attempt.errorCode}: ` : ""}{attempt.safeError}</p>}</div></article>)}</div> : <p className="p-5 text-sm text-muted-foreground">No attempt records.</p>}</section>

    <section className="overflow-hidden rounded-card border border-border bg-card shadow-raised"><div className="border-b border-border px-4 py-3.5 sm:px-5"><h2 className="text-[15px] font-semibold">Reconciliation history</h2><p className="mt-1 text-sm text-muted-foreground">Actions show administrator attribution, evidence references, and recorded status transitions.</p></div>{delivery.reconciliationActions.length ? <div className="divide-y divide-border">{delivery.reconciliationActions.map(action => <article className="space-y-1 px-4 py-3.5 sm:px-5" key={action.id}><p className="text-sm font-semibold">{action.action.replaceAll("_", " ")} · {action.previousStatus} → {action.resultingStatus}</p><p className="text-sm">{action.reason}</p><p className="text-xs text-muted-foreground">{action.adminDisplayName} · {timestamp(action.occurredAt)}{action.evidenceReference ? ` · Evidence ${action.evidenceReference}` : ""}{action.duplicateRiskAcknowledged ? " · Duplicate risk acknowledged" : ""}</p>{action.resendDeliveryId && <Link className="text-sm font-semibold text-brass underline underline-offset-2" to={`/admin/email-deliveries/${encodeURIComponent(action.resendDeliveryId)}`}>View linked resend</Link>}</article>)}</div> : <p className="p-5 text-sm text-muted-foreground">No reconciliation actions recorded.</p>}</section>

    {delivery.relatedResends.length > 0 && <section className="rounded-card border border-border bg-card shadow-raised p-5 sm:p-6"><h2 className="text-[15px] font-semibold">Linked resend operations</h2><ul className="mt-3 divide-y divide-border">{delivery.relatedResends.map(resend => <li className="py-3" key={resend.id}><Link className="font-semibold text-brass underline underline-offset-2" to={`/admin/email-deliveries/${encodeURIComponent(resend.id)}`}>Resend {resend.id}</Link><span className="ml-3 text-sm">{emailDeliveryStatusLabel(resend.status)}</span><span className="ml-3 text-xs text-muted-foreground">{timestamp(resend.createdAt)}</span></li>)}</ul></section>}
  </div>;
}
