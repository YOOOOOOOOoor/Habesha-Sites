import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { notify, reportFormErrors } from "@/lib/notify";
import { Check, CircleMinus, Clock3, History, Layers3, Save, ShieldCheck } from "lucide-react";
import { BaseSelect } from "@/components/ui/select";
import {
  PLAN_ENTITLEMENT_FEATURES,
  isRegisteredEntitlementValue,
  type CustomerEntitlementOverride,
  type CustomerEntitlementAuditEvent,
  type EntitlementAuditEvent,
  type EntitlementOverride,
  type PlanEntitlementFeatureKey,
  type PlanEntitlementValue,
  type PlanKey,
} from "@habesha/contracts";
import {
  cancelCustomerEntitlementOverride,
  cancelEntitlementOverride,
  createCustomerEntitlementOverride,
  createEntitlementOverride,
  fetchCustomerEntitlementAudit,
  fetchCustomerEntitlementOverrides,
  fetchEntitlementAudit,
  fetchEntitlementOverrides,
  fetchPlanEntitlements,
  updateCustomerEntitlementOverride,
  updateEntitlementOverride,
  updatePlanEntitlements,
  fetchPlanConfigurations,
  schedulePlanConfiguration,
  cancelPlanConfiguration,
} from "@/features/admin/entitlementApi";
import { fetchAdminCustomers } from "@/features/admin/adminApi";
import { AdminPlanOverviewCards } from "./AdminPlanAvailabilityPanel";

type PlanResponse = Awaited<ReturnType<typeof fetchPlanEntitlements>>;
type ManagedOverride = EntitlementOverride | CustomerEntitlementOverride;
type CombinedAuditEvent = EntitlementAuditEvent | CustomerEntitlementAuditEvent;
type PlanDrafts = Partial<Record<PlanKey, Record<PlanEntitlementFeatureKey, PlanEntitlementValue>>>;
type Tab = "plans" | "overrides" | "history";
const commercialPlanLabels: Partial<Record<PlanKey, string>> = {
  free: "Essential",
  basic: "Professional",
  premium: "Business Plus",
};
const PLAN_FEATURE_GROUPS = [
  { title: "Website experience", description: "Tools for shaping the public website.", keys: ["custom_pages", "advanced_design", "remove_branding"] },
  { title: "Insights and engagement", description: "Customer interaction and website insights.", keys: ["visitor_analytics", "customer_reviews"] },
  { title: "Support", description: "Service level included with the plan.", keys: ["priority_support"] },
  { title: "Usage allowances", description: "Maximum resources available to a customer.", keys: ["website_limit", "menu_item_limit", "menu_category_limit", "gallery_image_limit", "team_member_limit"] },
] as const satisfies readonly { title: string; description: string; keys: readonly PlanEntitlementFeatureKey[] }[];
const comparisonLimitUnits: Partial<Record<PlanEntitlementFeatureKey, { one: string; many: string }>> = {
  website_limit: { one: "website", many: "websites" },
  menu_item_limit: { one: "menu item", many: "menu items" },
  menu_category_limit: { one: "menu category", many: "menu categories" },
  gallery_image_limit: { one: "gallery image", many: "gallery images" },
  team_member_limit: { one: "team member", many: "team members" },
};
function planLabel(key: PlanKey, plans?: PlanResponse["plans"]): string {
  return commercialPlanLabels[key] ?? plans?.find((plan) => plan.planKey === key)?.displayName ?? key.replaceAll("_", " ").replace(/\b\w/gu, (letter) => letter.toUpperCase());
}

function formatValue(value: PlanEntitlementValue): string {
  if (value === null) return "Unlimited";
  if (typeof value === "boolean") return value ? "Enabled" : "Disabled";
  return new Intl.NumberFormat().format(value);
}
export function mergePlanEntitlementDrafts(current: PlanDrafts, plans: PlanResponse["plans"]): PlanDrafts {
  return Object.fromEntries(plans.map((plan) => [
    plan.planKey,
    current[plan.planKey] ?? Object.fromEntries(plan.features.map((item) => [item.key, item.value])),
  ])) as PlanDrafts;
}
export function entitlementOverrideScopeLabel(item: ManagedOverride, plans: PlanResponse["plans"]): string {
  return "customerUserId" in item
    ? `Customer · ${item.customerDisplayName ?? item.customerEmail ?? item.customerUserId}`
    : `Plan · ${planLabel(item.planKey, plans)}`;
}
function localDateTime(value: string): string {
  const date = new Date(value);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}T${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}
function dateValue(value: string): string { return new Date(value).toLocaleString(); }

