import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router";
import { ArrowLeft, RefreshCw, ShoppingBag } from "lucide-react";
import type { StoreOrder } from "@habesha/contracts";
import { changeWebsiteOrderStatus, fetchWebsiteOrders } from "@/features/ecommerce/orderApi";
import { fetchWebsite, fetchWebsiteEditorAccess } from "@/features/websites/websiteApi";
import { CustomerPortalButton, CustomerPortalPageHeader, CustomerPortalState, CustomerPortalStatusBadge } from "@/components/CustomerPortalUI";

const formatAmount = (value: string) => `${new Intl.NumberFormat("en-ET", { maximumFractionDigits: 2 }).format(Number(value))} ETB`;
const formatDate = (value: string) => new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
const statusTone = (status: StoreOrder["status"]) => status === "fulfilled" ? "success" as const : status === "cancelled" ? "error" as const : status === "confirmed" ? "accent" as const : "neutral" as const;
const statusLabel: Record<StoreOrder["status"], string> = { new: "New", confirmed: "Confirmed", fulfilled: "Fulfilled", cancelled: "Cancelled" };
const paymentLabel: Record<StoreOrder["paymentMethod"], string> = { cash_on_delivery: "Cash on delivery", cash_on_pickup: "Cash on pickup", manual_transfer: "Manual transfer (confirm separately)" };

