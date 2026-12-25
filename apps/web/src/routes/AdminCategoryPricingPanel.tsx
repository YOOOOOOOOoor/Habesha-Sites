import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { AlertTriangle, Coffee, History, Layers, Pencil, RotateCcw, ShoppingBag, User, UtensilsCrossed, type LucideIcon } from "lucide-react";
import type { AccountCategoryKey, AdminCategoryPricing, PlanPricingAdmin } from "@habesha/contracts";
import { fetchAdminCategoryPricing, saveAdminCategoryPrices, updateAdminPlanCheckout } from "@/features/admin/categoryPricingApi";
import { Badge } from "@/components/ui/badge";
import { buttonClassName } from "@/components/ui/button";
import { controlClassName } from "@/components/ui/field";
import { cx } from "@/lib/cx";
import { notify, reportFormErrors } from "@/lib/notify";
import { AdminDefaultPriceHistory } from "./AdminDefaultPriceHistory";
import { commercialPlanKeys, commercialPlanNames, type CommercialPlanKey, type RecurringBillingPeriod } from "./adminPricingModel.js";
import {
  accountCategoryKeys, categoryLabel, categoryPriceChanges, categoryPriceDraftFrom, categoryPriceKey, customerBreakdown, defaultPriceFor,
  effectiveCategoryPrice, parseCategoryAmount, priceOrderWarnings, recurringPeriods, yearlySavingPercent, type CategoryPriceDraft,
} from "./adminCategoryPricingModel.js";

const categoryIcons: Record<AccountCategoryKey, LucideIcon> = { restaurant: UtensilsCrossed, "cafe-bakery": Coffee, personal: User, "e-commerce": ShoppingBag };
const periodLabel = (period: RecurringBillingPeriod) => period === "annual" ? "Yearly" : "Monthly";
const card = "min-w-0 rounded-card border border-border bg-card shadow-raised";
const number = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });
const etb = (amount: number | undefined) => amount === undefined ? "—" : `ETB ${number.format(amount)}`;
/** The website type on show, or the plan-wide settings every type falls back to. */
type PriceView = AccountCategoryKey | "default";
type CheckoutEdit = { planKey: CommercialPlanKey; period: RecurringBillingPeriod; enable: boolean; reason: string };

