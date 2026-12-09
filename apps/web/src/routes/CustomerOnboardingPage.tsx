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
    if (this.state.failed) return <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900" role="alert"><p className="font-semibold">Template previews could not be displayed.</p><p className="mt-1">Your business details are still saved. You can try the template chooser again or return to the previous step.</p><button className="mt-3 min-h-10 rounded-lg border border-rose-300 bg-white px-3 font-semibold" onClick={() => this.setState({ failed: false })} type="button">Retry template chooser</button></div>;
    return this.props.children;
  }
}

class CustomerOnboardingErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(_error: Error, _info: ErrorInfo) { /* Keep the customer portal available after an unexpected wizard render failure. */ }
  render() {
    if (this.state.failed) return <main className="platform-auth flex min-h-screen items-center justify-center bg-background px-5 text-foreground"><section className="max-w-lg rounded-2xl border border-border bg-card p-7" role="alert"><h1 className="text-xl font-semibold">Your setup could not be displayed</h1><p className="mt-2 text-sm text-muted-foreground">Your saved progress is still available. Reload this page to try again, or return to your dashboard.</p><div className="mt-5 flex gap-3"><button className="min-h-10 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground" onClick={() => window.location.reload()} type="button">Reload setup</button><Link className="inline-flex min-h-10 items-center rounded-lg border border-border px-4 text-sm font-semibold" to="/customer/dashboard">Return to dashboard</Link></div></section></main>;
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
    return () => controller.abort();
  }, []);

  useEffect(() => {
    let active = true;
    void Promise.all([getOnboarding ? getOnboarding() : fetchCustomerOnboarding(), createAnother ? fetchCustomerDashboard() : Promise.resolve(undefined)]).then(([onboarding, dashboard]) => {
      if (!active) return;
      if (createAnother && !dashboard?.websiteUsage.canCreate) { navigate("/customer/dashboard", { replace: true }); return; }
      if (!createAnother && (onboarding.complete || onboarding.hasWebsite)) { navigate("/customer/dashboard", { replace: true }); return; }
      const restoredData = { ...emptyData, ...onboarding.data };
      if (templateSelection) restoredData.businessType = templateSelection.category === "restaurant" ? "restaurant" : templateSelection.category === "personal" ? "personal" : templateSelection.category === "e-commerce" ? "e-commerce" : "cafe";
      const restoredSlug = onboarding.data.slug || normalizeWebsiteSlug(onboarding.data.businessName || "");
      if (restoredSlug) restoredData.slug = restoredSlug;
      else delete restoredData.slug;
      setData(createAnother ? { ...emptyData, ...(templateSelection ? { businessType: templateSelection.category === "restaurant" ? "restaurant" as const : templateSelection.category === "personal" ? "personal" as const : templateSelection.category === "e-commerce" ? "e-commerce" as const : "cafe" as const } : {}) } : restoredData);
      if (templateSelection) {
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
  }, [createAnother, getOnboarding, navigate, templateSelection?.category, templateSelection?.catalogTemplateId]);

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

  const submit = () => {
    if (data.businessType === "personal" && !PersonalBuiltInTemplateIdSchema.safeParse(catalogTemplateId).success) {
      setError("Choose a Personal template before creating your website.");
      return;
    }
    return void submitCustomerWebsiteOnce({
      data,
      templateId: generatedTemplateId || catalogTemplateId ? undefined : templateId,
      catalogTemplateId: generatedTemplateId ? undefined : catalogTemplateId,
      generatedTemplateId,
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

  if (!loaded) return <div className="flex min-h-screen items-center justify-center bg-[#faf8f2] text-sm text-[#657168]">Loading your saved setup…</div>;

  const labels = ["Welcome", "Business", "Website address", "Review", "Create"];

  return (
    <div className="platform-auth min-h-screen bg-background px-5 pb-14 text-foreground sm:px-8">
      <header className="mx-auto flex h-[76px] max-w-4xl items-center justify-between">
        <Link className="inline-flex items-center gap-3 font-semibold" to="/customer/dashboard"><span className="flex size-10 items-center justify-center rounded-xl bg-[#e7efe8] text-[#176b4e]"><Coffee size={20} /></span>Habesha Sites</Link>
        <button className="text-sm font-medium text-[#657168] hover:text-[#176b4e] disabled:opacity-50" disabled={busy} onClick={() => void saveAndLeave()} type="button">Save and leave</button>
      </header>

      <main className="mx-auto max-w-3xl pt-7 sm:pt-12">
        <ol aria-label="Setup progress" className="mb-8 grid grid-cols-4 gap-2 sm:mb-10">
          {labels.map((label, index) => {
            const number = index + 1;
            const active = number <= step || (busy && step === 4 && number === 5);
            return <li className="min-w-0" key={label}><div className={`mb-2 h-1 rounded-full ${active ? "bg-[#176b4e]" : "bg-[#e0e5dc]"}`} /><span className={`text-[10px] font-semibold sm:text-xs ${active && number === (busy && step === 4 ? 5 : step) ? "text-[#176b4e]" : "text-[#849087]"}`}>{label}</span></li>;
          })}
        </ol>

        <section className="rounded-[26px] border border-[#e5e6dc] bg-white p-6 shadow-[0_24px_60px_-44px_rgba(30,54,39,.35)] sm:p-10" aria-live="polite">
          {step === 1 && <>
            <p className="text-sm font-semibold text-[#28724f]">A warm welcome</p>
            <h1 className="mt-3 text-3xl font-semibold tracking-[-0.04em] sm:text-4xl">Let’s bring your business online.</h1>
            <p className="mt-5 max-w-xl text-base leading-7 text-[#647067]">We’ll help you put together a welcoming website for your café or restaurant. First, tell us a little about your business; you can review everything before your draft is created.</p>
          </>}

          {step === 2 && <>
            <p className="text-sm font-semibold text-[#28724f]">Step 1 of 3 · Your business</p>
            <h1 className="mt-3 text-3xl font-semibold tracking-[-0.04em]">Tell us about your business</h1>
            <p className="mt-2 text-sm leading-6 text-[#69746c]">You can update these details later.</p>
            <div className="mt-7 grid gap-5 sm:grid-cols-2">
              <label className="space-y-2 text-sm font-semibold sm:col-span-2">Business name<input autoComplete="organization" className="w-full rounded-xl border border-[#dfe4dc] bg-[#fffefa] px-4 py-3 font-normal outline-none focus:border-[#57916d] focus:ring-4 focus:ring-[#176b4e]/10" maxLength={200} onChange={(event) => {
                const businessName = event.target.value;
                update({ businessName, ...(!slugEdited ? { slug: normalizeWebsiteSlug(businessName) } : {}) });
              }} value={data.businessName || ""} /></label>
              <label className="space-y-2 text-sm font-semibold sm:col-span-2">Business type<BaseSelect ariaLabel="Business type" className="rounded-xl border-[#dfe4dc] bg-[#fffefa] focus:border-[#57916d]" onValueChange={(value) => { const businessType = value as CustomerOnboardingData["businessType"]; update({ businessType }); setCatalogTemplateId(undefined); setGeneratedTemplateId(undefined); setTemplateId("modern-editorial"); }} options={businessTypeOptions} value={data.businessType || "cafe"} /></label>
              <label className="space-y-2 text-sm font-semibold sm:col-span-2">Short description<textarea className="min-h-28 w-full rounded-xl border border-[#dfe4dc] bg-[#fffefa] px-4 py-3 font-normal outline-none focus:border-[#57916d] focus:ring-4 focus:ring-[#176b4e]/10" maxLength={5000} onChange={(event) => update({ description: event.target.value })} placeholder="What makes your café or restaurant special?" value={data.description || ""} /></label>
              <label className="space-y-2 text-sm font-semibold">Business phone <span className="font-normal text-[#849087]">(optional)</span><input autoComplete="tel" className="w-full rounded-xl border border-[#dfe4dc] bg-[#fffefa] px-4 py-3 font-normal outline-none focus:border-[#57916d]" maxLength={40} onChange={(event) => update({ phone: event.target.value })} value={data.phone || ""} /></label>
              <label className="space-y-2 text-sm font-semibold">Business email <span className="font-normal text-[#849087]">(optional)</span><input autoComplete="email" className="w-full rounded-xl border border-[#dfe4dc] bg-[#fffefa] px-4 py-3 font-normal outline-none focus:border-[#57916d]" maxLength={254} onChange={(event) => update({ email: event.target.value })} type="email" value={data.email || ""} /></label>
              <label className="space-y-2 text-sm font-semibold sm:col-span-2">Address <span className="font-normal text-[#849087]">(optional)</span><input autoComplete="street-address" className="w-full rounded-xl border border-[#dfe4dc] bg-[#fffefa] px-4 py-3 font-normal outline-none focus:border-[#57916d]" maxLength={250} onChange={(event) => update({ address: event.target.value })} value={data.address || ""} /></label>
            </div>
          </>}

          {step === 3 && <>
            <p className="text-sm font-semibold text-[#28724f]">Step 2 of 3 · Website address</p>
            <h1 className="mt-3 text-3xl font-semibold tracking-[-0.04em]">Choose your website address</h1>
            <p className="mt-2 text-sm leading-6 text-[#69746c]">Your business name is shown on the website. Choose a short address customers can remember.</p>
            <label className="mt-7 block space-y-2 text-sm font-semibold">Website address
              <div className="flex items-center rounded-xl border border-[#dfe4dc] bg-[#fffefa] focus-within:border-[#57916d] focus-within:ring-4 focus-within:ring-[#176b4e]/10"><span className="pl-4 text-sm text-[#829087]">/site/</span><input autoCapitalize="none" autoCorrect="off" className="min-w-0 flex-1 rounded-r-xl bg-transparent px-2 py-3 font-normal outline-none" maxLength={63} onChange={(event) => { setSlugEdited(true); update({ slug: normalizeWebsiteSlug(event.target.value) }); }} value={data.slug || ""} /></div>
            </label>
            <p aria-live="polite" className={`mt-3 text-sm ${slugState === "available" ? "text-[#28724f]" : slugState === "taken" || slugState === "error" ? "text-red-700" : "text-[#748077]"}`}>
              {slugState === "available" && <Check className="mr-1 inline" size={15} />}{customerSlugMessage(data.slug, slugState)}
            </p>
          </>}

          {step === 4 && <>
            <p className="text-sm font-semibold text-[#28724f]">Step 3 of 3 · Review</p>
            <h1 className="mt-3 text-3xl font-semibold tracking-[-0.04em]">Review your website details</h1>
            <p className="mt-2 text-sm leading-6 text-[#69746c]">Your new website will be saved as a private draft. You can edit and publish it when it’s ready.</p>
            <div className="mt-7"><TemplatePickerErrorBoundary><TemplatePicker value={templateId} categoryFilter={data.businessType === "restaurant" ? "restaurant" : data.businessType === "personal" ? "personal" : data.businessType === "e-commerce" ? "e-commerce" : "cafe-bakery"} description="Choose a design" catalogValue={catalogTemplateId} onSelectCatalog={(id) => { setCatalogTemplateId(id); setGeneratedTemplateId(undefined); }} onChange={(id) => { setTemplateId(id); setCatalogTemplateId(undefined); setGeneratedTemplateId(undefined); }} selectedGeneratedTemplateId={generatedTemplateId} onSelectGenerated={(id) => { setGeneratedTemplateId(id); setCatalogTemplateId(undefined); }} generatedTemplates={generatedTemplates}/></TemplatePickerErrorBoundary></div>
            <dl className="mt-7 divide-y divide-border rounded-2xl border border-border bg-card px-5">
              {[["Business", data.businessName], ["Type", data.businessType === "restaurant" ? "Restaurant" : data.businessType === "personal" ? "Personal" : data.businessType === "e-commerce" ? "E-commerce store" : "Café"], ["Description", data.description], ["Phone", data.phone || "Not added"], ["Email", data.email || "Not added"], ["Address", data.address || "Not added"], ["Website address", `/site/${data.slug}`]].map(([label, value]) => <div className="grid gap-1 py-4 sm:grid-cols-[130px_1fr] sm:gap-4" key={label}><dt className="text-sm font-medium text-muted-foreground">{label}</dt><dd className="break-words text-sm font-medium text-foreground">{value}</dd></div>)}
            </dl>
          </>}

          {error && <p className="mt-5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800" role="alert">{error}</p>}

          <div className="mt-8 flex flex-col-reverse gap-3 border-t border-[#eef0e9] pt-6 sm:flex-row sm:justify-between">
            {step > (createAnother ? 2 : 1) ? <button className="inline-flex min-h-12 items-center justify-center gap-2 rounded-full border border-[#d9e0d8] px-5 text-sm font-semibold text-[#405449] hover:bg-[#f4f6f1] disabled:opacity-60" disabled={busy} onClick={() => void goBack()} type="button"><ArrowLeft size={16} /> Back</button> : <span />}
            {step < 4 ? <button className="inline-flex min-h-12 items-center justify-center gap-2 rounded-full bg-[#176b4e] px-6 text-sm font-semibold text-white hover:bg-[#10573e] disabled:opacity-60" disabled={busy} onClick={() => void continueStep()} type="button">{busy ? "Saving…" : step === 1 ? "Begin setup" : "Continue"}<ArrowRight size={16} /></button> : <button className="inline-flex min-h-12 items-center justify-center gap-2 rounded-full bg-[#176b4e] px-6 text-sm font-semibold text-white hover:bg-[#10573e] disabled:opacity-60" disabled={busy} onClick={() => void submit()} type="button">{busy ? "Creating draft…" : "Create my website draft"}<Check size={16} /></button>}
          </div>
        </section>
      </main>
    </div>
  );
}
