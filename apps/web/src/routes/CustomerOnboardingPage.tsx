import { Component, useCallback, useEffect, useMemo, useRef, useState, type ErrorInfo, type ReactNode } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router";
import { BaseSelect } from "@/components/ui/select";
import { ArrowLeft, ArrowRight, Check, Coffee } from "lucide-react";
import {
  CustomerOnboardingDataSchema,
  PersonalBuiltInTemplateIdSchema,
  normalizeWebsiteSlug,
  type CustomerOnboardingData,
  type CafeTemplateDesignId,
  type GeneratedTemplate,
} from "@habesha/contracts";
import {
  checkCustomerSlug,
  createCustomerWebsite,
  fetchPublicGeneratedTemplates,
  fetchCustomerDashboard,
  fetchCustomerOnboarding,
  saveCustomerOnboarding,
} from "@/features/customer/customerApi";
import { ApiError } from "@/lib/apiClient";
import { customerSlugMessage, shouldAutosaveCustomerProgress } from "@/features/customer/customerApiResponse";
import {
  applyCustomerSlugAvailabilityResult,
  currentCustomerSlugStatus,
  submitCustomerWebsiteOnce,
  type CustomerSlugAvailability,
} from "@/features/customer/customerOnboardingFlow";
import { TemplatePicker } from "@/features/websites/TemplatePicker";
import { useCustomerPortal } from "@/app/providers/CustomerPortalContext";
import { parsePublicTemplateSelection } from "@/templates/templatePreviewCatalog";
import { fetchPublicTemplateVisibility } from "@/features/admin/templateVisibilityApi";
import { businessTypeForCategory, categoryForBusinessType, designCountsByType, fetchCustomerWebsiteTypes, reconcileTemplateSelection, websiteTypeLabel, websiteTypeState } from "@/features/customer/websiteTypes";
import { LockedWebsiteType, WebsiteTypeChooser, WebsiteTypeConfirmation } from "@/features/customer/WebsiteTypeChooser";
import { GuidedField } from "@/features/customer/GuidedField";
import { ConfirmationDialog } from "@/components/ConfirmationDialog";
import { guidance } from "@/content/guidance";

const copy = guidance.wizard;
const inputClass = "w-full rounded-xl border border-border bg-card px-4 py-3 text-base font-normal outline-none focus:border-ring focus:ring-4 focus:ring-ring/15";
import { AccountCategoryKeySchema, type CustomerWebsiteTypes } from "@habesha/contracts";

const emptyData: Partial<CustomerOnboardingData> = { businessType: "cafe" };
const businessTypeOptions = [
  { value: "cafe", label: "Caf\u00e9 & Bakery" },
  { value: "restaurant", label: "Restaurant" },
  { value: "personal", label: "Personal" },
  { value: "e-commerce", label: "E-commerce store" },
];

class TemplatePickerErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(_error: Error, _info: ErrorInfo) { /* Keep onboarding controls available if a preview renderer fails. */ }
  render() {
    if (this.state.failed) return <div className="rounded-xl border border-danger/30 bg-danger-soft p-4 text-sm text-danger" role="alert"><p className="font-semibold">Template previews could not be displayed.</p><p className="mt-1">Your business details are still saved. You can try the template chooser again or return to the previous step.</p><button className="mt-3 min-h-10 rounded-lg border border-danger/30 bg-card px-3 font-semibold" onClick={() => this.setState({ failed: false })} type="button">Retry template chooser</button></div>;
    return this.props.children;
  }
}

class CustomerOnboardingErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(_error: Error, _info: ErrorInfo) { /* Keep the customer portal available after an unexpected wizard render failure. */ }
  render() {
    if (this.state.failed) return <main className="platform-auth flex min-h-screen items-center justify-center bg-background px-5 text-foreground"><section className="max-w-lg rounded-card border border-border bg-card p-7" role="alert"><h1 className="text-xl font-semibold">Your setup could not be displayed</h1><p className="mt-2 text-sm text-muted-foreground">Your saved progress is still available. Reload this page to try again, or return to your dashboard.</p><div className="mt-5 flex gap-3"><button className="min-h-10 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground" onClick={() => window.location.reload()} type="button">Reload setup</button><Link className="inline-flex min-h-10 items-center rounded-lg border border-border px-4 text-sm font-semibold" to="/customer/dashboard">Return to dashboard</Link></div></section></main>;
    return this.props.children;
  }
}