export function WebsiteOrdersPage() {
  const { websiteId = "" } = useParams();
  const [orders, setOrders] = useState<StoreOrder[]>([]);
  const [websiteName, setWebsiteName] = useState("");
  const [canManage, setCanManage] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busyOrderId, setBusyOrderId] = useState("");
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);

  const load = useCallback(async () => {
    if (!websiteId) return;
    setLoading(true); setError("");
    try {
      const [result, website, access] = await Promise.all([fetchWebsiteOrders(websiteId), fetchWebsite(websiteId), fetchWebsiteEditorAccess(websiteId)]);
      setOrders(result); setWebsiteName(website.businessName || website.slug); setCanManage(access.role === "owner" || access.role === "editor");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Orders could not be loaded."); }
    finally { setLoading(false); }
  }, [websiteId]);
  useEffect(() => { void load(); }, [load, refresh]);

  const updateStatus = async (order: StoreOrder, status: StoreOrder["status"]) => {
    setBusyOrderId(order.id); setError("");
    try {
      const updated = await changeWebsiteOrderStatus(websiteId, order, status);
      setOrders((current) => current.map((entry) => entry.id === updated.id ? updated : entry));
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Order status could not be updated."); }
    finally { setBusyOrderId(""); }
  };

  return <div className="space-y-5"><CustomerPortalPageHeader eyebrow="Website management" title="Orders" description={`Guest orders for ${websiteName || "this website"}. Customer contact details are visible only to website members.`} actions={<Link className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-border px-4 text-sm font-semibold text-foreground hover:bg-muted" to="/customer/websites"><ArrowLeft aria-hidden="true" size={15}/>Websites</Link>}/>
    {error && <p className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800 dark:border-rose-900 dark:bg-rose-950 dark:text-rose-100" role="alert">{error}</p>}
    {loading ? <CustomerPortalState kind="loading" title="Loading orders"/> : orders.length === 0 ? <CustomerPortalState kind="empty" title="No orders yet">New orders placed through the published storefront will appear here.</CustomerPortalState> : <><div className="flex flex-wrap items-center justify-between gap-2"><p aria-live="polite" className="text-sm text-muted-foreground">{orders.length} recent {orders.length === 1 ? "order" : "orders"}</p><CustomerPortalButton disabled={busyOrderId !== ""} onClick={() => setRefresh((current) => current + 1)} type="button" variant="outline"><RefreshCw aria-hidden="true" size={15}/>Refresh</CustomerPortalButton></div><ul className="space-y-4">{orders.map((order) => <li className="overflow-hidden rounded-xl border border-border bg-card" key={order.id}><article><header className="flex flex-wrap items-start justify-between gap-3 border-b border-border p-4 sm:p-5"><div><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{order.publicReference}</p><h2 className="mt-1 text-lg font-semibold">{order.customerName}</h2><p className="mt-1 text-sm text-muted-foreground"><a className="underline underline-offset-2" href={`tel:${order.customerPhone}`}>{order.customerPhone}</a> · {order.customerCity}{order.customerArea ? `, ${order.customerArea}` : ""}</p></div><div className="flex items-center gap-2"><CustomerPortalStatusBadge tone={statusTone(order.status)}>{statusLabel[order.status]}</CustomerPortalStatusBadge><time className="text-xs text-muted-foreground" dateTime={order.createdAt}>{formatDate(order.createdAt)}</time></div></header><div className="grid gap-5 p-4 sm:p-5 lg:grid-cols-[minmax(0,1fr)_minmax(15rem,.6fr)]"><section aria-label={`Items for ${order.publicReference}`}><h3 className="mb-2 text-sm font-semibold">Items</h3><ul className="divide-y divide-border">{order.items.map((item) => <li className="flex flex-wrap justify-between gap-2 py-2 text-sm" key={item.id}><span>{item.quantity} × {item.productName} <span className="text-muted-foreground">({formatAmount(item.unitPrice)} each)</span></span><strong>{formatAmount(item.lineSubtotal)}</strong></li>)}</ul><div className="mt-3 space-y-1 border-t border-border pt-3 text-sm"><p className="flex justify-between gap-2"><span>Subtotal</span><strong>{formatAmount(order.subtotal)}</strong></p>{order.fulfillment === "delivery" && <p className="flex justify-between gap-2"><span>Delivery fee{!order.deliveryFeeConfigured && " (to confirm)"}</span><strong>{order.deliveryFeeConfigured ? formatAmount(order.deliveryFee) : "—"}</strong></p>}<p className="flex justify-between gap-2 text-base"><span>Total{order.fulfillment === "delivery" && !order.deliveryFeeConfigured && " (before delivery)"}</span><strong>{formatAmount(order.total)}</strong></p></div></section><section className="space-y-3"><div><h3 className="text-sm font-semibold">Fulfillment and payment</h3><p className="mt-1 text-sm">{order.fulfillment === "delivery" ? `Delivery · ${order.deliveryAddress}` : `Pickup · ${order.customerCity}${order.customerArea ? `, ${order.customerArea}` : ""}`}</p><p className="mt-1 text-sm text-muted-foreground">{paymentLabel[order.paymentMethod]}</p>{order.paymentMethod === "manual_transfer" && <p className="mt-1 whitespace-pre-wrap text-xs text-muted-foreground">{order.paymentInstructions}</p>}</div>{order.customerNote && <div><h3 className="text-sm font-semibold">Customer note</h3><p className="mt-1 whitespace-pre-wrap text-sm">{order.customerNote}</p></div>}{canManage && order.status !== "fulfilled" && order.status !== "cancelled" && <div className="flex flex-wrap gap-2 border-t border-border pt-3">{order.status === "new" && <CustomerPortalButton disabled={Boolean(busyOrderId)} onClick={() => void updateStatus(order, "confirmed")} type="button">Confirm order</CustomerPortalButton>}{order.status === "confirmed" && <CustomerPortalButton disabled={Boolean(busyOrderId)} onClick={() => void updateStatus(order, "fulfilled")} type="button">Mark fulfilled</CustomerPortalButton>}<CustomerPortalButton disabled={Boolean(busyOrderId)} onClick={() => void updateStatus(order, "cancelled")} type="button" variant="outline">Cancel order</CustomerPortalButton></div>}</section></div></article></li>)}</ul>{orders.length === 100 && <p className="text-center text-xs text-muted-foreground">Showing the latest 100 orders.</p>}</>}
    <div className="flex items-center gap-2 text-xs text-muted-foreground"><ShoppingBag aria-hidden="true" size={14}/>Payment status is not tracked in this version. Confirm transfers independently with the customer.</div>
  </div>;
}