export function AdminPlanFeaturesPage() {
  const [tab, setTab] = useState<Tab>("plans");
  const [data, setData] = useState<PlanResponse>();
  const [drafts, setDrafts] = useState<PlanDrafts>({});
  const [overrides, setOverrides] = useState<ManagedOverride[]>([]);
  const [statusFilter, setStatusFilter] = useState("");
  const [audit, setAudit] = useState<{ events: CombinedAuditEvent[]; limit: number; offset: number }>();
  const [auditOffset, setAuditOffset] = useState(0);
  const [auditPlan, setAuditPlan] = useState<PlanKey | "">("");
  const [auditFeature, setAuditFeature] = useState<PlanEntitlementFeatureKey | "">("");
  const [loading, setLoading] = useState(true);
  const [savingKey, setSavingKey] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [planReason, setPlanReason] = useState("");
  const [planEditorKey, setPlanEditorKey] = useState<PlanKey>("free");
  const [planEditing, setPlanEditing] = useState(false);
  const [configurations,setConfigurations]=useState<Awaited<ReturnType<typeof fetchPlanConfigurations>>["configurations"]>([]);
  const [configurationDate,setConfigurationDate]=useState("");
  const [configurationReason,setConfigurationReason]=useState("");
  const [configurationCancelReason,setConfigurationCancelReason]=useState("");
  const [overridePlan, setOverridePlan] = useState<PlanKey>("free");
  const [overrideScope, setOverrideScope] = useState<"plan" | "customer">("plan");
  const [customerSearch, setCustomerSearch] = useState("");
  const [customerOptions, setCustomerOptions] = useState<Array<{id:string;displayName:string;email:string}>>([]);
  const [overrideCustomerId, setOverrideCustomerId] = useState("");
  const [overrideFeature, setOverrideFeature] = useState<PlanEntitlementFeatureKey>("custom_pages");
  const [overrideValue, setOverrideValue] = useState<PlanEntitlementValue>(true);
  const [overrideStart, setOverrideStart] = useState(() => localDateTime(new Date().toISOString()));
  const [overrideExpiry, setOverrideExpiry] = useState(() => { const date = new Date(Date.now() + 30 * 86400000); return localDateTime(date.toISOString()); });
  const [overrideReason, setOverrideReason] = useState("");
  const [editing, setEditing] = useState<ManagedOverride>();
  const [editValue, setEditValue] = useState<PlanEntitlementValue>(true);
  const [editStart, setEditStart] = useState("");
  const [editExpiry, setEditExpiry] = useState("");
  const [editReason, setEditReason] = useState("");

  const featureMap = useMemo(() => new Map(PLAN_ENTITLEMENT_FEATURES.map((feature) => [feature.key, feature])), []);
  const loadPlans = useCallback(async () => {
    const result = await fetchPlanEntitlements();
    setData(result);
    setDrafts((current) => mergePlanEntitlementDrafts(current, result.plans));
  }, []);
  const loadConfigurations=useCallback(async()=>{const result=await fetchPlanConfigurations();setConfigurations(result.configurations);},[]);
  const loadOverrides = useCallback(async () => {
    const [plans,customers] = await Promise.all([
      fetchEntitlementOverrides({ ...(statusFilter ? { status: statusFilter } : {}), limit: 100, offset: 0 }),
      fetchCustomerEntitlementOverrides({ ...(statusFilter ? { status: statusFilter } : {}), limit: 100, offset: 0 }),
    ]);
    setOverrides([...plans.overrides,...customers.overrides].sort((a,b)=>Date.parse(b.createdAt)-Date.parse(a.createdAt)));
  }, [statusFilter]);
  const loadAudit = useCallback(async () => {
    const [planEvents,customerEvents] = await Promise.all([
      fetchEntitlementAudit({ ...(auditPlan ? { planKey: auditPlan } : {}), ...(auditFeature ? { featureKey: auditFeature } : {}), limit: 25, offset: auditOffset }),
      auditPlan ? Promise.resolve({events:[],limit:25,offset:auditOffset}) : fetchCustomerEntitlementAudit({ ...(auditFeature ? { featureKey: auditFeature } : {}), limit:25, offset:auditOffset }),
    ]);
    const events=[...planEvents.events,...customerEvents.events].sort((a,b)=>Date.parse(b.occurredAt)-Date.parse(a.occurredAt)).slice(0,25);
    setAudit({events,limit:25,offset:auditOffset});
  }, [auditPlan, auditFeature, auditOffset]);
  const load = useCallback(async () => {
    setLoading(true); setError("");
    try { await Promise.all([loadPlans(), loadConfigurations(), loadOverrides(), loadAudit()]); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Plan management could not be loaded."); }
    finally { setLoading(false); }
  }, [loadPlans, loadConfigurations, loadOverrides, loadAudit]);
  useEffect(() => { void load(); }, [load]);

  const searchCustomers = async () => {
    try {
      const result=await fetchAdminCustomers({q:customerSearch.trim()||undefined,limit:50,offset:0});
      setCustomerOptions(result.customers.map(({id,displayName,email})=>({id,displayName,email})));
      if(!result.customers.some(({id})=>id===overrideCustomerId))setOverrideCustomerId("");
    } catch(cause) { notify.failure(cause, "Customers could not be searched.", { retry: () => void searchCustomers() }); }
  };

  const savePlanChanges = async () => {
    if (!data) return;
    const plan = data.plans.find((entry) => entry.planKey === planEditorKey);
    const draft = drafts[planEditorKey];
    if (!plan || !draft) return;
    const changes = plan.features.filter((item) => draft[item.key] !== item.value).map((item) => ({ key: item.key, value: draft[item.key]! }));
    if (!changes.length) return;
    if (changes.some(({ key, value }) => !isRegisteredEntitlementValue(key, value))) {
      const message = "Review the highlighted limits. Values must be whole numbers at zero or above, or Unlimited.";
      setError(message);
      reportFormErrors([{ element: document.querySelector<HTMLElement>("input[aria-invalid='true']"), invalid: true }], message);
      return;
    }
    setSavingKey("plan-batch"); setError(""); setNotice("");
    try {
      await updatePlanEntitlements(planEditorKey, changes.map(({ key, value }) => ({ featureKey: key, value })), planReason.trim() || undefined);
      await Promise.all([loadPlans(), loadAudit()]);
      setPlanReason("");
      setNotice(`${changes.length} ${changes.length === 1 ? "setting" : "settings"} saved for ${plan.displayName}.`);
    } catch (cause) {
      notify.failure(cause, "Plan settings could not be saved.", { retry: () => void savePlanChanges() });
    } finally { setSavingKey(""); }
  };

  const scheduleConfiguration=async()=>{
    if(!data||!configurationDate||!configurationReason.trim())return;
    const plan=data.plans.find(item=>item.planKey===planEditorKey);const draft=drafts[planEditorKey];if(!plan||!draft)return;
    const websiteLimit=draft.website_limit;if(typeof websiteLimit!=="number"&&websiteLimit!==null){setError("Website limit is invalid.");notify.error("Website limit is invalid.");return;}
    setSavingKey("configuration-schedule");setError("");setNotice("");
    try{await schedulePlanConfiguration(planEditorKey,{displayName:plan.displayName,websiteLimit,features:draft,effectiveAt:new Date(configurationDate).toISOString(),reason:configurationReason.trim()});await loadConfigurations();setConfigurationReason("");setNotice("Plan configuration scheduled.");}
    catch(cause){notify.failure(cause,"Configuration could not be scheduled.",{retry:()=>void scheduleConfiguration()});}finally{setSavingKey("");}
  };
  const cancelScheduledConfiguration=async(id:string)=>{if(!configurationCancelReason.trim()){setError("Enter a reason before cancelling a scheduled configuration.");notify.error("Enter a reason before cancelling a scheduled configuration.");return;}setSavingKey(id);setError("");try{await cancelPlanConfiguration(id,configurationCancelReason.trim());await loadConfigurations();setConfigurationCancelReason("");setNotice("Scheduled configuration cancelled.");}catch(cause){notify.failure(cause,"Configuration could not be cancelled.",{retry:()=>void cancelScheduledConfiguration(id)});}finally{setSavingKey("");}};

  const submitOverride = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setError(""); setNotice("");
    if(overrideScope==="customer"&&!overrideCustomerId){const message="Select a customer before creating this override.";setError(message);notify.error(message);return;}
    setSavingKey("override-create");
    try {
      const common={featureKey:overrideFeature,value:overrideValue,startsAt:new Date(overrideStart).toISOString(),expiresAt:new Date(overrideExpiry).toISOString(),reason:overrideReason.trim()};
      if(overrideScope==="customer") {
        if(!overrideCustomerId)throw new Error("Select a customer before creating this override.");
        const saved=await createCustomerEntitlementOverride({...common,customerUserId:overrideCustomerId});
        setNotice(`Customer override created with ${saved.status} status.`);
      } else {
        const saved=await createEntitlementOverride({...common,planKey:overridePlan});
        setNotice(`Plan override created with ${saved.status} status.`);
      }
      await Promise.all([loadOverrides(), loadAudit()]);
      setOverrideReason("");
    } catch (cause) { notify.failure(cause, "The temporary override could not be created."); }
    finally { setSavingKey(""); }
  };
  const beginEdit = (item: ManagedOverride) => { setEditing(item); setEditValue(item.value); setEditStart(localDateTime(item.startsAt)); setEditExpiry(localDateTime(item.expiresAt)); setEditReason(item.reason ?? ""); };
  const saveOverrideEdit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); if (!editing) return;
    setSavingKey(editing.id); setError(""); setNotice("");
    try {
      const changes={value:editValue,startsAt:new Date(editStart).toISOString(),expiresAt:new Date(editExpiry).toISOString(),reason:editReason.trim()};
      if("customerUserId" in editing)await updateCustomerEntitlementOverride(editing.id,changes);
      else await updateEntitlementOverride(editing.id,changes);
      await Promise.all([loadOverrides(), loadAudit()]); setEditing(undefined); setNotice("Temporary override updated.");
    }
    catch (cause) { notify.failure(cause, "The override could not be updated."); }
    finally { setSavingKey(""); }
  };
  const cancelOverride = async (item: ManagedOverride) => {
    const scope="customerUserId" in item ? `customer ${item.customerDisplayName ?? item.customerEmail ?? item.customerUserId}` : planLabel(item.planKey,data?.plans);
    const reason=window.prompt(`Enter a reason for cancelling the ${item.featureKey.replaceAll("_"," ")} override for ${scope}.`);
    if(reason===null)return;
    if(!reason.trim()){setError("A cancellation reason is required.");notify.error("A cancellation reason is required.");return;}
    setSavingKey(item.id); setError(""); setNotice("");
    try {
      if("customerUserId" in item)await cancelCustomerEntitlementOverride(item.id,reason.trim());
      else await cancelEntitlementOverride(item.id,reason.trim());
      await Promise.all([loadOverrides(), loadAudit()]); setNotice("Override cancelled.");
    }
    catch (cause) { notify.failure(cause, "The override could not be cancelled."); }
    finally { setSavingKey(""); }
  };

  const selectedFeature = featureMap.get(overrideFeature)!;
  const selectedPlan = data?.plans.find((plan) => plan.planKey === planEditorKey);
  const selectedDraft = drafts[planEditorKey];
  const changedKeys = selectedPlan?.features.filter((item) => selectedDraft?.[item.key] !== item.value).map((item) => item.key) ?? [];
  const changedCountByPlan = useMemo(() => Object.fromEntries((data?.plans ?? []).map((plan) => [
    plan.planKey,
    drafts[plan.planKey] ? plan.features.filter((item) => drafts[plan.planKey]![item.key] !== item.value).length : 0,
  ])) as Partial<Record<PlanKey, number>>, [data, drafts]);
  const totalUnsavedPlanChanges = Object.values(changedCountByPlan).reduce((sum, count) => sum + (count ?? 0), 0);
  useEffect(() => {
    if (totalUnsavedPlanChanges === 0) return;
    const warnBeforeLeaving = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warnBeforeLeaving);
    return () => window.removeEventListener("beforeunload", warnBeforeLeaving);
  }, [totalUnsavedPlanChanges]);
  const editFeature = (key: PlanEntitlementFeatureKey, value: PlanEntitlementValue) => setDrafts((current) => ({ ...current, [planEditorKey]: { ...current[planEditorKey], [key]: value } }));
  const cancelPlanChanges = () => {
    if (!selectedPlan) return;
    if (changedKeys.length && !window.confirm(`Discard ${changedKeys.length} unsaved ${changedKeys.length === 1 ? "change" : "changes"} to ${planLabel(selectedPlan.planKey)}?`)) return;
    setDrafts((current) => ({ ...current, [planEditorKey]: Object.fromEntries(selectedPlan.features.map((item) => [item.key, item.value])) }));
    setPlanReason(""); setError(""); setNotice("");
  };
  const renderValueEditor = (definition: { key: PlanEntitlementFeatureKey; label: string; valueType: "boolean" | "limit" }, value: PlanEntitlementValue, onChange: (next: PlanEntitlementValue) => void) => definition.valueType === "boolean" ? <BaseSelect ariaLabel={definition.label} className="mt-1" value={String(value)} onValueChange={(next) => onChange(next === "true")} options={[{ value: "true", label: "Enabled" }, { value: "false", label: "Disabled" }]}/> : <div className="mt-1 flex gap-2"><input aria-label={`${definition.label} limit`} aria-invalid={!isRegisteredEntitlementValue(definition.key, value)} className="min-h-10 min-w-0 flex-1 rounded-control border border-input bg-background px-3 text-sm disabled:bg-muted" disabled={value === null} min="0" step="1" type="number" value={typeof value === "number" ? value : ""} onChange={(event) => onChange(event.target.value === "" ? null : Number(event.target.value))} /><button aria-label={value === null ? `Set ${definition.label}` : `Set ${definition.label} to unlimited`} className="rounded-control border px-3 text-xs font-medium" onClick={() => onChange(value === null ? 0 : null)} type="button">{value === null ? "Set limit" : "Unlimited"}</button></div>;

  if (loading) return <p className="rounded-card border border-border bg-card p-6 text-sm text-muted-foreground" role="status">Loading plan configuration…</p>;
  if (!data) return <section className="rounded-control border border-danger/30 bg-danger-soft p-5 text-danger" role="alert"><h1 className="font-semibold">Plan management is unavailable</h1><p className="mt-2 text-sm">{error || "The saved plan configuration could not be loaded."}</p><button className="mt-3 rounded-control border px-3 py-2 text-sm" onClick={() => void load()} type="button">Try again</button></section>;

  return <div className="space-y-6">
    <header className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end"><div><p className="text-xs font-semibold uppercase tracking-[0.06em] text-brass">Subscriptions · Plans</p><h1 className="mt-1 text-xl font-bold tracking-[-0.02em]">Plans</h1><p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">Manage plan features and usage limits. Saved settings determine customer entitlements and the public plan comparison.</p></div><div className="flex items-center gap-2 rounded-card border border-border bg-card px-4 py-3 text-sm"><ShieldCheck aria-hidden="true" className="text-brass" size={18}/><span><strong className="block">3 plans</strong><span className="text-xs text-muted-foreground">Essential · Professional · Business Plus</span></span></div></header>
    {error && <p className="rounded-control border border-danger/30 bg-danger-soft p-3 text-sm text-danger" role="alert">{error}</p>}{notice && <p className="rounded-control border border-success/30 bg-success-soft p-3 text-sm text-success" role="status"><Check className="mr-2 inline" size={15} />{notice}</p>}
    <nav className="flex flex-wrap gap-2 border-b border-border pb-3" aria-label="Plan management sections">{([ ["plans", totalUnsavedPlanChanges ? `Plans (${totalUnsavedPlanChanges} unsaved)` : "Plans", Layers3], ["overrides", "Temporary overrides", Clock3], ["history", "Audit history", History] ] as const).map(([key, label, Icon]) => <button aria-current={tab === key ? "page" : undefined} className={`inline-flex min-h-10 shrink-0 items-center gap-2 rounded-control px-3 text-sm ${tab === key ? "bg-muted font-semibold text-foreground shadow-[inset_0_-2px_0_var(--brass-strong)]" : "text-muted-foreground hover:bg-muted"}`} key={key} onClick={() => setTab(key)} type="button"><Icon size={16} />{label}</button>)}</nav>

    {tab === "plans" && <section className="space-y-7">
      <AdminPlanOverviewCards plans={data.plans} changedCountByPlan={changedCountByPlan} selectedPlanKey={planEditing ? planEditorKey : null} onEdit={(key) => { setPlanEditorKey(key); setPlanEditing(true); }} />
      <PlanEntitlementComparison features={data.features} plans={data.plans} />
      {planEditing && selectedPlan && selectedDraft && <div className="space-y-5 rounded-card border border-primary/25 bg-card p-5 shadow-raised sm:p-6"><div className="flex flex-wrap items-start justify-between gap-4"><div><p className="text-xs font-semibold uppercase tracking-[0.06em] text-brass">Plan editor</p><h2 className="mt-1 text-xl font-bold tracking-[-0.02em]">Edit {planLabel(selectedPlan.planKey)}</h2><p className="mt-1 max-w-3xl text-sm text-muted-foreground">Each save creates a configuration version for future subscription periods. Existing customer data and payment records stay unchanged; active overrides keep their precedence.</p></div><button className="min-h-10 rounded-control border border-border px-3 text-sm font-medium hover:bg-muted" onClick={() => setPlanEditing(false)} type="button">Close editor</button></div>
        <section className="space-y-3" aria-labelledby="capabilities-title"><div><h3 id="capabilities-title" className="text-base font-semibold tracking-[-0.01em]">Plan features</h3><p className="text-sm text-muted-foreground">Set which capabilities customers receive on this plan.</p></div><div className="grid gap-3 xl:grid-cols-3">{([ ["Website customization", ["custom_pages", "advanced_design", "remove_branding"]], ["Customer engagement", ["visitor_analytics", "customer_reviews"]], ["Customer support", ["priority_support"]] ] as const).map(([group, keys]) => <div className="rounded-control bg-surface-secondary px-4" key={group}><h4 className="pt-4 font-semibold">{group}</h4><div className="mt-1 divide-y divide-border">{keys.map((key) => { const definition = featureMap.get(key)!; const value = selectedDraft[key]; return <FeatureDraft key={key} definition={definition} savedValue={selectedPlan.features.find((item) => item.key === key)!.value} value={value} onChange={(next) => editFeature(key, next)} renderValueEditor={renderValueEditor} />; })}</div></div>)}</div></section>
        <section className="space-y-3" aria-labelledby="limits-title"><div><h3 id="limits-title" className="text-base font-semibold tracking-[-0.01em]">Usage limits</h3><p className="text-sm text-muted-foreground">Set a maximum or choose Unlimited. Existing customer data is retained if a limit is lowered.</p></div><div className="divide-y divide-border rounded-control border border-border px-4">{data.features.filter((definition) => definition.valueType === "limit").map((definition) => <FeatureDraft key={definition.key} definition={definition} savedValue={selectedPlan.features.find((item) => item.key === definition.key)!.value} value={selectedDraft[definition.key]} onChange={(next) => editFeature(definition.key, next)} renderValueEditor={renderValueEditor} />)}</div></section>
        <section className="space-y-3 rounded-card border border-dashed border-primary/40 bg-muted/20 p-4" aria-labelledby="scheduled-configurations-title"><div><h3 id="scheduled-configurations-title" className="font-semibold">Configuration scheduling</h3><p className="text-sm text-muted-foreground">Schedule these settings for future periods. Existing paid and trial snapshots remain unchanged.</p></div><div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto]"><label className="text-sm font-medium">Effective date and time<input required type="datetime-local" className="mt-1 min-h-10 w-full rounded-control border border-input bg-background px-3" value={configurationDate} onChange={event=>setConfigurationDate(event.target.value)} /></label><label className="text-sm font-medium">Required reason<input required minLength={1} maxLength={500} className="mt-1 min-h-10 w-full rounded-control border border-input bg-background px-3" value={configurationReason} onChange={event=>setConfigurationReason(event.target.value)} /></label><button type="button" disabled={savingKey==="configuration-schedule"||!configurationDate||!configurationReason.trim()} onClick={()=>void scheduleConfiguration()} className="self-end rounded-control bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50">Schedule</button></div>
          <div className="divide-y divide-border">{configurations.filter(item=>item.planKey===planEditorKey).map(item=><article key={item.id} className="py-3 text-sm"><div className="flex flex-wrap items-center justify-between gap-2"><strong>Version {item.versionNumber} · {item.displayName} · {item.status}</strong><span>{item.effectiveAt?dateValue(item.effectiveAt):`Created ${dateValue(item.createdAt)}`}</span></div><p className="mt-1 text-muted-foreground">{item.reason??"Historical configuration"}{item.createdByName?` · Scheduled by ${item.createdByName}`:""}{item.activatedAt?` · Activated ${dateValue(item.activatedAt)}`:""}{item.cancelledByName?` · Cancelled by ${item.cancelledByName}`:""}{item.cancellationReason?` · Cancellation: ${item.cancellationReason}`:""}</p><details className="mt-2"><summary className="cursor-pointer font-medium">Review configuration values</summary><dl className="mt-2 grid gap-1 sm:grid-cols-2">{Object.entries(item.features).map(([key,value])=><div className="flex justify-between gap-3 rounded bg-surface-secondary px-2 py-1" key={key}><dt>{featureMap.get(key as PlanEntitlementFeatureKey)?.label??key}</dt><dd className="font-medium">{formatValue(value)}</dd></div>)}</dl></details><details className="mt-2"><summary className="cursor-pointer font-medium">Audit timeline</summary><ol className="mt-2 space-y-2">{item.auditEvents.map((event,index)=><li className="rounded bg-surface-secondary p-3" key={`${event.action}-${index}`}><p className="font-medium">{event.action} · {dateValue(event.occurredAt)} · {event.actorName??"System"}</p><p className="text-muted-foreground">{event.reason}</p><details className="mt-1"><summary className="cursor-pointer">Before and after</summary><pre className="mt-2 overflow-auto text-xs">{JSON.stringify({before:event.beforeConfiguration,after:event.afterConfiguration},null,2)}</pre></details></li>)}</ol></details>{item.status==="scheduled"&&<div className="mt-2 flex flex-wrap gap-2"><input aria-label="Cancellation reason" maxLength={500} className="min-h-9 rounded-control border border-input bg-background px-3" value={configurationCancelReason} onChange={event=>setConfigurationCancelReason(event.target.value)} placeholder="Required cancellation reason"/><button type="button" disabled={savingKey===item.id||!configurationCancelReason.trim()} onClick={()=>void cancelScheduledConfiguration(item.id)} className="rounded-control border border-danger/30 px-3 py-1.5 text-danger disabled:opacity-50">Cancel scheduled change</button></div>}</article>)}</div>
        </section>
        {selectedPlan.features.some((item) => changedKeys.includes(item.key) && !isRegisteredEntitlementValue(item.key, selectedDraft[item.key])) && <p className="rounded-control border border-danger/30 bg-danger-soft p-3 text-sm text-danger" role="alert">Limits must be whole numbers at zero or above, or Unlimited.</p>}{changedKeys.length > 0 && <div className="sticky bottom-3 z-10 rounded-control border border-primary/30 bg-primary/5 p-4 shadow-overlay"><p className="text-sm font-semibold text-foreground">{changedKeys.length} unsaved {changedKeys.length === 1 ? "change" : "changes"}</p><p className="mt-1 text-xs text-muted-foreground">Saving publishes a new configuration version. New subscription periods use that version; existing periods keep their immutable benefit snapshots. Active entitlement overrides continue to take precedence.</p><div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-end"><label className="flex-1 text-sm font-medium">Reason for change <span className="font-normal text-muted-foreground">(optional audit note)</span><input className="mt-1 min-h-10 w-full rounded-control border border-input bg-background px-3 text-sm" maxLength={500} value={planReason} onChange={(event) => setPlanReason(event.target.value)} /></label><button className="inline-flex min-h-10 items-center justify-center gap-2 rounded-control bg-primary px-4 text-sm font-semibold text-primary-foreground disabled:opacity-50" disabled={savingKey === "plan-batch" || changedKeys.some((key) => !isRegisteredEntitlementValue(key, selectedDraft[key]))} onClick={() => void savePlanChanges()} type="button"><Save size={15} />{savingKey === "plan-batch" ? "Saving changes…" : `Save ${changedKeys.length} ${changedKeys.length === 1 ? "change" : "changes"}`}</button><button className="min-h-10 rounded-control border border-border px-4 text-sm font-medium" disabled={savingKey === "plan-batch"} onClick={cancelPlanChanges} type="button">Cancel changes</button></div></div>}
      </div>}
    </section>}

    {tab === "overrides" && <section className="space-y-5">
      <form className="grid gap-4 rounded-card border border-border bg-card p-5 md:grid-cols-2 xl:grid-cols-3" onSubmit={(event) => void submitOverride(event)}><div className="md:col-span-2 xl:col-span-3"><h2 className="text-base font-semibold tracking-[-0.01em]">Create temporary override</h2><p className="mt-1 text-sm text-muted-foreground">Scheduled overrides start automatically at their start time and stop affecting resolution at expiration.</p></div>
        <label className="text-sm font-medium">Scope<BaseSelect className="mt-1" value={overrideScope} onValueChange={(value) => setOverrideScope(value as "plan"|"customer")} options={[{ value: "plan", label: "All customers on a plan" }, { value: "customer", label: "One customer" }]}/></label>
        {overrideScope === "plan" ? <label className="text-sm font-medium">Plan<BaseSelect className="mt-1" value={overridePlan} onValueChange={(value) => setOverridePlan(value as PlanKey)} options={data.plans.map((plan) => ({ value: plan.planKey, label: plan.displayName }))}/></label> : <>
          <div className="flex items-end gap-2"><label className="min-w-0 flex-1 text-sm font-medium">Find customer<input className="mt-1 min-h-10 w-full rounded-control border border-input bg-background px-3" value={customerSearch} onChange={(event) => setCustomerSearch(event.target.value)} placeholder="Name or email" /></label><button className="min-h-10 rounded-control border px-3 text-sm" onClick={() => void searchCustomers()} type="button">Search</button></div>
          <label className="text-sm font-medium">Customer<select required className="mt-1 min-h-10 w-full rounded-control border border-input bg-background px-3" value={overrideCustomerId} onChange={(event) => setOverrideCustomerId(event.target.value)}><option value="">Select a customer</option>{customerOptions.map((customer) => <option key={customer.id} value={customer.id}>{customer.displayName} · {customer.email}</option>)}</select></label>
        </>}
        <label className="text-sm font-medium">Feature<BaseSelect className="mt-1" value={overrideFeature} onValueChange={(value) => { const key = value as PlanEntitlementFeatureKey; setOverrideFeature(key); setOverrideValue(featureMap.get(key)!.valueType === "boolean" ? false : null); }} options={data.features.map((feature) => ({ value: feature.key, label: feature.label }))}/></label>
        <label className="text-sm font-medium">Override value{renderValueEditor(selectedFeature, overrideValue, setOverrideValue)}</label>
        <label className="text-sm font-medium">Starts at<input required className="mt-1 min-h-10 w-full rounded-control border border-input bg-background px-3" type="datetime-local" value={overrideStart} onChange={(event) => setOverrideStart(event.target.value)} /></label>
        <label className="text-sm font-medium">Expires at<input required className="mt-1 min-h-10 w-full rounded-control border border-input bg-background px-3" type="datetime-local" value={overrideExpiry} onChange={(event) => setOverrideExpiry(event.target.value)} /></label>
        <label className="text-sm font-medium">Reason<input required minLength={1} className="mt-1 min-h-10 w-full rounded-control border border-input bg-background px-3" maxLength={500} value={overrideReason} onChange={(event) => setOverrideReason(event.target.value)} placeholder="Required" /></label>
        <div className="md:col-span-2 xl:col-span-3"><button className="inline-flex min-h-10 items-center gap-2 rounded-control bg-primary px-4 text-sm font-medium text-primary-foreground disabled:opacity-50" disabled={savingKey === "override-create"} type="submit"><Save size={15} />{savingKey === "override-create" ? "Creating…" : "Create override"}</button></div>
      </form>
      <div className="rounded-card border border-border bg-card"><div className="flex flex-wrap items-end justify-between gap-3 border-b p-5"><div><h2 className="font-semibold">Overrides</h2><p className="mt-1 text-sm text-muted-foreground">Plan values remain visible beside the override value.</p></div><label className="text-sm font-medium">Status<select className="ml-2 min-h-9 rounded-control border border-input bg-background px-2" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}><option value="">All statuses</option>{["scheduled", "active", "expired", "cancelled"].map((status) => <option key={status}>{status}</option>)}</select></label></div>
        {overrides.length === 0 ? <p className="p-6 text-sm text-muted-foreground">No overrides match this view.</p> : <div className="divide-y divide-border">{overrides.map((item) => { const feature = featureMap.get(item.featureKey)!; const isCustomer="customerUserId" in item; const normal = isCustomer ? undefined : data.plans.find((plan) => plan.planKey === item.planKey)?.features.find((entry) => entry.key === item.featureKey)?.value; const eligible = item.status === "active" || item.status === "scheduled"; return <article className="space-y-3 p-5" key={item.id}><div className="flex flex-wrap items-start justify-between gap-3"><div><div className="flex flex-wrap items-center gap-2"><h3 className="font-semibold">{entitlementOverrideScopeLabel(item,data.plans)} · {feature.label}</h3><StatusBadge status={item.status} /></div><p className="mt-1 text-sm">{normal === undefined ? <>Override: <strong>{formatValue(item.value)}</strong></> : <>Plan value: <strong>{formatValue(normal)}</strong> · Override: <strong>{formatValue(item.value)}</strong></>}</p><p className="mt-1 text-xs text-muted-foreground">Starts {dateValue(item.startsAt)} · Expires {dateValue(item.expiresAt)}</p><p className="mt-1 text-xs text-muted-foreground">Created by {item.createdByName ?? item.createdByEmail ?? item.createdByUserId}{item.updatedByUserId ? ` · Modified by ${item.updatedByName ?? item.updatedByEmail ?? item.updatedByUserId}` : ""}{item.reason ? ` · ${item.reason}` : ""}</p></div>{eligible && <div className="flex gap-2"><button className="min-h-9 rounded-control border px-3 text-sm" onClick={() => beginEdit(item)} type="button">Edit</button><button className="min-h-9 rounded-control border border-danger/30 px-3 text-sm text-danger" disabled={savingKey === item.id} onClick={() => void cancelOverride(item)} type="button">Cancel</button></div>}</div>
          {editing?.id === item.id && <form className="grid gap-3 rounded-control bg-surface-secondary p-4 sm:grid-cols-2" onSubmit={(event) => void saveOverrideEdit(event)}><label className="text-sm font-medium">Value{renderValueEditor(feature, editValue, setEditValue)}</label><label className="text-sm font-medium">Starts at<input required className="mt-1 min-h-10 w-full rounded-control border border-input bg-background px-3" type="datetime-local" value={editStart} onChange={(event) => setEditStart(event.target.value)} /></label><label className="text-sm font-medium">Expires at<input required className="mt-1 min-h-10 w-full rounded-control border border-input bg-background px-3" type="datetime-local" value={editExpiry} onChange={(event) => setEditExpiry(event.target.value)} /></label><label className="text-sm font-medium">Reason<input required minLength={1} className="mt-1 min-h-10 w-full rounded-control border border-input bg-background px-3" maxLength={500} value={editReason} onChange={(event) => setEditReason(event.target.value)} /></label><div className="flex gap-2 sm:col-span-2"><button className="rounded-control bg-primary px-3 py-2 text-sm text-primary-foreground" disabled={savingKey === item.id} type="submit">Save override</button><button className="rounded-control border px-3 py-2 text-sm" onClick={() => setEditing(undefined)} type="button">Close</button></div></form>}</article>; })}</div>}
      </div>
    </section>}

    {tab === "history" && <section className="rounded-card border border-border bg-card"><div className="flex flex-wrap gap-3 border-b p-5"><label className="text-sm font-medium">Plan<select className="ml-2 min-h-9 rounded-control border border-input bg-background px-2" value={auditPlan} onChange={(event) => { setAuditPlan(event.target.value as PlanKey | ""); setAuditOffset(0); }}><option value="">All plans</option>{data.plans.map((plan) => <option key={plan.planKey} value={plan.planKey}>{plan.displayName}</option>)}</select></label><label className="text-sm font-medium">Feature<select className="ml-2 min-h-9 rounded-control border border-input bg-background px-2" value={auditFeature} onChange={(event) => { setAuditFeature(event.target.value as PlanEntitlementFeatureKey | ""); setAuditOffset(0); }}><option value="">All features</option>{data.features.map((feature) => <option key={feature.key} value={feature.key}>{feature.label}</option>)}</select></label></div>
      {!audit?.events.length ? <p className="p-6 text-sm text-muted-foreground">No entitlement changes are recorded in this view.</p> : <div className="overflow-x-auto"><table className="portal-card-table w-full min-w-[900px] text-left text-sm"><thead className="bg-surface-secondary text-xs uppercase tracking-wide text-muted-foreground"><tr>{["Administrator", "Action", "Plan / customer", "Feature", "Previous", "New value", "Reason", "Timestamp"].map((label) => <th className="px-4 py-3" key={label}>{label}</th>)}</tr></thead><tbody className="divide-y divide-border">{audit.events.map((event) => <tr key={event.id}><td className="px-4 py-3" data-label="Administrator">{event.actorName ?? event.actorEmail ?? event.actorUserId ?? "System"}</td><td className="px-4 py-3" data-card-title="">{event.action.replaceAll(".", " · ")}{event.overrideId && <span className="block font-mono text-xs text-muted-foreground">Override {event.overrideId}</span>}</td><td className="px-4 py-3" data-label="Plan / customer">{"planKey" in event ? planLabel(event.planKey, data.plans) : `Customer · ${event.customerUserId}`}</td><td className="px-4 py-3" data-label="Feature">{featureMap.get(event.featureKey)?.label}</td><td className="px-4 py-3" data-label="Previous">{formatValue(event.previousValue)}</td><td className="px-4 py-3" data-label="New value">{formatValue(event.nextValue)}</td><td className="max-w-64 px-4 py-3 text-muted-foreground" data-label="Reason">{typeof event.metadata.reason === "string" ? event.metadata.reason : "—"}</td><td className="whitespace-nowrap px-4 py-3" data-label="Timestamp">{dateValue(event.occurredAt)}</td></tr>)}</tbody></table></div>}
      <div className="flex items-center justify-between border-t p-4"><span className="text-xs text-muted-foreground">Showing {audit ? audit.offset + 1 : 0}–{audit ? audit.offset + audit.events.length : 0}</span><div className="flex gap-2"><button className="rounded-control border px-3 py-2 text-sm disabled:opacity-40" disabled={auditOffset === 0} onClick={() => setAuditOffset((value) => Math.max(0, value - 25))} type="button">Previous</button><button className="rounded-control border px-3 py-2 text-sm disabled:opacity-40" disabled={!audit || audit.events.length < 25} onClick={() => setAuditOffset((value) => value + 25)} type="button">Next</button></div></div>
    </section>}
  </div>;
}

