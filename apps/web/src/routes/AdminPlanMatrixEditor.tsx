import { useEffect, useRef, type KeyboardEvent, type ReactNode } from "react";
import { Check, CircleMinus, Save, X } from "lucide-react";
import { isRegisteredEntitlementValue, type PlanEntitlementFeatureKey, type PlanEntitlementValue, type PlanKey } from "@habesha/contracts";
import type { fetchPlanEntitlements } from "@/features/admin/entitlementApi";
import { buttonClassName } from "@/components/ui/button";
import { controlClassName } from "@/components/ui/field";
import { cx } from "@/lib/cx";
import { groupPlanFeatures, planFeatureName } from "./adminPlanMatrix.js";

type PlanResponse = Awaited<ReturnType<typeof fetchPlanEntitlements>>;
type Drafts = Partial<Record<PlanKey, Partial<Record<PlanEntitlementFeatureKey, PlanEntitlementValue>>>>;
const columns = "sm:grid-cols-[minmax(10rem,1fr)_repeat(3,minmax(0,1fr))]";

/** The plan comparison as a pop-up where every value of every plan can be changed and saved together. */
export function PlanMatrixEditor({ features, plans, drafts, planName, unsaved, reason, busy, error, onChange, onReason, onSave, onClose, children }: {
  features: PlanResponse["features"]; plans: PlanResponse["plans"]; drafts: Drafts; planName: (planKey: PlanKey) => string;
  unsaved: number; reason: string; busy: boolean; error: string;
  onChange: (planKey: PlanKey, key: PlanEntitlementFeatureKey, value: PlanEntitlementValue) => void;
  onReason: (reason: string) => void; onSave: () => void; onClose: () => void; children?: ReactNode;
}) {
  const dialogRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const before = document.activeElement;
    const overflow = document.documentElement.style.overflow;
    document.documentElement.style.overflow = "hidden";
    dialogRef.current?.focus();
    return () => { document.documentElement.style.overflow = overflow; if (before instanceof HTMLElement && before.isConnected) before.focus(); };
  }, []);
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape" && !event.defaultPrevented) { event.preventDefault(); onClose(); return; }
    if (event.key !== "Tab") return;
    const items = [...(dialogRef.current?.querySelectorAll<HTMLElement>("button:not(:disabled), input:not(:disabled), select, summary") ?? [])].filter((item) => item.getClientRects().length > 0);
    const first = items[0]; const last = items.at(-1);
    if (event.shiftKey && (document.activeElement === first || document.activeElement === dialogRef.current)) { event.preventDefault(); last?.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
  };

  return <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 sm:p-5" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }} role="presentation">
    <section aria-labelledby="plan-editor-title" aria-modal="true" className="flex h-full w-full max-w-5xl flex-col overflow-hidden border border-border bg-card text-foreground shadow-overlay outline-none sm:h-auto sm:max-h-full sm:rounded-sheet" onKeyDown={onKeyDown} ref={dialogRef} role="dialog" tabIndex={-1}>
      <header className="flex shrink-0 items-start justify-between gap-3 px-4 py-4 sm:px-6">
        <div className="min-w-0"><h2 className="text-xl font-bold tracking-[-0.02em]" id="plan-editor-title">Edit plans</h2><p className="mt-1 text-sm text-muted-foreground">Changes apply to new subscription periods. Current periods keep what they were sold with.</p></div>
        <button aria-label="Close" className={buttonClassName({ variant: "ghost", size: "sm", className: "shrink-0 px-2" })} disabled={busy} onClick={onClose} type="button"><X aria-hidden="true" size={18}/></button>
      </header>
      <div className={cx("grid shrink-0 grid-cols-3 gap-2 overflow-hidden [scrollbar-gutter:stable] border-y border-border bg-surface-secondary px-4 py-3 text-center text-xs font-semibold sm:gap-4 sm:px-6 sm:text-sm", columns)}><span className="hidden text-left sm:block">Included features and allowances</span>{plans.map((plan) => <span key={plan.planKey}>{planName(plan.planKey)}</span>)}</div>
      <div className="min-h-0 flex-1 space-y-6 overflow-y-auto [scrollbar-gutter:stable] overscroll-contain px-4 py-5 sm:px-6">
        {groupPlanFeatures(features).map((group) => <section aria-label={group.title} key={group.title}>
          <h3 className="text-sm font-semibold">{group.title}</h3>
          <div className="mt-2 divide-y divide-border border-y border-border">{group.features.map((feature) => <div className={cx("grid gap-2 py-3 sm:items-center sm:gap-4", columns)} key={feature.key}>
            <h4 className="text-sm font-medium">{planFeatureName(feature)}</h4>
            <div className="grid grid-cols-3 gap-2 sm:contents">{plans.map((plan) => {
              const saved = plan.features.find((item) => item.key === feature.key)?.value;
              const value = drafts[plan.planKey]?.[feature.key];
              if (value === undefined) return <span className="text-center text-xs text-muted-foreground" key={plan.planKey}>Not configured</span>;
              const name = `${planFeatureName(feature)}, ${planName(plan.planKey)}`;
              const change = (next: PlanEntitlementValue) => onChange(plan.planKey, feature.key, next);
              return <div className={cx("min-w-0 rounded-control", value !== saved && "ring-2 ring-primary ring-offset-2 ring-offset-card")} key={plan.planKey}>{feature.valueType === "boolean"
                ? <button aria-checked={value === true} aria-label={name} className={cx("flex min-h-11 w-full items-center justify-center gap-1.5 rounded-control border px-1.5 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:text-sm", value === true ? "border-brass/30 bg-brass-soft text-accent-foreground" : "border-border bg-card text-muted-foreground hover:bg-muted")} disabled={busy} onClick={() => change(value !== true)} role="switch" type="button">{value === true ? <Check aria-hidden="true" className="shrink-0" size={15}/> : <CircleMinus aria-hidden="true" className="shrink-0 max-sm:hidden" size={15}/>}{value === true ? "Included" : "Not included"}</button>
                : <LimitField busy={busy} invalid={!isRegisteredEntitlementValue(feature.key, value)} name={name} onChange={change} saved={saved} value={value}/>}</div>;
            })}</div>
          </div>)}</div>
        </section>)}
        {children}
      </div>
      <footer className="shrink-0 border-t border-border px-4 py-3.5 sm:px-6">
        {error && <p className="mb-3 rounded-control border border-danger/30 bg-danger-soft p-3 text-sm text-danger" role="alert">{error}</p>}
        <div className="flex flex-wrap items-end gap-3">
          <label className="min-w-0 flex-1 basis-60 text-sm font-medium">Reason for change <span className="font-normal text-muted-foreground">(optional)</span><input className={cx(controlClassName, "mt-1.5 block min-h-10 font-normal")} disabled={busy} maxLength={500} onChange={(event) => onReason(event.target.value)} value={reason}/></label>
          <div className="flex gap-2 max-sm:w-full max-sm:[&>button]:flex-1"><button className={buttonClassName({ variant: "secondary" })} disabled={busy} onClick={onClose} type="button">Cancel</button><button className={buttonClassName()} disabled={busy || !unsaved} onClick={onSave} type="button"><Save aria-hidden="true" size={15}/>{busy ? "Saving…" : unsaved ? `Save ${unsaved} ${unsaved === 1 ? "change" : "changes"}` : "No changes yet"}</button></div>
        </div>
      </footer>
    </section>
  </div>;
}

