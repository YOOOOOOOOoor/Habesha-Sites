import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { AlertTriangle, Coffee, History, Info, Layers, RotateCcw, ShoppingBag, User, UtensilsCrossed, type LucideIcon } from "lucide-react";
import type { AccountCategoryKey, AdminCategoryPricing, PlanPricingAdmin } from "@habesha/contracts";
import { fetchAdminCategoryPricing, saveAdminCategoryPrices, updateAdminPlanCheckout } from "@/features/admin/categoryPricingApi";
import { Badge } from "@/components/ui/badge";
import { buttonClassName } from "@/components/ui/button";
import { controlClassName } from "@/components/ui/field";
import { cx } from "@/lib/cx";
import { notify, reportFormErrors } from "@/lib/notify";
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
type CheckoutEdit = { planKey: CommercialPlanKey; period: RecurringBillingPeriod; enable: boolean; reason: string };

export function AdminCategoryPricingPanel({ pricing }: { pricing: PlanPricingAdmin }) {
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

  const setValue = (key: ReturnType<typeof categoryPriceKey>, value: string) => setDraft((current) => ({ ...current, [key]: value }));

  return <section aria-labelledby="category-pricing-heading" className="space-y-5">
    <header>
      <h2 className="text-xl font-bold tracking-[-0.02em]" id="category-pricing-heading">Prices by website type</h2>
      <p className="mt-1 max-w-3xl text-sm text-muted-foreground">Each account has one website type. Customers pay the price for their plan, their website type and their billing period.</p>
    </header>
    <div className="flex gap-3 rounded-card border border-info/30 bg-info-soft p-4 text-sm text-info" role="note">
      <Info aria-hidden="true" className="mt-0.5 shrink-0" size={16}/>
      <div><p className="font-semibold">New prices apply to new requests and renewals.</p><p className="mt-0.5">Active subscriptions keep their price until renewal. Leave a website type empty to use the plan’s default price. A website type can only be priced for a billing period that has a default price.</p></div>
    </div>
    {error && <div className="flex flex-wrap items-center justify-between gap-3 rounded-control border border-danger/30 bg-danger-soft p-3 text-sm text-danger" role="alert"><span>{error}</span>{!data && <button className="underline" onClick={() => void load()} type="button">Retry</button>}</div>}
    {notice && <p className="rounded-control border border-success/30 bg-success-soft p-3 text-sm text-success" role="status">{notice}</p>}
    {!data && !error && <p className={`${card} p-5 text-sm text-muted-foreground`} role="status">Loading prices by website type…</p>}
    {data && <form className="space-y-5" onSubmit={(event) => void save(event)}>
      {warnings.length > 0 && <div className="flex gap-3 rounded-card border border-warning/30 bg-warning-soft p-4 text-sm text-warning" role="alert">
        <AlertTriangle aria-hidden="true" className="mt-0.5 shrink-0" size={16}/>
        <div><p className="font-semibold">Business Plus costs less than Professional</p><ul className="mt-1 space-y-0.5">{warnings.map((warning) => <li key={`${warning.categoryKey}:${warning.period}`}>{warning.categoryKey === "default" ? "Default price" : categoryLabel(warning.categoryKey)} · {periodLabel(warning.period).toLowerCase()}: Business Plus {etb(warning.businessPlus)}, Professional {etb(warning.professional)}</li>)}</ul></div>
      </div>}
      {commercialPlanKeys.map((planKey) => {
        const breakdown = customerBreakdown(data, planKey);
        const checkout = data.checkout.find((row) => row.planKey === planKey);
        const defaults = { monthly: defaultPriceFor(pricing, planKey, "monthly"), annual: defaultPriceFor(pricing, planKey, "annual") };
        const hasDefault = defaults.monthly !== undefined || defaults.annual !== undefined;
        return <article aria-labelledby={`category-plan-${planKey}`} className={cx(card, "overflow-hidden")} key={planKey}>
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-border px-4 py-4 sm:px-5">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2"><h3 className="text-base font-semibold" id={`category-plan-${planKey}`}>{commercialPlanNames[planKey]}</h3><code className="rounded-md border border-border bg-muted px-1.5 text-xs text-muted-foreground">{planKey}</code></div>
              <p className="mt-1 text-sm text-muted-foreground">{breakdown.total} active {breakdown.total === 1 ? "customer" : "customers"}</p>
              <p className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">{accountCategoryKeys.map((key) => <span key={key}>{categoryLabel(key)} <strong className="font-semibold text-foreground">{breakdown.byCategory[key]}</strong></span>)}<span>No type yet <strong className="font-semibold text-foreground">{breakdown.noType}</strong></span>{breakdown.needsReview > 0 && <span className="text-warning">Needs review <strong className="font-semibold">{breakdown.needsReview}</strong></span>}</p>
            </div>
            {checkout && <div aria-label={`${commercialPlanNames[planKey]} checkout availability`} className="flex flex-wrap items-center gap-x-4 gap-y-2" role="group">
              <span className="text-xs font-medium text-muted-foreground">Checkout</span>
              {recurringPeriods.map((period) => {
                const enabled = period === "monthly" ? checkout.monthlyCheckoutEnabled : checkout.annualCheckoutEnabled;
                return <button aria-checked={enabled} className="inline-flex min-h-9 items-center gap-2 text-sm font-medium disabled:opacity-50 pointer-coarse:min-h-11" disabled={Boolean(busy)} key={period} onClick={() => setCheckoutEdit({ planKey, period, enable: !enabled, reason: "" })} role="switch" type="button">
                  <span aria-hidden="true" className={cx("relative h-5 w-9 rounded-full transition-colors", enabled ? "bg-brass" : "bg-border-strong")}><span className={cx("absolute top-0.5 size-4 rounded-full bg-card shadow transition-all", enabled ? "left-[18px]" : "left-0.5")}/></span>
                  {periodLabel(period)}
                </button>;
              })}
            </div>}
          </div>
          {checkoutEdit?.planKey === planKey && <div aria-label="Confirm checkout change" className="flex flex-wrap items-end gap-3 border-b border-border bg-surface-secondary px-4 py-3 sm:px-5" role="group">
            <label className="min-w-0 flex-1 basis-64 text-sm font-medium">{checkoutEdit.enable ? "Turn on" : "Turn off"} {periodLabel(checkoutEdit.period).toLowerCase()} checkout for {commercialPlanNames[planKey]}. Reason
              <input autoFocus className={cx(controlClassName, "mt-1.5 block min-h-10 font-normal")} maxLength={500} onChange={(event) => setCheckoutEdit({ ...checkoutEdit, reason: event.target.value })} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); void saveCheckout(); } }} value={checkoutEdit.reason}/></label>
            <div className="flex gap-2"><button className={buttonClassName({ variant: "secondary" })} onClick={() => setCheckoutEdit(null)} type="button">Cancel</button><button className={buttonClassName()} disabled={busy === "checkout" || !checkoutEdit.reason.trim()} onClick={() => void saveCheckout()} type="button">{busy === "checkout" ? "Saving…" : "Confirm"}</button></div>
            <p className="basis-full text-xs text-muted-foreground">{checkoutEdit.enable ? "Customers can choose this billing period again when they request the plan." : "New requests for this billing period are blocked. Renewals of existing subscriptions are not affected."}</p>
          </div>}
          {!hasDefault && <p className="border-b border-border px-4 py-3 text-sm text-muted-foreground sm:px-5">No default price is set, so {commercialPlanNames[planKey]} has no price for any website type.</p>}
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm max-md:hidden">
              <thead className="bg-surface-secondary text-xs text-muted-foreground"><tr><th className="px-4 py-2.5 font-medium sm:px-5" scope="col">Website type</th>{recurringPeriods.map((period) => <th className="px-3 py-2.5 font-medium" key={period} scope="col">{periodLabel(period)} (ETB)</th>)}<th className="px-3 py-2.5 font-medium" scope="col">Yearly saving</th><th className="px-4 py-2.5 sm:px-5" scope="col"><span className="sr-only">Actions</span></th></tr></thead>
              <tbody className="divide-y divide-border">
                <tr><th className="px-4 py-3 font-normal sm:px-5" scope="row"><TypeName icon={Layers} name="Default" detail="Used when a website type has no price of its own"/></th>{recurringPeriods.map((period) => <td className="px-3 py-3 font-semibold tabular-nums" key={period}>{etb(defaults[period])}</td>)}<td className="px-3 py-3"><Saving monthly={defaults.monthly} yearly={defaults.annual}/></td><td className="px-4 py-3 text-right text-xs text-muted-foreground sm:px-5">Edit in plan prices above</td></tr>
                {accountCategoryKeys.map((categoryKey) => <CategoryRow categoryKey={categoryKey} defaults={defaults} draft={draft} key={categoryKey} onChange={setValue} planKey={planKey} disabled={Boolean(busy)} layout="table"/>)}
              </tbody>
            </table>
            <ul className="divide-y divide-border md:hidden">
              <li className="grid gap-2 px-4 py-3"><TypeName icon={Layers} name="Default" detail="Used when a website type has no price of its own"/><p className="text-sm"><span className="font-semibold">{etb(defaults.monthly)}</span> / month · <span className="font-semibold">{etb(defaults.annual)}</span> / year</p></li>
              {accountCategoryKeys.map((categoryKey) => <CategoryRow categoryKey={categoryKey} defaults={defaults} draft={draft} key={categoryKey} onChange={setValue} planKey={planKey} disabled={Boolean(busy)} layout="list"/>)}
            </ul>
          </div>
        </article>;
      })}
      <div className={cx(card, "flex flex-wrap items-end gap-3 p-4 sm:p-5", dirty && "sticky bottom-3 z-10 shadow-overlay")}>
        <label className="min-w-0 flex-1 basis-64 text-sm font-medium">Reason for price change
          <input className={cx(controlClassName, "mt-1.5 block min-h-10 font-normal")} disabled={!dirty} maxLength={500} onChange={(event) => setReason(event.target.value)} placeholder={dirty ? "For example: 2027 pricing" : "Change a price to add a reason"} value={reason}/></label>
        <div className="flex flex-wrap items-center gap-2">
          <span aria-live="polite" className="text-sm text-muted-foreground">{changes.invalid.length ? `${changes.invalid.length} invalid ${changes.invalid.length === 1 ? "amount" : "amounts"}` : dirty ? `${changes.updates.length} unsaved ${changes.updates.length === 1 ? "change" : "changes"}` : "No unsaved changes"}</span>
          <button className={buttonClassName({ variant: "secondary" })} disabled={!dirty || Boolean(busy)} onClick={() => { setDraft(original); setReason(""); setError(""); }} type="button">Discard</button>
          <button className={buttonClassName()} disabled={!dirty || Boolean(busy) || changes.invalid.length > 0 || !reason.trim()} type="submit">{busy === "save" ? "Saving…" : "Save prices"}</button>
        </div>
      </div>
      <section className={cx(card, "overflow-hidden")} aria-labelledby="category-price-history">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-5"><h3 className="text-[15px] font-semibold" id="category-price-history">Website type price changes</h3><button className={buttonClassName({ variant: "ghost", size: "sm" })} onClick={() => setShowHistory((value) => !value)} type="button"><History aria-hidden="true" size={14}/>{showHistory ? "Hide" : `Show ${data.audit.length}`}</button></div>
        {showHistory && (data.audit.length ? <ol className="divide-y divide-border border-t border-border">{data.audit.map((event) => <li className="grid gap-0.5 px-4 py-3 text-sm sm:px-5" key={event.id}><span><span className="font-medium">{commercialPlanNames[event.planKey]} · {categoryLabel(event.categoryKey)} · {periodLabel(event.billingPeriod).toLowerCase()}</span>: {event.previousAmount === null ? "Default" : etb(event.previousAmount)} → <strong>{event.newAmount === null ? "Default" : etb(event.newAmount)}</strong></span><span className="text-xs text-muted-foreground">{event.reason} · {event.adminName ?? "Admin"} · {new Date(event.occurredAt).toLocaleString()}</span></li>)}</ol> : <p className="border-t border-border px-4 py-3 text-sm text-muted-foreground sm:px-5">No website type prices have been changed yet.</p>)}
      </section>
    </form>}
  </section>;
}

