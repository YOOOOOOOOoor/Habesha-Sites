import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { Bell, CheckCheck, CreditCard, Globe, MessageCircle, Users, type LucideIcon } from "lucide-react";
import type { CustomerNotification } from "@habesha/contracts";
import { ApiError } from "@/lib/apiClient";
import { notify } from "@/lib/notify";
import { fetchCustomerNotifications, markAllCustomerNotificationsRead, markCustomerNotificationRead } from "@/features/customer/notificationApi";
import { useCustomerPortal } from "@/app/providers/CustomerPortalContext";
import { CustomerPortalButton, CustomerPortalPageHeader, CustomerPortalState, CustomerPortalStatusBadge } from "@/components/CustomerPortalUI";

const PAGE_SIZE = 20;
type RequestFailure = { message: string; requestId?: string };
function failure(cause: unknown, fallback: string): RequestFailure { return { message: cause instanceof Error ? cause.message : fallback, ...(cause instanceof ApiError && cause.requestId ? { requestId: cause.requestId } : {}) }; }
function category(type: CustomerNotification["type"]) {
  if (type.startsWith("team_")) return "Team";
  if (type.startsWith("support_")) return "Support";
  if (type.startsWith("payment_") || type.startsWith("plan_") || type.startsWith("subscription_") || type.startsWith("business_plus_") || type.startsWith("trial_")) return "Plans & payments";
  if (type.startsWith("website_") || type.startsWith("publication_")) return "Publishing";
  return "Account";
}
const categoryIcons: Record<ReturnType<typeof category>, LucideIcon> = { Team: Users, Support: MessageCircle, "Plans & payments": CreditCard, Publishing: Globe, Account: Bell };
function date(value: string) { return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(value)); }

export function CustomerNotificationsPage() {
  const portal = useCustomerPortal();
  const navigate = useNavigate();
  const [items, setItems] = useState<CustomerNotification[]>([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<RequestFailure>();
  const loadVersion = useRef(0);
  const load = useCallback(async () => {
    const version = ++loadVersion.current;
    setLoading(true); setError(undefined); setItems([]); setTotal(0);
    try {
      const result = await fetchCustomerNotifications({ limit: PAGE_SIZE, offset });
      if (version === loadVersion.current) { setItems(result.notifications); setTotal(result.total); }
    } catch (cause) { if (version === loadVersion.current) setError(failure(cause, "Notifications could not be loaded.")); }
    finally { if (version === loadVersion.current) setLoading(false); }
  }, [offset]);
  useEffect(() => { void load(); return () => { loadVersion.current += 1; }; }, [load]);

  const markAll = async () => {
    setBusy(true);
    try { await markAllCustomerNotificationsRead(); await load(); await portal.refreshNotifications(); }
    catch (cause) { notify.failure(cause, "Notifications could not be updated.", { retry: () => void markAll() }); }
    finally { setBusy(false); }
  };
  const open = async (item: CustomerNotification) => {
    if (!item.readAt) {
      setBusy(true);
      try { await markCustomerNotificationRead(item.id); await portal.refreshNotifications(); }
      catch (cause) { notify.failure(cause, "This notification could not be marked as read.", { retry: () => void open(item) }); setBusy(false); return; }
      finally { setBusy(false); }
    }
    if (item.targetPath) navigate(item.targetPath); else void load();
  };

  return <div className="mx-auto max-w-3xl space-y-6">
    <CustomerPortalPageHeader title="Notifications" description="Updates about your websites, team, support requests, and account." actions={<CustomerPortalButton disabled={busy || !items.some((item) => !item.readAt)} onClick={() => void markAll()} type="button" variant="outline"><CheckCheck size={16}/>Mark all as read</CustomerPortalButton>}/>
    <div className="flex flex-wrap items-center gap-2"><CustomerPortalStatusBadge tone="accent">{portal.unreadCount ?? items.filter((item) => !item.readAt).length} unread</CustomerPortalStatusBadge><span className="text-sm text-muted-foreground">{total} total notifications</span></div>
    {error && <CustomerPortalState kind="error" title="Notifications could not be loaded">{error.message}{error.requestId && <span className="mt-1 block text-xs">Request ID: {error.requestId}</span>}<div><CustomerPortalButton className="mt-3" onClick={() => void load()} type="button" variant="outline">Try again</CustomerPortalButton></div></CustomerPortalState>}
    {loading ? <CustomerPortalState kind="loading" title="Loading notifications"/> : !error && <section aria-label="Notification list" className="overflow-hidden rounded-card border border-border bg-card shadow-raised">{items.length ? <ul className="divide-y divide-border">{items.map((item) => { const Icon = categoryIcons[category(item.type)]; return <li key={item.id}><button aria-label={`${item.readAt ? "Read" : "Unread"}: ${item.title}`} className={`flex w-full min-w-0 items-start gap-3 px-5 py-3.5 text-left transition-colors hover:bg-surface-secondary focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring sm:px-6 ${item.readAt ? "" : "bg-brass-soft/40 shadow-[inset_2px_0_0_var(--brass)]"}`} onClick={() => void open(item)} type="button"><span className={`mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-control border ${item.readAt ? "border-border bg-surface-secondary text-muted-foreground" : "border-brass/30 bg-brass-soft text-brass-strong"}`}><Icon aria-hidden="true" size={15}/></span><span className="min-w-0 flex-1"><span className="flex flex-wrap items-center gap-2"><span className="break-words text-sm font-semibold text-foreground">{item.title}</span><CustomerPortalStatusBadge>{category(item.type)}</CustomerPortalStatusBadge></span><span className="mt-0.5 block break-words text-[13px] leading-5 text-secondary-foreground">{item.message}</span><time className="mt-1.5 block text-xs text-muted-foreground" dateTime={item.createdAt}>{date(item.createdAt)}</time>{item.targetPath && <span className="mt-1.5 block text-xs font-semibold text-foreground">Open related page →</span>}</span>{!item.readAt && <span className="mt-0.5 shrink-0 rounded-full bg-brass-soft px-2 py-0.5 text-[11px] font-semibold leading-none text-brass">New</span>}</button></li>; })}</ul> : <CustomerPortalState className="m-4 text-center" kind="empty" title="You’re all caught up">New notifications will appear here.</CustomerPortalState>}</section>}
    <footer className="flex flex-wrap items-center justify-between gap-3 text-sm text-muted-foreground"><span>{total ? `Showing ${offset + 1}–${Math.min(offset + PAGE_SIZE, total)} of ${total}` : "No notifications"}</span><div className="flex gap-2"><CustomerPortalButton disabled={loading || offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))} type="button" variant="outline">Previous</CustomerPortalButton><CustomerPortalButton disabled={loading || offset + PAGE_SIZE >= total} onClick={() => setOffset(offset + PAGE_SIZE)} type="button" variant="outline">Next</CustomerPortalButton></div></footer>
  </div>;
}