export function CustomerOnboardingPage() {
  return <CustomerOnboardingErrorBoundary><CustomerOnboardingWizard /></CustomerOnboardingErrorBoundary>;
}

function CustomerOnboardingWizard() {
  const { getOnboarding, invalidateOnboarding, refreshOnboarding } = useCustomerPortal();
  const location = useLocation();
  const navigate = useNavigate();
  const templateSelection = parsePublicTemplateSelection(location.state);
  // A website type picked in homepage pricing. It only preselects the card; the customer still confirms it.
  const requestedType = AccountCategoryKeySchema.safeParse((location.state as { websiteType?: unknown } | null)?.websiteType).data;
  const [searchParams] = useSearchParams();
  const createAnother = searchParams.get("create") === "1";
  const [step, setStep] = useState(1);
  const [data, setData] = useState<Partial<CustomerOnboardingData>>(emptyData);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [slugAvailability, setSlugAvailability] = useState<CustomerSlugAvailability>({ slug: "", status: "invalid" });
  const [slugEdited, setSlugEdited] = useState(false);
  const [templateId, setTemplateId] = useState<CafeTemplateDesignId>("modern-editorial");
  const [catalogTemplateId, setCatalogTemplateId] = useState<string>();
  const [generatedTemplateId, setGeneratedTemplateId] = useState<string>();
  const [generatedTemplates, setGeneratedTemplates] = useState<GeneratedTemplate[]>([]);
  const [websiteTypes, setWebsiteTypes] = useState<CustomerWebsiteTypes>();
  const [typeConfirmed, setTypeConfirmed] = useState(false);
  /** The website type the wizard opened with; changing away from it asks for one more confirmation. */
  const [initialType, setInitialType] = useState<ReturnType<typeof categoryForBusinessType>>();
  const [typeDialogOpen, setTypeDialogOpen] = useState(false);
  const [selectionNotice, setSelectionNotice] = useState<string>();
  const [publicTemplateIds, setPublicTemplateIds] = useState<Set<string>>();
  const typeState = websiteTypeState(websiteTypes);
  const designCounts = useMemo(() => designCountsByType(publicTemplateIds, generatedTemplates), [publicTemplateIds, generatedTemplates]);
  const submitLock = useRef(false);
  const continueLock = useRef(false);
  const slugState = currentCustomerSlugStatus(data.slug, slugAvailability);
  const progressSave = useRef<Promise<void>>(Promise.resolve());
  const persist = useCallback(async (nextStep: number) => {
    if (createAnother) return;
    const save = progressSave.current.catch(() => undefined).then(() => saveCustomerOnboarding({ step: nextStep, data }));
    progressSave.current = save.then(() => undefined, () => undefined);
    await save;
    invalidateOnboarding?.();
  }, [createAnother, data, invalidateOnboarding]);

  useEffect(() => {
    const controller = new AbortController();
    void fetchPublicGeneratedTemplates(controller.signal).then(setGeneratedTemplates).catch(() => undefined);
    void fetchPublicTemplateVisibility(controller.signal).then((entries) => setPublicTemplateIds(new Set(entries.map((entry) => entry.templateId)))).catch(() => undefined);
    return () => controller.abort();
  }, []);

  useEffect(() => {
    let active = true;
    void Promise.all([getOnboarding ? getOnboarding() : fetchCustomerOnboarding(), createAnother ? fetchCustomerDashboard() : Promise.resolve(undefined), fetchCustomerWebsiteTypes().catch(() => undefined)]).then(([onboarding, dashboard, types]) => {
      if (!active) return;
      if (createAnother && !dashboard?.websiteUsage.canCreate) { navigate("/customer/dashboard", { replace: true }); return; }
      if (!createAnother && (onboarding.complete || onboarding.hasWebsite)) { navigate("/customer/dashboard", { replace: true }); return; }
      const state = websiteTypeState(types);
      const selectedCategory = templateSelection ? categoryForBusinessType(templateSelection.category === "restaurant" || templateSelection.category === "personal" || templateSelection.category === "e-commerce" ? templateSelection.category : "cafe") : undefined;
      const selection = reconcileTemplateSelection(state, selectedCategory);
      const keepSelection = Boolean(templateSelection) && selection.keep;
      // The account's website type decides the business type; a type the account can't use falls back to one it can.
      const withAccountType = (value: Partial<CustomerOnboardingData>): Partial<CustomerOnboardingData> => {
        const fallback = state.locked ?? state.allowed[0];
        return fallback && (state.locked || !state.allowed.includes(categoryForBusinessType(value.businessType))) ? { ...value, businessType: businessTypeForCategory(fallback) } : value;
      };
      setWebsiteTypes(types);
      setSelectionNotice(selection.notice);
      const restoredData = { ...emptyData, ...onboarding.data };
      if (!keepSelection && requestedType && state.needsConfirmation && state.allowed.includes(requestedType)) restoredData.businessType = businessTypeForCategory(requestedType);
      if (keepSelection && templateSelection) restoredData.businessType = templateSelection.category === "restaurant" ? "restaurant" : templateSelection.category === "personal" ? "personal" : templateSelection.category === "e-commerce" ? "e-commerce" : "cafe";
      const restoredSlug = onboarding.data.slug || normalizeWebsiteSlug(onboarding.data.businessName || "");
      if (restoredSlug) restoredData.slug = restoredSlug;
      else delete restoredData.slug;
      const startingData = withAccountType(createAnother ? { ...emptyData, ...(keepSelection && templateSelection ? { businessType: templateSelection.category === "restaurant" ? "restaurant" as const : templateSelection.category === "personal" ? "personal" as const : templateSelection.category === "e-commerce" ? "e-commerce" as const : "cafe" as const } : {}) } : restoredData);
      setData(startingData);
      setInitialType(categoryForBusinessType(startingData.businessType));
      if (keepSelection && templateSelection) {
        setCatalogTemplateId(templateSelection.catalogTemplateId);
        setTemplateId("modern-editorial");
        setGeneratedTemplateId(undefined);
      }
      setSlugEdited(createAnother ? false : Boolean(onboarding.data.slug));
      setStep(createAnother ? 2 : onboarding.step);
      setLoaded(true);
    }).catch(() => {
      if (active) { setError("We couldn’t load your saved setup. Please refresh to try again."); setLoaded(true); }
    });
    return () => { active = false; };
  }, [createAnother, getOnboarding, navigate, requestedType, templateSelection?.category, templateSelection?.catalogTemplateId]);

  useEffect(() => {
    if (!loaded || createAnother || step === 1) return;
    if (!shouldAutosaveCustomerProgress(step, data, slugState)) return;
    const timer = window.setTimeout(() => {
      void persist(Math.min(step, 4)).catch((cause: unknown) => {
        if (cause instanceof ApiError && cause.details?.some((detail) => detail.path.includes("slug"))) {
          setError("Enter a valid website address before saving this step.");
        } else {
          setError("Your progress could not be saved. Check your connection and try again.");
        }
      });
    }, 450);
    return () => window.clearTimeout(timer);
  }, [createAnother, data, loaded, persist, slugState, step]);

  useEffect(() => {
    if (step !== 3 || !data.slug) return;
    const requestedSlug = data.slug;
    let active = true;
    setSlugAvailability({ slug: requestedSlug, status: "checking" });
    const timer = window.setTimeout(() => {
      void checkCustomerSlug(requestedSlug).then((available) => {
        if (active) setSlugAvailability((current) => applyCustomerSlugAvailabilityResult(current, requestedSlug, available));
      }).catch(() => {
        if (active) setSlugAvailability((current) => applyCustomerSlugAvailabilityResult(current, requestedSlug, "error"));
      });
    }, 250);
    return () => { active = false; window.clearTimeout(timer); };
  }, [data.slug, step]);

  const fullData = useMemo(() => CustomerOnboardingDataSchema.safeParse(data), [data]);

  const update = (patch: Partial<CustomerOnboardingData>) => setData((current) => ({ ...current, ...patch }));

  const continueStep = async () => {
    if (continueLock.current || busy) return;
    setError(undefined);
    if (step === 2 && !fullData.success) { setError("Add your business name, type, and a short description to continue."); return; }
    if (step === 3 && slugState !== "available") { setError("Choose an available website address before continuing."); return; }
    const nextStep = Math.min(4, step + 1);
    continueLock.current = true;
    setBusy(true);
    try {
      if (step > 1) await persist(nextStep);
      setStep(nextStep);
    }
    catch (cause) {
      setError(cause instanceof ApiError && cause.details?.some((detail) => detail.path.includes("slug"))
        ? "Enter a valid website address before saving this step."
        : "Your progress could not be saved. Check your connection and try again.");
    }
    finally { continueLock.current = false; setBusy(false); }
  };

  const goBack = async () => {
    const previousStep = Math.max(createAnother ? 2 : 1, step - 1);
    setError(undefined);
    setBusy(true);
    try { await persist(previousStep); setStep(previousStep); }
    catch { setError("Your progress could not be saved. Check your connection and try again."); }
    finally { setBusy(false); }
  };

  const saveAndLeave = async () => {
    setError(undefined);
    setBusy(true);
    try {
      await persist(step);
      navigate("/", { replace: true });
    } catch {
      setError("Your progress could not be saved. Check your connection and try again.");
    } finally { setBusy(false); }
  };

  const submit = (typeChangeConfirmed = false) => {
    const websiteType = categoryForBusinessType(data.businessType);
    if (typeState.needsConfirmation && !typeConfirmed) {
      setError(copy.review.confirmRequired(websiteTypeLabel(websiteType)));
      return;
    }
    if (typeState.needsConfirmation && initialType && websiteType !== initialType && !typeChangeConfirmed) {
      setTypeDialogOpen(true);
      return;
    }
    setTypeDialogOpen(false);
    if (data.businessType === "personal" && !PersonalBuiltInTemplateIdSchema.safeParse(catalogTemplateId).success) {
      setError("Choose a Personal template before creating your website.");
      return;
    }
    return void submitCustomerWebsiteOnce({
      data,
      templateId: generatedTemplateId || catalogTemplateId ? undefined : templateId,
      catalogTemplateId: generatedTemplateId ? undefined : catalogTemplateId,
      generatedTemplateId,
      ...(typeState.needsConfirmation ? { accountCategory: websiteType } : {}),
      slug: data.slug,
      availability: slugAvailability,
      lock: submitLock,
      setBusy,
      setError,
      create: async (input) => {
        const result = await createCustomerWebsite(input);
        void refreshOnboarding?.();
        return result;
      },
      navigate,
      onSlugTaken: () => setSlugAvailability({ slug: data.slug || "", status: "taken" }),
    });
  };

  if (!loaded) return <div className="flex min-h-screen items-center justify-center bg-background text-sm text-muted-foreground">Loading your saved setup…</div>;

  const labels = copy.progress;
  const chosenTypeLabel = websiteTypeLabel(categoryForBusinessType(data.businessType));

  return (
    <div className="platform-auth min-h-screen bg-background px-5 pb-14 text-foreground sm:px-8">
      <header className="mx-auto flex h-[76px] max-w-4xl items-center justify-between">
        <Link className="inline-flex items-center gap-3 font-semibold" to="/customer/dashboard"><span className="flex size-10 items-center justify-center rounded-xl bg-muted text-primary"><Coffee size={20} /></span>Ethio Sites</Link>
        <button className="text-sm font-medium text-muted-foreground hover:text-primary disabled:opacity-50" disabled={busy} onClick={() => void saveAndLeave()} type="button">Save and leave</button>
      </header>

      <main className="mx-auto max-w-3xl pt-7 sm:pt-12">
        <ol aria-label={copy.progressLabel} className="mb-8 grid grid-cols-4 gap-2 sm:mb-10">
          {labels.map((label, index) => {
            const number = index + 1;
            return <li aria-current={number === step ? "step" : undefined} className="min-w-0" key={label}><div className={`mb-2 h-1.5 rounded-full ${number <= step ? "bg-primary" : "bg-muted"}`} /><span className={`block truncate text-xs font-semibold ${number === step ? "text-primary" : "text-muted-foreground"}`}>{label}</span></li>;
          })}
        </ol>

        <section className="rounded-sheet border border-border bg-card p-6 shadow-overlay sm:p-10" aria-live="polite">
          {selectionNotice && <p className="mb-6 rounded-xl border border-info/30 bg-info-soft px-4 py-3 text-sm text-info" role="status">{selectionNotice}</p>}
          {step === 1 && <>
            <p className="text-sm font-semibold text-primary">A warm welcome</p>
            <h1 className="mt-3 text-3xl font-semibold tracking-[-0.04em] sm:text-4xl">Let’s bring your business online.</h1>
            <p className="mt-5 max-w-xl text-base leading-7 text-muted-foreground">{copy.welcomeLead}</p>
          </>}

          {step === 2 && <>
            <p className="text-sm font-semibold text-primary">{copy.stepOf(1, 3, copy.progress[1])}</p>
            <h1 className="mt-3 text-3xl font-semibold tracking-[-0.04em]">Tell us about your business</h1>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">{copy.businessIntro}</p>
            <div className="mt-7 grid gap-5 sm:grid-cols-2">
              <GuidedField className="sm:col-span-2" guide={copy.fields.businessName} label="Business name">{(field) => <input {...field} autoComplete="organization" className={inputClass} maxLength={200} onChange={(event) => {
                const businessName = event.target.value;
                update({ businessName, ...(!slugEdited ? { slug: normalizeWebsiteSlug(businessName) } : {}) });
              }} value={data.businessName || ""} />}</GuidedField>
              {typeState.locked ? <LockedWebsiteType category={typeState.locked}/> : <WebsiteTypeChooser allowed={typeState.allowed} designCounts={designCounts} onChange={(category) => { update({ businessType: businessTypeForCategory(category) }); setCatalogTemplateId(undefined); setGeneratedTemplateId(undefined); setTemplateId("modern-editorial"); setTypeConfirmed(false); }} types={websiteTypes} value={categoryForBusinessType(data.businessType)}/>}
              <GuidedField className="sm:col-span-2" guide={copy.fields.description} label="Short description">{(field) => <textarea {...field} className={`min-h-28 ${inputClass}`} maxLength={5000} onChange={(event) => update({ description: event.target.value })} placeholder="What makes your business special?" value={data.description || ""} />}</GuidedField>
              <GuidedField guide={copy.fields.phone} label="Business phone" optional>{(field) => <input {...field} autoComplete="tel" className={inputClass} inputMode="tel" maxLength={40} onChange={(event) => update({ phone: event.target.value })} type="tel" value={data.phone || ""} />}</GuidedField>
              <GuidedField guide={copy.fields.email} label="Business email" optional>{(field) => <input {...field} autoCapitalize="none" autoComplete="email" className={inputClass} inputMode="email" maxLength={254} onChange={(event) => update({ email: event.target.value })} type="email" value={data.email || ""} />}</GuidedField>
              <GuidedField className="sm:col-span-2" guide={copy.fields.address} label="Address" optional>{(field) => <input {...field} autoComplete="street-address" className={inputClass} maxLength={250} onChange={(event) => update({ address: event.target.value })} value={data.address || ""} />}</GuidedField>
            </div>
          </>}

          {step === 3 && <>
            <p className="text-sm font-semibold text-primary">{copy.stepOf(2, 3, copy.progress[2])}</p>
            <h1 className="mt-3 text-3xl font-semibold tracking-[-0.04em]">Choose your website address</h1>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">Your business name is shown on the website. Choose a short address customers can remember.</p>
            <GuidedField className="mt-7" guide={copy.fields.slug} label="Website address">{(field) => <div className="flex items-center rounded-xl border border-border bg-card focus-within:border-ring focus-within:ring-4 focus-within:ring-ring/15"><span className="pl-4 text-sm text-muted-foreground">/site/</span><input {...field} autoCapitalize="none" autoCorrect="off" className="min-w-0 flex-1 rounded-r-xl bg-transparent px-2 py-3 text-base font-normal outline-none" inputMode="url" maxLength={63} onChange={(event) => { setSlugEdited(true); update({ slug: normalizeWebsiteSlug(event.target.value) }); }} spellCheck={false} value={data.slug || ""} /></div>}</GuidedField>
            <p aria-live="polite" className={`mt-3 text-sm ${slugState === "available" ? "text-success" : slugState === "taken" || slugState === "error" ? "text-danger" : "text-muted-foreground"}`}>
              {slugState === "available" && <Check className="mr-1 inline" size={15} />}{customerSlugMessage(data.slug, slugState)}
            </p>
          </>}

          {step === 4 && <>
            <p className="text-sm font-semibold text-primary">{copy.stepOf(3, 3, copy.progress[3])}</p>
            <h1 className="mt-3 text-3xl font-semibold tracking-[-0.04em]">Review your website details</h1>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">{copy.review.intro}</p>
            <section aria-labelledby="wizard-designs-heading" className="mt-7 rounded-card border border-border bg-muted/30 p-4 text-sm leading-6"><h2 className="font-semibold text-foreground" id="wizard-designs-heading">{copy.designs.title}</h2><p className="mt-1 text-muted-foreground">{copy.designs.intro}</p><p className="mt-1 text-muted-foreground">{copy.designs.later}</p></section>
            <div className="mt-5"><TemplatePickerErrorBoundary><TemplatePicker value={templateId} categoryFilter={data.businessType === "restaurant" ? "restaurant" : data.businessType === "personal" ? "personal" : data.businessType === "e-commerce" ? "e-commerce" : "cafe-bakery"} description="Choose a design" catalogValue={catalogTemplateId} onSelectCatalog={(id) => { setCatalogTemplateId(id); setGeneratedTemplateId(undefined); }} onChange={(id) => { setTemplateId(id); setCatalogTemplateId(undefined); setGeneratedTemplateId(undefined); }} selectedGeneratedTemplateId={generatedTemplateId} onSelectGenerated={(id) => { setGeneratedTemplateId(id); setCatalogTemplateId(undefined); }} generatedTemplates={generatedTemplates}/></TemplatePickerErrorBoundary></div>
            <dl className="mt-7 divide-y divide-border rounded-card border border-border bg-card px-5">
              {[["Business", data.businessName], ["Website type", websiteTypeLabel(categoryForBusinessType(data.businessType))], ["Description", data.description], ["Phone", data.phone || "Not added"], ["Email", data.email || "Not added"], ["Address", data.address || "Not added"], ["Website address", `/site/${data.slug}`]].map(([label, value]) => <div className="grid gap-1 py-4 sm:grid-cols-[130px_1fr] sm:gap-4" key={label}><dt className="text-sm font-medium text-muted-foreground">{label}</dt><dd className="break-words text-sm font-medium text-foreground">{value}</dd></div>)}
            </dl>
            {typeState.needsConfirmation && <WebsiteTypeConfirmation category={categoryForBusinessType(data.businessType)} checked={typeConfirmed} onChange={setTypeConfirmed}/>}
            {typeDialogOpen && initialType && <ConfirmationDialog title={copy.confirmDialog.title(chosenTypeLabel)} description={copy.confirmDialog.body(websiteTypeLabel(initialType), chosenTypeLabel)} confirmLabel={copy.confirmDialog.confirm(chosenTypeLabel)} cancelLabel={copy.confirmDialog.cancel} busy={busy} onCancel={() => setTypeDialogOpen(false)} onConfirm={() => submit(true)}/>}
          </>}

          {error && <p className="mt-5 rounded-xl border border-danger/30 bg-danger-soft px-4 py-3 text-sm text-danger" role="alert">{error}</p>}

          <div className="mt-8 flex flex-col-reverse gap-3 border-t border-border pt-6 sm:flex-row sm:justify-between">
            {step > (createAnother ? 2 : 1) ? <button className="inline-flex min-h-12 items-center justify-center gap-2 rounded-control border border-border px-5 text-sm font-semibold text-muted-foreground hover:bg-muted disabled:opacity-60" disabled={busy} onClick={() => void goBack()} type="button"><ArrowLeft size={16} /> Back</button> : <span />}
            {step < 4 ? <button className="inline-flex min-h-12 items-center justify-center gap-2 rounded-control bg-primary px-6 text-sm font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-60" disabled={busy} onClick={() => void continueStep()} type="button">{busy ? "Saving…" : step === 1 ? "Begin setup" : "Continue"}<ArrowRight size={16} /></button> : <button className="inline-flex min-h-12 items-center justify-center gap-2 rounded-control bg-primary px-6 text-sm font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-60" disabled={busy} onClick={() => submit()} type="button">{busy ? copy.creating : copy.create}<Check size={16} /></button>}
          </div>
        </section>
      </main>
    </div>
  );
}