function LimitField({ name, value, saved, invalid, busy, onChange }: { name: string; value: PlanEntitlementValue; saved: PlanEntitlementValue | undefined; invalid: boolean; busy: boolean; onChange: (value: PlanEntitlementValue) => void }) {
  const unlimited = value === null;
  // Switching Unlimited off brings back the saved number, or starts at 1.
  const start = typeof saved === "number" ? saved : 1;
  return <div className="grid gap-1.5 lg:grid-cols-[minmax(0,1fr)_auto]">
    <input aria-invalid={invalid || undefined} aria-label={name} className={cx(controlClassName, "min-h-11 min-w-0 text-center tabular-nums", invalid && "border-danger")} disabled={busy || unlimited} min="0" onChange={(event) => onChange(event.target.value === "" ? Number.NaN : Number(event.target.value))} placeholder={unlimited ? "No limit" : ""} step="1" type="number" value={typeof value === "number" && !Number.isNaN(value) ? value : ""}/>
    <button aria-label={`${name}, unlimited`} aria-pressed={unlimited} className={cx("min-h-9 rounded-control border px-2 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring lg:min-h-11", unlimited ? "border-brass/30 bg-brass-soft text-accent-foreground" : "border-border bg-card text-muted-foreground hover:bg-muted")} disabled={busy} onClick={() => onChange(unlimited ? start : null)} type="button">Unlimited</button>
  </div>;
}