export function PlanEntitlementComparison({ features, plans }: { features: PlanResponse["features"]; plans: PlanResponse["plans"] }) {
  const groupedFeatures = PLAN_FEATURE_GROUPS.flatMap((group) => {
    const entries = group.keys.map((key) => features.find((feature) => feature.key === key)).filter((feature): feature is (typeof features)[number] => Boolean(feature));
    return entries.length ? [{ ...group, features: entries }] : [];
  });
  return <section className="space-y-4" aria-labelledby="plan-comparison-title">
    <div><h2 id="plan-comparison-title" className="text-base font-semibold tracking-[-0.01em]">Plan comparison</h2><p className="mt-1 text-sm text-muted-foreground">Compare saved features and allowances. Unlimited means no configured maximum.</p></div>
    <div className="grid grid-cols-3 gap-2 rounded-control bg-surface-secondary px-3 py-3 text-center text-xs font-semibold sm:grid-cols-[minmax(12rem,1.2fr)_repeat(3,minmax(0,1fr))] sm:text-sm"><span className="hidden text-left sm:block">Included features and allowances</span>{plans.map((plan) => <span key={plan.planKey}>{planLabel(plan.planKey)}</span>)}</div>
    <div className="space-y-3">{groupedFeatures.map((group) => <section aria-label={group.title} className="overflow-hidden rounded-card border border-border bg-card" key={group.title}>
      <h3 className="border-b border-border bg-surface-secondary px-4 py-3 text-sm font-semibold">{group.title}</h3>
      <div className="divide-y divide-border">{group.features.map((feature) => {
        const friendlyLabel: Partial<Record<PlanEntitlementFeatureKey, string>> = { website_limit: "Website allowance", menu_item_limit: "Menu items", menu_category_limit: "Menu categories", gallery_image_limit: "Gallery images", team_member_limit: "Team members" };
        return <div className="grid gap-2 px-4 py-3 sm:grid-cols-[minmax(12rem,1.2fr)_repeat(3,minmax(0,1fr))] sm:items-center" key={feature.key}>
          <h4 className="text-sm font-medium">{friendlyLabel[feature.key] ?? feature.label}</h4>
          <div className="col-span-full grid grid-cols-3 gap-2 sm:col-span-1 sm:contents">{plans.map((plan) => {
            const value = plan.features.find((item) => item.key === feature.key)?.value;
            const text = value === undefined ? "Not configured" : feature.valueType === "limit" ? value === null ? "Unlimited" : `${new Intl.NumberFormat().format(value as number)} ${(comparisonLimitUnits[feature.key] ?? { one: "item", many: "items" })[value === 1 ? "one" : "many"]}` : value ? "Included" : "Not included";
            const enabled = value === undefined ? false : feature.valueType === "limit" || value === true || value === null;
            return <div className="min-w-0 rounded-control bg-surface-secondary px-2 py-2 text-center text-xs sm:bg-transparent sm:px-0" key={plan.planKey}><span className="mb-1 block truncate text-xs font-medium text-muted-foreground sm:hidden">{planLabel(plan.planKey)}</span><span className={`inline-flex items-center justify-center gap-1.5 font-medium ${enabled ? "text-foreground" : "text-muted-foreground"}`}>{feature.valueType === "boolean" && (enabled ? <Check aria-hidden="true" size={14} className="text-brass" /> : <CircleMinus aria-hidden="true" size={14} className="text-muted-foreground" />)}{text}</span></div>;
          })}</div>
        </div>;
      })}</div>
    </section>)}</div>
  </section>;
}