export function AdminCategoryPricingPanel({ pricing, onEditDefault }: { pricing: PlanPricingAdmin; onEditDefault: (planKey: CommercialPlanKey) => void }) {
  const [view, setView] = useState<PriceView>(accountCategoryKeys[0]!);
  const [data, setData] = useState<AdminCategoryPricing>();
  const [original, setOriginal] = useState<CategoryPriceDraft>({});
  const [draft, setDraft] = useState<CategoryPriceDraft>({});
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState("");
  const [checkoutEdit, setCheckoutEdit] = useState<CheckoutEdit | null>(null);
  const [showHistory, setShowHistory] = useState(false);

  const load = useCallback(async () => {
    setError("");
    try {
      const next = await fetchAdminCategoryPricing();
      const values = categoryPriceDraftFrom(next);
      setData(next); setOriginal(values); setDraft(values);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Category prices could not be loaded."); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const changes = useMemo(() => categoryPriceChanges(original, draft), [original, draft]);
  const warnings = useMemo(() => priceOrderWarnings(pricing, draft), [pricing, draft]);
  const dirty = changes.updates.length > 0 || changes.invalid.length > 0;

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (changes.invalid.length) {
      const message = "Enter amounts above zero with at most two decimal places, or leave a field empty to use the default price.";
      setError(message);
      reportFormErrors([{ element: event.currentTarget.querySelector<HTMLElement>("[aria-invalid='true']"), invalid: true }], message);
      return;
    }
    if (!changes.updates.length) return;
    if (!reason.trim()) {
      const message = "Add a reason for this price change.";
      setError(message);
      reportFormErrors([{ element: event.currentTarget.querySelector<HTMLElement>("input[maxlength='500']"), invalid: true }], message);
      return;
    }
    setBusy("save"); setError(""); setNotice("");
    try {
      const result = await saveAdminCategoryPrices({ prices: changes.updates, reason: reason.trim() });
      setNotice(`${result.changed} category ${result.changed === 1 ? "price" : "prices"} saved. New prices apply to new payment requests and renewals.`);
      setReason("");
      await load();
    } catch (cause) { notify.failure(cause, "Category prices could not be saved."); }
    finally { setBusy(""); }
  };

  const saveCheckout = async () => {
    if (!checkoutEdit || !data) return;
    const current = data.checkout.find((row) => row.planKey === checkoutEdit.planKey);
    if (!current || !checkoutEdit.reason.trim()) return;
    setBusy("checkout"); setError(""); setNotice("");
    try {
      await updateAdminPlanCheckout(checkoutEdit.planKey, {
        monthlyCheckoutEnabled: checkoutEdit.period === "monthly" ? checkoutEdit.enable : current.monthlyCheckoutEnabled,
        annualCheckoutEnabled: checkoutEdit.period === "annual" ? checkoutEdit.enable : current.annualCheckoutEnabled,
        reason: checkoutEdit.reason.trim(),
      });
      setNotice(`${periodLabel(checkoutEdit.period)} checkout ${checkoutEdit.enable ? "turned on" : "turned off"} for ${commercialPlanNames[checkoutEdit.planKey]}.`);
      setCheckoutEdit(null);
      await load();
    } catch (cause) { notify.failure(cause, "Checkout availability could not be updated.", { retry: () => void saveCheckout() }); }
    finally { setBusy(""); }
  };

  const unsavedFor = (categoryKey: AccountCategoryKey) => changes.updates.filter((update) => update.categoryKey === categoryKey).length + changes.invalid.filter((key) => key.split(":")[1] === categoryKey).length;
  const viewLabel = view === "default" ? "Default" : categoryLabel(view);
  const defaultsFor = (planKey: CommercialPlanKey) => ({ monthly: defaultPriceFor(pricing, planKey, "monthly"), annual: defaultPriceFor(pricing, planKey, "annual") });
  const customersText = (planKey: CommercialPlanKey) => {
    if (!data) return "";
    const breakdown = customerBreakdown(data, planKey);
    const count = view === "default" ? breakdown.total : breakdown.byCategory[view];
    const extra = view !== "default" ? "" : `${breakdown.noType ? ` · ${breakdown.noType} with no type yet` : ""}${breakdown.needsReview ? ` · ${breakdown.needsReview} to review` : ""}`;
    return `${count} active ${count === 1 ? "customer" : "customers"}${extra}`;
  };
  const checkoutSwitches = (planKey: CommercialPlanKey) => {
    const checkout = data?.checkout.find((row) => row.planKey === planKey);
    return checkout && <div aria-label={`${commercialPlanNames[planKey]} checkout availability`} className="flex flex-wrap items-center gap-x-4 gap-y-1" role="group">{recurringPeriods.map((period) => {
      const enabled = period === "monthly" ? checkout.monthlyCheckoutEnabled : checkout.annualCheckoutEnabled;
      return <button aria-checked={enabled} className="inline-flex min-h-9 items-center gap-2 text-sm font-medium disabled:opacity-50 pointer-coarse:min-h-11" disabled={Boolean(busy)} key={period} onClick={() => setCheckoutEdit({ planKey, period, enable: !enabled, reason: "" })} role="switch" type="button">
        <span aria-hidden="true" className={cx("relative h-5 w-9 rounded-full transition-colors", enabled ? "bg-brass" : "bg-border-strong")}><span className={cx("absolute top-0.5 size-4 rounded-full bg-card shadow transition-all", enabled ? "left-[18px]" : "left-0.5")}/></span>
        {periodLabel(period)}
      </button>;
    })}</div>;
  };
  const missingDefault = commercialPlanKeys.filter((planKey) => { const { monthly, annual } = defaultsFor(planKey); return monthly === undefined && annual === undefined; });
  const editDefault = (planKey: CommercialPlanKey) => <button aria-label={`Edit ${commercialPlanNames[planKey]} default price`} className={buttonClassName({ variant: "secondary", size: "sm" })} onClick={() => onEditDefault(planKey)} type="button"><Pencil aria-hidden="true" size={14}/>Edit</button>;

  const setValue = (key: ReturnType<typeof categoryPriceKey>, value: string) => setDraft((current) => ({ ...current, [key]: value }));

  return <section aria-labelledby="category-pricing-heading" className="space-y-5">
    <header>
      <h2 className="text-xl font-bold tracking-[-0.02em]" id="category-pricing-heading">Pricing</h2>
      <p className="mt-1 max-w-3xl text-sm text-muted-foreground">Choose a website type, then set what each plan costs for it.</p>
    </header>
    <div aria-label="Website type" className="flex flex-wrap gap-2" role="group">{([...accountCategoryKeys, "default"] as const).map((key) => {
      const Icon = key === "default" ? Layers : categoryIcons[key];
      const unsaved = key === "default" ? 0 : unsavedFor(key);
      return <button aria-pressed={view === key} className={cx("inline-flex min-h-11 items-center gap-2 rounded-control border px-4 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring max-sm:flex-1 max-sm:basis-[calc(50%-0.25rem)] max-sm:justify-center max-sm:px-3", view === key ? "border-transparent bg-primary text-primary-foreground" : "border-border bg-card text-foreground hover:bg-muted")} key={key} onClick={() => { setView(key); setCheckoutEdit(null); setNotice(""); }} type="button"><Icon aria-hidden="true" size={16}/>{key === "default" ? "All types (default)" : categoryLabel(key)}{unsaved > 0 && <span className="font-normal">({unsaved} unsaved)</span>}</button>;
    })}</div>
    {error && <div className="flex flex-wrap items-center justify-between gap-3 rounded-control border border-danger/30 bg-danger-soft p-3 text-sm text-danger" role="alert"><span>{error}</span>{!data && <button className="underline" onClick={() => void load()} type="button">Retry</button>}</div>}
    {notice && <p className="rounded-control border border-success/30 bg-success-soft p-3 text-sm text-success" role="status">{notice}</p>}
    {!data && !error && <p className={`${card} p-5 text-sm text-muted-foreground`} role="status">Loading prices by website type…</p>}
    {data && <form className="space-y-5" onSubmit={(event) => void save(event)}>
      {warnings.length > 0 && <div className="flex gap-3 rounded-card border border-warning/30 bg-warning-soft p-4 text-sm text-warning" role="alert">
        <AlertTriangle aria-hidden="true" className="mt-0.5 shrink-0" size={16}/>
        <div><p className="font-semibold">Business Plus costs less than Professional</p><ul className="mt-1 space-y-0.5">{warnings.map((warning) => <li key={`${warning.categoryKey}:${warning.period}`}>{warning.categoryKey === "default" ? "Default price" : categoryLabel(warning.categoryKey)} · {periodLabel(warning.period).toLowerCase()}: Business Plus {etb(warning.businessPlus)}, Professional {etb(warning.professional)}</li>)}</ul></div>
      </div>}
      <section aria-label={`${viewLabel} prices`} className={cx(card, "overflow-hidden")}>
        <p className="border-b border-border px-4 py-3.5 text-sm text-muted-foreground sm:px-6">{view === "default" ? "These prices are used when a website type has no price of its own. Checkout decides which billing periods customers can choose, for every website type." : "Leave a price empty to use the plan’s default price, shown in grey."}{view !== "default" && missingDefault.length > 0 && <> {new Intl.ListFormat("en").format(missingDefault.map((planKey) => commercialPlanNames[planKey]))} {missingDefault.length === 1 ? "needs" : "need"} a default price first. <button className="font-semibold text-brass underline underline-offset-2" onClick={() => setView("default")} type="button">Set default prices</button></>}</p>
        <div className="overflow-x-auto max-lg:hidden"><table className="w-full text-left text-sm">
          <thead className="bg-surface-secondary text-xs text-muted-foreground"><tr><th className="px-5 py-2.5 font-medium sm:px-6" scope="col">Plan</th>{recurringPeriods.map((period) => <th className="px-3 py-2.5 font-medium" key={period} scope="col">{periodLabel(period)} (ETB)</th>)}<th className="px-3 py-2.5 font-medium" scope="col">Yearly saving</th>{view === "default" && <th className="px-3 py-2.5 font-medium" scope="col">Checkout</th>}<th className="px-5 py-2.5 sm:px-6" scope="col"><span className="sr-only">Actions</span></th></tr></thead>
          <tbody className="divide-y divide-border">{commercialPlanKeys.map((planKey) => {
            const defaults = defaultsFor(planKey);
            if (view !== "default") return <CategoryRow categoryKey={view} customers={customersText(planKey)} defaults={defaults} disabled={Boolean(busy)} draft={draft} key={planKey} layout="table" onChange={setValue} planKey={planKey}/>;
            return <tr key={planKey}><th className="px-5 py-3.5 font-normal sm:px-6" scope="row"><PlanName detail={customersText(planKey)} planKey={planKey}/></th>{recurringPeriods.map((period) => <td className="px-3 py-3.5 font-semibold tabular-nums" key={period}>{etb(defaults[period])}</td>)}<td className="px-3 py-3.5"><Saving monthly={defaults.monthly} yearly={defaults.annual}/></td><td className="px-3 py-2">{checkoutSwitches(planKey)}</td><td className="px-5 py-3 text-right sm:px-6">{editDefault(planKey)}</td></tr>;
          })}</tbody>
        </table></div>
        <ul className="divide-y divide-border lg:hidden">{commercialPlanKeys.map((planKey) => {
          const defaults = defaultsFor(planKey);
          if (view !== "default") return <CategoryRow categoryKey={view} customers={customersText(planKey)} defaults={defaults} disabled={Boolean(busy)} draft={draft} key={planKey} layout="list" onChange={setValue} planKey={planKey}/>;
          return <li className="grid gap-2.5 px-4 py-4" key={planKey}><div className="flex items-start justify-between gap-2"><PlanName detail={customersText(planKey)} planKey={planKey}/>{editDefault(planKey)}</div><dl className="grid grid-cols-2 gap-2 text-sm">{recurringPeriods.map((period) => <div key={period}><dt className="text-xs text-muted-foreground">{periodLabel(period)}</dt><dd className="font-semibold tabular-nums">{etb(defaults[period])}</dd></div>)}</dl><div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1"><div className="flex items-center gap-3"><span className="text-xs text-muted-foreground">Checkout</span>{checkoutSwitches(planKey)}</div>{yearlySavingPercent(defaults.monthly, defaults.annual) !== null && <Saving monthly={defaults.monthly} yearly={defaults.annual}/>}</div></li>;
        })}</ul>
        {checkoutEdit && <div aria-label="Confirm checkout change" className="flex flex-wrap items-end gap-3 border-t border-border bg-surface-secondary px-5 py-4 sm:px-6" role="group">
          <label className="min-w-0 flex-1 basis-64 text-sm font-medium">{checkoutEdit.enable ? "Turn on" : "Turn off"} {periodLabel(checkoutEdit.period).toLowerCase()} checkout for {commercialPlanNames[checkoutEdit.planKey]}. Reason
            <input autoFocus className={cx(controlClassName, "mt-1.5 block min-h-10 font-normal")} maxLength={500} onChange={(event) => setCheckoutEdit({ ...checkoutEdit, reason: event.target.value })} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); void saveCheckout(); } }} value={checkoutEdit.reason}/></label>
          <div className="flex gap-2"><button className={buttonClassName({ variant: "secondary" })} onClick={() => setCheckoutEdit(null)} type="button">Cancel</button><button className={buttonClassName()} disabled={busy === "checkout" || !checkoutEdit.reason.trim()} onClick={() => void saveCheckout()} type="button">{busy === "checkout" ? "Saving…" : "Confirm"}</button></div>
          <p className="basis-full text-xs text-muted-foreground">{checkoutEdit.enable ? "Customers can choose this billing period again when they request the plan." : "New requests for this billing period are blocked. Renewals of existing subscriptions are not affected."}</p>
        </div>}
      </section>
      {(view !== "default" || dirty) && <div className={cx(card, "flex flex-wrap items-end gap-3 p-4 sm:p-5", dirty && "sticky bottom-3 z-10 shadow-overlay")}>
        <label className="min-w-0 flex-1 basis-64 text-sm font-medium">Reason for price change
          <input className={cx(controlClassName, "mt-1.5 block min-h-10 font-normal")} disabled={!dirty} maxLength={500} onChange={(event) => setReason(event.target.value)} placeholder={dirty ? "For example: 2027 pricing" : "Change a price to add a reason"} value={reason}/></label>
        <div className="flex flex-wrap items-center gap-2">
          <span aria-live="polite" className="text-sm text-muted-foreground">{changes.invalid.length ? `${changes.invalid.length} invalid ${changes.invalid.length === 1 ? "amount" : "amounts"}` : dirty ? `${changes.updates.length} unsaved ${changes.updates.length === 1 ? "change" : "changes"}` : "No unsaved changes"}</span>
          <button className={buttonClassName({ variant: "secondary" })} disabled={!dirty || Boolean(busy)} onClick={() => { setDraft(original); setReason(""); setError(""); }} type="button">Discard</button>
          <button className={buttonClassName()} disabled={!dirty || Boolean(busy) || changes.invalid.length > 0 || !reason.trim()} type="submit">{busy === "save" ? "Saving…" : "Save prices"}</button>
        </div>
      </div>}
      <p className="text-sm text-muted-foreground">New prices apply to new requests and renewals. Active subscriptions keep their price until renewal.</p>
    </form>}
    {data && <div className="space-y-3 pt-2">
      <section className={cx(card, "overflow-hidden")} aria-labelledby="category-price-history">
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 sm:px-6"><h3 className="text-[15px] font-semibold" id="category-price-history">Website type price changes</h3><button className={buttonClassName({ variant: "ghost", size: "sm" })} onClick={() => setShowHistory((value) => !value)} type="button"><History aria-hidden="true" size={14}/>{showHistory ? "Hide" : `Show ${data.audit.length}`}</button></div>
        {showHistory && (data.audit.length ? <ol className="divide-y divide-border border-t border-border">{data.audit.map((event) => <li className="grid gap-0.5 px-5 py-3 text-sm sm:px-6" key={event.id}><span><span className="font-medium">{commercialPlanNames[event.planKey]} · {categoryLabel(event.categoryKey)} · {periodLabel(event.billingPeriod).toLowerCase()}</span>: {event.previousAmount === null ? "Default" : etb(event.previousAmount)} → <strong>{event.newAmount === null ? "Default" : etb(event.newAmount)}</strong></span><span className="text-xs text-muted-foreground">{event.reason} · {event.adminName ?? "Admin"} · {new Date(event.occurredAt).toLocaleString()}</span></li>)}</ol> : <p className="border-t border-border px-5 py-3 text-sm text-muted-foreground sm:px-6">No website type prices have been changed yet.</p>)}
      </section>
      <AdminDefaultPriceHistory pricing={pricing}/>
    </div>}
  </section>;
}