function TypeName({ icon: Icon, name, detail }: { icon: LucideIcon; name: string; detail: string }) {
  return <span className="flex min-w-0 items-center gap-3"><span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-control border border-border bg-surface-secondary text-muted-foreground"><Icon size={15}/></span><span className="min-w-0"><span className="block font-medium text-foreground">{name}</span><span className="block text-xs text-muted-foreground">{detail}</span></span></span>;
}

function Saving({ monthly, yearly }: { monthly: number | undefined; yearly: number | undefined }) {
  const percent = yearlySavingPercent(monthly, yearly);
  return percent === null ? <span className="text-xs text-muted-foreground">—</span> : <Badge tone="success">Save {percent}%</Badge>;
}

function CategoryRow({ planKey, categoryKey, defaults, draft, onChange, disabled, layout }: {
  planKey: CommercialPlanKey; categoryKey: AccountCategoryKey; defaults: Record<RecurringBillingPeriod, number | undefined>; draft: CategoryPriceDraft;
  onChange: (key: ReturnType<typeof categoryPriceKey>, value: string) => void; disabled: boolean; layout: "table" | "list";
}) {
  const keys = { monthly: categoryPriceKey(planKey, categoryKey, "monthly"), annual: categoryPriceKey(planKey, categoryKey, "annual") };
  const ownPrice = recurringPeriods.some((period) => typeof parseCategoryAmount(draft[keys[period]]) === "number");
  const name = categoryLabel(categoryKey);
  const label = <TypeName icon={categoryIcons[categoryKey]} name={name} detail={ownPrice ? "Own price" : "Uses default"}/>;
  const field = (period: RecurringBillingPeriod) => {
    const value = draft[keys[period]] ?? "";
    const invalid = parseCategoryAmount(value) === undefined;
    const noDefault = defaults[period] === undefined;
    return <label className="flex min-w-0 items-stretch overflow-hidden rounded-control border border-input bg-card focus-within:border-ring has-[:disabled]:opacity-60" title={noDefault ? `Set a default ${periodLabel(period).toLowerCase()} price first` : undefined}>
      <span className="grid shrink-0 place-items-center whitespace-nowrap border-r border-input bg-surface-secondary px-2 text-[11px] font-semibold text-muted-foreground">ETB</span>
      <span className="sr-only">{`${name} ${periodLabel(period).toLowerCase()} price`}</span>
      <input aria-invalid={invalid || undefined} className={cx("min-h-10 w-full min-w-0 bg-transparent px-2.5 text-right text-sm tabular-nums outline-none placeholder:text-muted-foreground/70", invalid && "text-danger")} disabled={disabled || (noDefault && !value)} inputMode="decimal" onChange={(event) => onChange(keys[period], event.target.value)} placeholder={defaults[period] === undefined ? "No default" : number.format(defaults[period])} value={value}/>
    </label>;
  };
  const reset = ownPrice && <button className="inline-flex min-h-9 items-center gap-1.5 whitespace-nowrap rounded-control px-2 text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-50" disabled={disabled} onClick={() => { onChange(keys.monthly, ""); onChange(keys.annual, ""); }} type="button"><RotateCcw aria-hidden="true" size={14}/>Use default</button>;
  const saving = <Saving monthly={effectiveCategoryPrice(defaults.monthly, draft[keys.monthly])} yearly={effectiveCategoryPrice(defaults.annual, draft[keys.annual])}/>;
  if (layout === "list") return <li className="grid gap-2.5 px-4 py-3"><div className="flex items-center justify-between gap-2">{label}{reset}</div><div className="grid grid-cols-2 gap-2">{recurringPeriods.map((period) => <div className="min-w-0" key={period}><p className="mb-1 text-xs text-muted-foreground">{periodLabel(period)}</p>{field(period)}</div>)}</div>{yearlySavingPercent(effectiveCategoryPrice(defaults.monthly, draft[keys.monthly]), effectiveCategoryPrice(defaults.annual, draft[keys.annual])) !== null && <div>{saving}</div>}</li>;
  return <tr><th className="px-4 py-3 font-normal sm:px-5" scope="row">{label}</th>{recurringPeriods.map((period) => <td className="w-44 px-3 py-2" key={period}>{field(period)}</td>)}<td className="px-3 py-3">{saving}</td><td className="px-4 py-3 text-right sm:px-5">{reset}</td></tr>;
}