function FeatureDraft({ definition, savedValue, value, onChange, renderValueEditor }: { definition: { key: PlanEntitlementFeatureKey; label: string; description: string; valueType: "boolean" | "limit"; operational: boolean }; savedValue: PlanEntitlementValue; value: PlanEntitlementValue; onChange: (value: PlanEntitlementValue) => void; renderValueEditor: (definition: { key: PlanEntitlementFeatureKey; label: string; valueType: "boolean" | "limit" }, value: PlanEntitlementValue, onChange: (next: PlanEntitlementValue) => void) => React.ReactNode }) {
  const changed = value !== savedValue;
  const impact = definition.valueType === "boolean" ? (value === true ? `${definition.label} will be available to customers on this plan.` : `${definition.label} will be unavailable to customers on this plan.`) : `Limit will change from ${formatValue(savedValue)} to ${formatValue(value)}.`;
  return <article className={`grid gap-3 py-4 sm:grid-cols-[minmax(0,1fr)_minmax(12rem,.55fr)] sm:items-center ${changed ? "rounded-control bg-primary/5 px-3" : ""}`}><div><h5 className="font-medium">{definition.label}</h5><p className="mt-1 text-xs leading-5 text-muted-foreground">{definition.description}</p><p className={`mt-1 text-xs ${changed ? "font-medium text-brass" : "text-muted-foreground"}`}>{changed ? `Unsaved · ${impact}` : `Saved value: ${formatValue(savedValue)}`}</p></div><div>{definition.valueType === "boolean" ? <button aria-checked={value === true} className={`inline-flex min-h-10 items-center gap-3 rounded-control border border-border px-3 text-sm font-semibold ${value === true ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"}`} onClick={() => onChange(value !== true)} role="switch" type="button"><span className={`inline-flex size-5 items-center justify-center rounded-full bg-card text-xs ${value === true ? "text-brass" : "text-muted-foreground"}`}>{value === true ? "✓" : "–"}</span>{value === true ? "Enabled" : "Disabled"}</button> : renderValueEditor(definition, value, onChange)}{changed && <p className="mt-1 text-xs text-muted-foreground">Currently saved: {formatValue(savedValue)}</p>}</div></article>;
}

function StatusBadge({ status }: { status: EntitlementOverride["status"] }) { const styles = { active: "bg-success-soft text-success", scheduled: "bg-warning-soft text-warning", expired: "bg-muted text-muted-foreground", cancelled: "bg-danger-soft text-danger" } as const; return <span className={`rounded-md px-2.5 py-1 text-xs font-medium capitalize ${styles[status]}`}>{status}</span>; }
