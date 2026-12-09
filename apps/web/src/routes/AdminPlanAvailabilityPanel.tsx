import { useCallback, useEffect, useState } from "react";
import { BadgeCheck, Check, Eye, EyeOff, Pencil, ShieldCheck } from "lucide-react";
import { PLAN_ENTITLEMENT_FEATURES, type PlanEntitlementValue, type PlanKey } from "@habesha/contracts";
import { fetchAdminPlanPricing, updateAdminPlanAvailability, updateAdminPlanVisibility } from "@/features/customer/subscriptionApi";
import type { fetchPlanEntitlements } from "@/features/admin/entitlementApi";

type Plan = Awaited<ReturnType<typeof fetchPlanEntitlements>>["plans"][number];
const names: Partial<Record<PlanKey, string>> = { free: "Essential", basic: "Professional", premium: "Business Plus" };
const limits: Partial<Record<string, { one: string; many: string }>> = { website_limit: { one: "website", many: "websites" }, menu_item_limit: { one: "menu item", many: "menu items" }, menu_category_limit: { one: "menu category", many: "menu categories" }, gallery_image_limit: { one: "gallery image", many: "gallery images" }, team_member_limit: { one: "team member", many: "team members" } };
function limitText(value: PlanEntitlementValue, key: string) {
  if (value === null) return "Unlimited";
  if (typeof value !== "number") return "Not configured";
  const unit = limits[key] ?? { one: "item", many: "items" };
  return `${new Intl.NumberFormat().format(value)} ${value === 1 ? unit.one : unit.many}`;
}

export function AdminPlanOverviewCards({ plans, onEdit, selectedPlanKey, changedCountByPlan }: { plans: Plan[]; onEdit: (key: PlanKey) => void; selectedPlanKey: PlanKey | null; changedCountByPlan: Partial<Record<PlanKey, number>> }) {
  const [settings, setSettings] = useState<Awaited<ReturnType<typeof fetchAdminPlanPricing>>>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState("");
  const load = useCallback(async () => {
    setError("");
    try { setSettings(await fetchAdminPlanPricing()); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Plan status could not be loaded."); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const update = async (planKey: PlanKey, setting: "availability" | "visibility", next: boolean) => {
    const planName = names[planKey] ?? planKey;
    const label = setting === "availability" ? "availability" : "homepage visibility";
    const reason = window.prompt(`Reason for changing ${label} for ${planName}:`)?.trim();
    if (!reason) return;
    setBusy(`${setting}:${planKey}`); setError(""); setNotice("");
    try {
      if (setting === "availability") await updateAdminPlanAvailability(planKey, next, reason);
      else await updateAdminPlanVisibility(planKey, next, reason);
      setNotice(`${planName} settings updated and audited.`);
      await load();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Plan settings could not be updated."); }
    finally { setBusy(""); }
  };

  return <section aria-labelledby="plan-overview-heading" className="space-y-4">
    <div className="flex flex-wrap items-end justify-between gap-3"><div><h2 className="text-lg font-semibold" id="plan-overview-heading">Plan overview</h2><p className="mt-1 text-sm text-muted-foreground">Choose a plan to edit its saved features and usage limits.</p></div><span className="rounded-full bg-muted px-3 py-1.5 text-sm font-medium text-muted-foreground">{plans.length} plans configured</span></div>
    {error && <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-900 dark:border-rose-900 dark:bg-rose-950 dark:text-rose-100" role="alert"><span>{error}</span><button className="underline" onClick={() => void load()} type="button">Retry</button></div>}
    {notice && <p className="text-sm text-emerald-800 dark:text-emerald-300" role="status">{notice}</p>}
    <div className="grid gap-4 md:grid-cols-3">{plans.map((plan) => {
      const saved = settings?.plans.find((item) => item.planKey === plan.planKey);
      const isActive = saved?.isActive ?? plan.isActive;
      const included = plan.features.filter((entry) => entry.value === true).flatMap((entry) => { const label = PLAN_ENTITLEMENT_FEATURES.find((feature) => feature.key === entry.key)?.label; return label ? [label] : []; });
      const websiteLimit = plan.features.find((entry) => entry.key === "website_limit")?.value ?? null;
      const selected = selectedPlanKey === plan.planKey;
      return <article className={`flex min-w-0 flex-col rounded-2xl border bg-card p-5 shadow-sm transition ${selected ? "border-primary ring-2 ring-primary/20" : "border-border hover:border-primary/40"}`} key={plan.planKey}>
        <div className="flex items-start justify-between gap-3"><h3 className="text-xl font-semibold">{names[plan.planKey] ?? plan.displayName}</h3><ShieldCheck aria-hidden="true" className="text-primary" size={20} /></div>
        <div className="mt-4 flex flex-wrap gap-2"><span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${isActive ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200" : "bg-muted text-muted-foreground"}`}><BadgeCheck size={14} />{isActive ? "Available" : "Unavailable"}</span><span className="inline-flex items-center gap-1.5 rounded-full bg-muted px-2.5 py-1 text-xs font-semibold text-muted-foreground">{saved?.isPublic ? <Eye size={14} /> : <EyeOff size={14} />}{saved?.isPublic ? "Shown on homepage" : "Hidden from homepage"}</span>{(changedCountByPlan[plan.planKey] ?? 0) > 0 && <span className="rounded-full bg-amber-100 px-2.5 py-1 text-xs font-semibold text-amber-900 dark:bg-amber-950 dark:text-amber-200">{changedCountByPlan[plan.planKey]} unsaved</span>}</div>
        <div className="mt-4 rounded-xl bg-muted/60 px-3.5 py-3"><p className="text-xs font-medium text-muted-foreground">Website allowance</p><p className="mt-1 text-sm font-semibold">{limitText(websiteLimit, "website_limit")}</p></div>
        <div className="mt-4 min-h-14"><p className="text-xs font-medium text-muted-foreground">Included features</p><p className="mt-1 line-clamp-2 text-sm">{included.slice(0, 2).join(" · ") || "No optional features enabled"}{included.length > 2 ? ` · +${included.length - 2} more` : ""}</p></div>
        <div className="mt-5 grid grid-cols-2 gap-2 border-t border-border pt-4"><button className="col-span-2 inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-primary px-3 text-sm font-semibold text-primary-foreground transition hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" onClick={() => onEdit(plan.planKey)} type="button"><Pencil size={15} />{selected ? "Editing plan" : "Edit plan"}</button><button className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg border border-border px-2 text-xs font-medium transition hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-50" disabled={!saved || Boolean(busy)} onClick={() => void update(plan.planKey, "availability", !isActive)} type="button"><Check size={14} />{isActive ? "Make unavailable" : "Make available"}</button><button className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg border border-border px-2 text-xs font-medium transition hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-50" disabled={!saved || Boolean(busy)} onClick={() => void update(plan.planKey, "visibility", !saved?.isPublic)} type="button">{saved?.isPublic ? <EyeOff size={14} /> : <Eye size={14} />}{saved?.isPublic ? "Hide" : "Show"} on homepage</button></div>
      </article>;
    })}</div>
    {!settings && !error && <p className="text-xs text-muted-foreground" role="status">Loading availability and homepage visibility…</p>}
  </section>;
}