function PlanName({ planKey, detail }: { planKey: CommercialPlanKey; detail: string }) {
  return <span className="block min-w-0"><span className="block font-semibold text-foreground">{commercialPlanNames[planKey]}</span><span className="block text-xs text-muted-foreground">{detail}</span></span>;
}

function Saving({ monthly, yearly }: { monthly: number | undefined; yearly: number | undefined }) {
  const percent = yearlySavingPercent(monthly, yearly);
  return percent === null ? <span className="text-xs text-muted-foreground">—</span> : <Badge tone="success">Save {percent}%</Badge>;
}

function CategoryRow({ planKey, categoryKey, customers, defaults, draft, onChange, disabled, layout }: {
  planKey: CommercialPlanKey; categoryKey: AccountCategoryKey; customers: string; defaults: Record<RecurringBillingPeriod, number | undefined>; draft: CategoryPriceDraft;
  onChange: (key: ReturnType<typeof categoryPriceKey>, value: string) => void; disabled: boolean; layout: "table" | "list";
}) {
  const keys = { monthly: categoryPriceKey(planKey, categoryKey, "monthly"), annual: categoryPriceKey(planKey, categoryKey, "annual") };
  const ownPrice = recurringPeriods.some((period) => typeof parseCategoryAmount(draft[keys[period]]) === "number");
  const name = commercialPlanNames[planKey];
  const label = <PlanName planKey={planKey} detail={`${ownPrice ? "Own price" : "Uses default"} · ${customers}`}/>;
  const field = (period: RecurringBillingPeriod) => {
    const value = draft[keys[period]] ?? "";
    const invalid = parseCategoryAmount(value) === undefined;
    const noDefault = defaults[period] === undefined;
    return <label className="flex min-w-0 items-stretch overflow-hidden rounded-control border border-input bg-card focus-within:border-ring has-[:disabled]:opacity-60" title={noDefault ? `Set a default ${periodLabel(period).toLowerCase()} price first` : undefined}>
      <span className="grid shrink-0 place-items-center whitespace-nowrap border-r border-input bg-surface-secondary px-2 text-[11px] font-semibold text-muted-foreground">ETB</span>
      <span className="sr-only">{`${name} ${periodLabel(period).toLowerCase()} price for ${categoryLabel(categoryKey)}`}</span>
      <input aria-invalid={invalid || undefined} className={cx("min-h-10 w-full min-w-0 bg-transparent px-2.5 text-right text-sm tabular-nums outline-none placeholder:text-muted-foreground/70", invalid && "text-danger")} disabled={disabled || (noDefault && !value)} inputMode="decimal" onChange={(event) => onChange(keys[period], event.target.value)} placeholder={defaults[period] === undefined ? "No default" : number.format(defaults[period])} value={value}/>
    </label>;
  };
  const reset = ownPrice && <button className="inline-flex min-h-9 items-center gap-1.5 whitespace-nowrap rounded-control px-2 text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-50" disabled={disabled} onClick={() => { onChange(keys.monthly, ""); onChange(keys.annual, ""); }} type="button"><RotateCcw aria-hidden="true" size={14}/>Use default</button>;
  const saving = <Saving monthly={effectiveCategoryPrice(defaults.monthly, draft[keys.monthly])} yearly={effectiveCategoryPrice(defaults.annual, draft[keys.annual])}/>;
  if (layout === "list") return <li className="grid gap-2.5 px-4 py-3"><div className="flex items-center justify-between gap-2">{label}{reset}</div><div className="grid grid-cols-2 gap-2">{recurringPeriods.map((period) => <div className="min-w-0" key={period}><p className="mb-1 text-xs text-muted-foreground">{periodLabel(period)}</p>{field(period)}</div>)}</div>{yearlySavingPercent(effectiveCategoryPrice(defaults.monthly, draft[keys.monthly]), effectiveCategoryPrice(defaults.annual, draft[keys.annual])) !== null && <div>{saving}</div>}</li>;
  return <tr><th className="px-5 py-3 font-normal sm:px-6" scope="row">{label}</th>{recurringPeriods.map((period) => <td className="w-44 px-3 py-2" key={period}>{field(period)}</td>)}<td className="px-3 py-3">{saving}</td><td className="px-5 py-3 text-right sm:px-6">{reset}</td></tr>;
}
