import { Component, useCallback, useEffect, useMemo, useRef, useState, type ErrorInfo, type ReactNode } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router";
import { BaseSelect } from "@/components/ui/select";
import { ArrowLeft, ArrowRight, Check, Coffee, Compass, LifeBuoy, LogOut, MoveUpRight } from "lucide-react";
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
import { failureKind, notify, reportFormErrors } from "@/lib/notify";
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
import { GuidedTour, type InteractiveTourStep } from "@/features/guidance/GuidedTour";
import { RECOMMENDED_DESIGN, nextWizardGuideStep, previousWizardGuideStep, useWizardGuide, wizardGuideSteps, type WizardGuideStepId } from "@/features/guidance/wizardGuide";

const copy = guidance.wizard;
const guideCopy = guidance.wizardGuide;
const inputClass = "w-full rounded-xl border border-border bg-card px-4 py-3 text-base font-normal outline-none focus:border-ring focus:ring-4 focus:ring-ring/15 aria-[invalid=true]:border-danger aria-[invalid=true]:ring-4 aria-[invalid=true]:ring-danger/15";
type FieldErrorKey = keyof typeof guidance.wizard.fieldErrors;
import { AccountCategoryKeySchema, type CustomerWebsiteTypes } from "@habesha/contracts";

/** A new customer starts with nothing chosen: the website type is the first thing they pick. */
const emptyData: Partial<CustomerOnboardingData> = {};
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
  const { getOnboarding, invalidateOnboarding, refreshOnboarding, requestSignOut } = useCustomerPortal();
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
  // No design is picked until the customer picks one, so a new account never starts on a hidden design.
  const [templateId, setTemplateId] = useState<CafeTemplateDesignId>();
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
  const descriptionRef = useRef<HTMLTextAreaElement>(null);
  const phoneRef = useRef<HTMLInputElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const slugRef = useRef<HTMLInputElement>(null);
  const typeRef = useRef<HTMLDivElement>(null);
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<FieldErrorKey, string>>>({});
  /** The website type section pulses when suggestions are asked for before a type is chosen. */
  const [typeFlash, setTypeFlash] = useState(false);
  const businessNameRef = useRef<HTMLInputElement>(null);
  const [narrow, setNarrow] = useState(() => typeof window !== "undefined" && window.innerWidth < 768);
  useEffect(() => { const onResize = () => setNarrow(window.innerWidth < 768); window.addEventListener("resize", onResize); return () => window.removeEventListener("resize", onResize); }, []);
  const [helpOpen, setHelpOpen] = useState(false);
  const typeKey = categoryForBusinessType(data.businessType);
  const guideSteps = useMemo(() => wizardGuideSteps({ typeChoosable: !typeState.locked, needsConfirmation: typeState.needsConfirmation }), [typeState.locked, typeState.needsConfirmation]);
  // The walkthrough is for a customer making their first website; adding another website skips it.
  const [loadFailed, setLoadFailed] = useState(false);
  const guide = useWizardGuide({ eligible: loaded && !createAnother && !loadFailed, page: step, steps: guideSteps });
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
      // With one type to choose from (or none left) it is set for them; otherwise it stays unchosen until they pick.
      const withAccountType = (value: Partial<CustomerOnboardingData>): Partial<CustomerOnboardingData> => {
        if (state.locked) return { ...value, businessType: businessTypeForCategory(state.locked) };
        if (!value.businessType) return state.allowed.length === 1 ? { ...value, businessType: businessTypeForCategory(state.allowed[0]!) } : value;
        return state.allowed.length > 0 && !state.allowed.includes(categoryForBusinessType(value.businessType)) ? { ...value, businessType: businessTypeForCategory(state.allowed[0]!) } : value;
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
        setTemplateId(undefined);
        setGeneratedTemplateId(undefined);
      }
      setSlugEdited(createAnother ? false : Boolean(onboarding.data.slug));
      setStep(createAnother ? 2 : onboarding.step);
      setLoaded(true);
    }).catch(() => {
      if (active) { setError(copy.errors.loadFailed); setLoadFailed(true); setLoaded(true); }
    });
    return () => { active = false; };
  }, [createAnother, getOnboarding, navigate, requestedType, templateSelection?.category, templateSelection?.catalogTemplateId]);

  useEffect(() => {
    if (!loaded || createAnother || step === 1) return;
    if (!shouldAutosaveCustomerProgress(step, data, slugState)) return;
    const timer = window.setTimeout(() => {
      void persist(Math.min(step, 4)).catch((cause: unknown) => {
        // A rejected value is one still being typed: it is saved once it is complete, so nothing to say.
        // Real connection or server problems get a red toast with Try again.
        if (failureKind(cause) === "validation") return;
        notify.failure(cause, copy.errors.saveFailed, { id: "wizard-save", retry: () => void persist(Math.min(step, 4)).catch(() => undefined) });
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

  const update = (patch: Partial<CustomerOnboardingData>) => {
    setData((current) => ({ ...current, ...patch }));
    // Changing a field clears its own red message.
    setFieldErrors((current) => {
      const keys = Object.keys(patch).map((key) => (key === "businessType" ? "websiteType" : key)) as FieldErrorKey[];
      if (!keys.some((key) => current[key])) return current;
      const next = { ...current };
      for (const key of keys) delete next[key];
      return next;
    });
  };

  /** What blocks "Your business": every mistake, with its short message. */
  const businessErrors = (): Partial<Record<FieldErrorKey, string>> => {
    const messages = copy.fieldErrors;
    const shape = CustomerOnboardingDataSchema.shape;
    return {
      ...(!data.businessType ? { websiteType: messages.websiteType } : {}),
      ...(!data.businessName?.trim() ? { businessName: messages.businessName } : {}),
      ...(!data.description?.trim() ? { description: messages.description } : {}),
      ...(data.phone && !shape.phone.safeParse(data.phone).success ? { phone: messages.phone } : {}),
      ...(data.email && !shape.email.safeParse(data.email).success ? { email: messages.email } : {}),
    };
  };
  /** Marks the fields red, says how many need attention, and moves to the first one. */
  const showFieldErrors = (errors: Partial<Record<FieldErrorKey, string>>) => {
    setFieldErrors(errors);
    return reportFormErrors([
      { element: typeRef.current?.querySelector<HTMLElement>("[role=radio]"), invalid: Boolean(errors.websiteType) },
      { element: businessNameRef.current, invalid: Boolean(errors.businessName) },
      { element: descriptionRef.current, invalid: Boolean(errors.description) },
      { element: phoneRef.current, invalid: Boolean(errors.phone) },
      { element: emailRef.current, invalid: Boolean(errors.email) },
      { element: slugRef.current, invalid: Boolean(errors.slug) },
    ]);
  };

  /** Suggestions depend on the website type: without one, say so and point at the type cards. */
  const needType = () => {
    notify.warning(guideCopy.needType, { id: "need-type" });
    setTypeFlash(true);
    window.setTimeout(() => setTypeFlash(false), 2400);
    const section = typeRef.current;
    section?.scrollIntoView({ block: "center", behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    section?.querySelector<HTMLElement>("[role=radio]")?.focus({ preventScroll: true });
  };
  const typeMissing = !typeState.locked && !data.businessType;
  // The guide can't suggest names or descriptions without a type (a resumed guide, or Back from a later page).
  useEffect(() => {
    if (!guide.open || !typeMissing || !loaded) return;
    if (guide.step === "business-name" || guide.step === "description") { guide.goTo("website-type"); needType(); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [guide.open, guide.step, typeMissing, loaded]);

  const continueStep = async () => {
    if (continueLock.current || busy) return;
    setError(undefined);
    if (step === 2 && !fullData.success && showFieldErrors(businessErrors())) return;
    if (step === 3 && slugState !== "available") { showFieldErrors({ slug: copy.fieldErrors.slug }); return; }
    const nextStep = Math.min(4, step + 1);
    continueLock.current = true;
    setBusy(true);
    try {
      if (step > 1) await persist(nextStep);
      setStep(nextStep);
    }
    catch (cause) {
      if (failureKind(cause) === "validation" && step === 3) showFieldErrors({ slug: copy.fieldErrors.slug });
      else notify.failure(cause, copy.errors.saveFailed, { id: "wizard-save", retry: () => void continueStep() });
    }
    finally { continueLock.current = false; setBusy(false); }
  };

  const goBack = async () => {
    const previousStep = Math.max(createAnother ? 2 : 1, step - 1);
    setError(undefined);
    setBusy(true);
    try { await persist(previousStep); setStep(previousStep); }
    catch (cause) { notify.failure(cause, copy.errors.saveFailed, { id: "wizard-save", retry: () => void goBack() }); }
    finally { setBusy(false); }
  };

  /** Saves what the customer has typed so far, then asks the portal to sign them out; the wizard resumes here next time. */
  const saveAndSignOut = async () => {
    setError(undefined);
    setBusy(true);
    try { if (step > 1) await persist(step); }
    catch { /* An address that isn't valid yet can't be saved; everything saved before it is kept. */ }
    finally { setBusy(false); }
    requestSignOut?.();
  };

  /** Moves the guide on from a step: within the page, or with the wizard's own Continue/Back when the next step is on another page. */
  const guideNext = (id: WizardGuideStepId) => { const next = nextWizardGuideStep(guideSteps, id); if (next.changesPage) void continueStep(); else guide.goTo(next.step); };
  const guideBack = (id: WizardGuideStepId) => { const previous = previousWizardGuideStep(guideSteps, id); if (previous.changesPage) void goBack(); else guide.goTo(previous.step); };
  const focusField = (field: HTMLInputElement | HTMLTextAreaElement | null, value: string) => window.requestAnimationFrame(() => { if (field) { field.focus(); field.setSelectionRange(value.length, value.length); } });
  const pickBusinessName = (businessName: string) => { update({ businessName, ...(!slugEdited ? { slug: normalizeWebsiteSlug(businessName) } : {}) }); focusField(businessNameRef.current, businessName); };
  const insertDescriptionExample = (example: string) => { update({ description: example }); focusField(descriptionRef.current, example); };
  /** Enter in a guided field does what the bubble's Next would. */
  const enterAdvances = (id: WizardGuideStepId, ready: boolean) => (event: { key: string; preventDefault: () => void }) => { if (event.key === "Enter" && guide.open && guide.step === id && ready) { event.preventDefault(); guideNext(id); } };

  const submit = (typeChangeConfirmed = false) => {
    const websiteType = categoryForBusinessType(data.businessType);
    if (typeState.needsConfirmation && !typeConfirmed) {
      notify.error(copy.review.confirmRequired(websiteTypeLabel(websiteType)), { id: "wizard-create" });
      return;
    }
    if (typeState.needsConfirmation && initialType && websiteType !== initialType && !typeChangeConfirmed) {
      setTypeDialogOpen(true);
      return;
    }
    setTypeDialogOpen(false);
    if (!generatedTemplateId && !catalogTemplateId && !templateId) {
      notify.error(copy.designs.required, { id: "wizard-create" });
      return;
    }
    if (data.businessType === "personal" && !PersonalBuiltInTemplateIdSchema.safeParse(catalogTemplateId).success) {
      notify.error(copy.errors.personalTemplate, { id: "wizard-create" });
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
      // Creation failures are red toasts (server and connection problems get their own words).
      setError: (message) => { if (message) notify.error(message, { id: "wizard-create" }); },
      create: async (input) => {
        const result = await createCustomerWebsite(input);
        guide.finish();
        // The portal stops sending this customer back to setup before the editor opens.
        await refreshOnboarding?.();
        return result;
      },
      navigate,
      onSlugTaken: () => setSlugAvailability({ slug: data.slug || "", status: "taken" }),
    });
  };

  if (!loaded) return <div className="flex min-h-screen items-center justify-center bg-background text-sm text-muted-foreground">Loading your saved setup…</div>;

  const labels = copy.progress;
  const chosenTypeLabel = websiteTypeLabel(categoryForBusinessType(data.businessType));
  const header = copy.header;
  const brand = <><span className="flex size-10 items-center justify-center rounded-xl bg-muted text-primary"><Coffee size={20} /></span>Ethio Sites</>;
  const suggestedSlug = normalizeWebsiteSlug(data.businessName || "");
  const recommendedId = RECOMMENDED_DESIGN[typeKey];
  const recommended = publicTemplateIds?.has(recommendedId) ? { id: recommendedId, label: guideCopy.recommended[typeKey] } : undefined;
  const descriptionLength = (data.description || "").trim().length;
  const nameReady = Boolean(data.businessName?.trim());
  const contactShape = CustomerOnboardingDataSchema.shape;
  const contactEmpty = !data.phone && !data.email && !data.address;
  const contactReady = contactShape.phone.safeParse(data.phone || "").success && contactShape.email.safeParse(data.email || "").success;
  const designChosen = Boolean(generatedTemplateId || catalogTemplateId || templateId);
  const steps = guideCopy.steps;
  const ready: Partial<Record<WizardGuideStepId, boolean>> = { "website-type": Boolean(data.businessType), "business-name": nameReady, description: Boolean(data.description?.trim()), contact: contactReady, address: slugState === "available", design: designChosen, confirm: typeConfirmed };
  const extras: Partial<Record<WizardGuideStepId, ReactNode>> = {
    "business-name": <div className="gt-chips">{steps["business-name"].suggestions[typeKey].map((name) => <button className="gt-chip" key={name} onClick={() => pickBusinessName(name)} type="button">{name}</button>)}</div>,
    "website-type": <ul className="gt-list">{typeState.allowed.map((category) => <li key={category}>{steps["website-type"].questions[category]}</li>)}</ul>,
    description: <div className="gt-chips gt-chips--row">{steps.description.examples[typeKey].map((example) => <button aria-label={example.text} className="gt-chip" key={example.label} onClick={() => insertDescriptionExample(example.text)} title={example.text} type="button">{example.label}</button>)}</div>,
    address: <>
      <p aria-live="polite" className={`text-sm font-semibold ${slugState === "available" ? "text-success" : slugState === "taken" || slugState === "error" ? "text-danger" : "text-muted-foreground"}`}>{customerSlugMessage(data.slug, slugState)}</p>
      {suggestedSlug && suggestedSlug !== data.slug && <div className="gt-chips"><button className="gt-chip" onClick={() => { setSlugEdited(false); update({ slug: suggestedSlug }); }} type="button">{guideCopy.useSuggestion(suggestedSlug)}</button></div>}
    </>,
  };
  /**
   * One set of controls: while the guide is open its bubble moves the customer forward and back, so the
   * form's own Back and Continue are hidden, except a form button the guide is pointing at (Begin setup, Create).
   * Hiding the guide brings them back.
   */
  const guideControls = guide.open && guide.step !== undefined;
  const tourSteps: InteractiveTourStep[] = guideSteps.map((id) => {
    const copyFor = steps[id] as { title: string; body: string; blocked?: string };
    const next = nextWizardGuideStep(guideSteps, id);
    const previous = previousWizardGuideStep(guideSteps, id);
    return {
      id,
      title: copyFor.title,
      body: copyFor.body,
      target: `[data-guide="${id}"]`,
      content: extras[id],
      canAdvance: ready[id],
      blockedMessage: copyFor.blocked,
      hideNext: id === "welcome" || id === "create",
      nextLabel: next.changesPage ? guideCopy.continue : guideCopy.next,
      ...(id === "contact" && contactEmpty ? { skip: { label: guideCopy.skip, onClick: () => guideNext(id) } } : {}),
      onNext: () => guideNext(id),
      ...(previous.step ? { onBack: () => guideBack(id) } : {}),
    };
  });

  return (
    <div className="platform-auth min-h-screen bg-background px-5 pb-14 text-foreground sm:px-8">
      <header className="mx-auto flex h-[76px] max-w-4xl items-center justify-between">
        {createAnother ? <Link className="inline-flex items-center gap-3 font-semibold" to="/customer/dashboard">{brand}</Link> : <span className="inline-flex items-center gap-2 whitespace-nowrap font-semibold sm:gap-3">{brand}</span>}
        <div className="relative flex items-center gap-0.5 sm:gap-1">
          <button aria-controls="wizard-help" aria-expanded={helpOpen} className="inline-flex min-h-11 items-center gap-1.5 whitespace-nowrap rounded-control px-2 text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground sm:px-3" onClick={() => setHelpOpen((open) => !open)} type="button"><LifeBuoy aria-hidden="true" size={16}/>{header.needHelp}</button>
          {createAnother
            ? <Link className="inline-flex min-h-11 items-center rounded-control px-3 text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground" to="/customer/dashboard">{header.cancel}</Link>
            : <button className="inline-flex min-h-11 items-center gap-1.5 whitespace-nowrap rounded-control px-2 text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground sm:px-3 disabled:opacity-50" disabled={busy} onClick={() => void saveAndSignOut()} type="button"><LogOut aria-hidden="true" size={16}/>{header.signOut}</button>}
          {helpOpen && <div aria-labelledby="wizard-help-title" className="absolute right-0 top-full z-30 mt-2 w-[min(20rem,calc(100vw-2.5rem))] rounded-card border border-border bg-card p-4 text-sm shadow-overlay" id="wizard-help" onKeyDown={(event) => { if (event.key === "Escape") setHelpOpen(false); }} role="region">
            <h2 className="font-semibold" id="wizard-help-title">{header.helpTitle}</h2>
            <p className="mt-1 leading-5 text-muted-foreground">{header.helpSaved}</p>
            {guide.available && <button className="mt-3 inline-flex min-h-11 w-full items-center gap-2 rounded-control border border-border px-3 font-semibold hover:bg-muted" onClick={() => { guide.show(); setHelpOpen(false); }} type="button"><Compass aria-hidden="true" size={16}/>{header.showGuide}</button>}
            <a className="mt-2 inline-flex min-h-11 w-full items-center gap-2 rounded-control border border-border px-3 font-semibold hover:bg-muted" href="/customer/support" rel="noopener" target="_blank"><LifeBuoy aria-hidden="true" size={16}/>{header.contactSupport}<MoveUpRight aria-hidden="true" className="ml-auto" size={14}/></a>
            <p className="mt-1 text-xs text-muted-foreground">{header.contactSupportHint}</p>
          </div>}
        </div>
      </header>

      <main className="mx-auto max-w-3xl pt-7 sm:pt-12">
        <ol aria-label={copy.progressLabel} className="mb-8 grid grid-cols-4 gap-2 sm:mb-10">
          {labels.map((label, index) => {
            const number = index + 1;
            return <li aria-current={number === step ? "step" : undefined} className="min-w-0" key={label}><div className={`mb-2 h-1.5 rounded-full ${number <= step ? "bg-primary" : "bg-muted"}`} /><span className={`block truncate text-xs font-semibold ${number === step ? "text-primary" : "text-muted-foreground"}`}>{label}</span></li>;
          })}
        </ol>

        <section className="rounded-sheet border border-border bg-card p-6 shadow-overlay sm:p-10">
          {selectionNotice && <p className="mb-6 rounded-xl border border-info/30 bg-info-soft px-4 py-3 text-sm text-info" role="status">{selectionNotice}</p>}
          {guide.available && !guide.open && <button className="mb-5 inline-flex min-h-10 items-center gap-1.5 rounded-full border border-primary/30 bg-primary/5 px-3 text-sm font-semibold text-primary hover:bg-primary/10" onClick={guide.show} type="button"><Compass aria-hidden="true" size={15}/>{guideCopy.show}</button>}
          {step === 1 && <>
            <p className="text-sm font-semibold text-primary">A warm welcome</p>
            <h1 className="mt-3 text-3xl font-semibold tracking-[-0.04em] sm:text-4xl">Let’s bring your business online.</h1>
            <p className="mt-5 max-w-xl text-base leading-7 text-muted-foreground">{copy.welcomeLead}</p>
          </>}

          {step === 2 && <>
            <h1 className="text-3xl font-semibold tracking-[-0.04em]">Tell us about your business</h1>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">{copy.businessIntro}</p>
            <div className="mt-7 grid gap-5 sm:grid-cols-2">
              {typeState.locked ? <LockedWebsiteType category={typeState.locked}/> : <div className={`sm:col-span-2 rounded-card ${typeFlash ? "wizard-flash" : ""}`} data-guide="website-type" ref={typeRef}>
                <WebsiteTypeChooser allowed={typeState.allowed} designCounts={designCounts} onChange={(category) => { update({ businessType: businessTypeForCategory(category) }); setCatalogTemplateId(undefined); setGeneratedTemplateId(undefined); setTemplateId(undefined); setTypeConfirmed(false); guide.complete("website-type"); }} types={websiteTypes} value={data.businessType ? categoryForBusinessType(data.businessType) : undefined}/>
                {fieldErrors.websiteType && <p className="mt-2 text-sm font-medium text-danger">{fieldErrors.websiteType}</p>}
              </div>}
              <div className="sm:col-span-2" data-guide="business-name"><GuidedField error={fieldErrors.businessName} guide={copy.fields.businessName} label="Business name" onHelpOpen={typeMissing ? needType : undefined}>{(field) => <input {...field} autoComplete="organization" className={inputClass} enterKeyHint="next" maxLength={200} onChange={(event) => {
                const businessName = event.target.value;
                update({ businessName, ...(!slugEdited ? { slug: normalizeWebsiteSlug(businessName) } : {}) });
              }} onKeyDown={enterAdvances("business-name", nameReady)} ref={businessNameRef} value={data.businessName || ""} />}</GuidedField></div>
              <div className="sm:col-span-2" data-guide="description"><GuidedField error={fieldErrors.description} guide={copy.fields.description} label="Short description" onHelpOpen={typeMissing ? needType : undefined}>{(field) => <>
                <textarea {...field} className={`min-h-28 ${inputClass}`} maxLength={5000} onChange={(event) => update({ description: event.target.value })} placeholder="What makes your business special?" ref={descriptionRef} value={data.description || ""} />
                <p className="flex flex-wrap justify-between gap-x-3 gap-y-1 text-xs leading-5 text-muted-foreground"><span>{copy.description.tip}</span><span aria-live="polite" className={descriptionLength >= 80 && descriptionLength <= 250 ? "font-semibold text-success" : "font-semibold"}>{copy.description.count(descriptionLength)}</span></p>
              </>}</GuidedField></div>
              <div className="grid gap-5 sm:col-span-2 sm:grid-cols-2" data-guide="contact">
                <GuidedField error={fieldErrors.phone} guide={copy.fields.phone} label="Business phone" optional>{(field) => <input {...field} ref={phoneRef} autoComplete="tel" className={inputClass} inputMode="tel" maxLength={40} onChange={(event) => update({ phone: event.target.value })} type="tel" value={data.phone || ""} />}</GuidedField>
                <GuidedField error={fieldErrors.email} guide={copy.fields.email} label="Business email" optional>{(field) => <input {...field} ref={emailRef} autoCapitalize="none" autoComplete="email" className={inputClass} inputMode="email" maxLength={254} onChange={(event) => update({ email: event.target.value })} type="email" value={data.email || ""} />}</GuidedField>
                <GuidedField className="sm:col-span-2" guide={copy.fields.address} label="Address" optional>{(field) => <input {...field} autoComplete="street-address" className={inputClass} maxLength={250} onChange={(event) => update({ address: event.target.value })} value={data.address || ""} />}</GuidedField>
              </div>
            </div>
          </>}

          {step === 3 && <>
            <h1 className="text-3xl font-semibold tracking-[-0.04em]">Choose your website address</h1>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">Your business name is shown on the website. Choose a short address customers can remember.</p>
            <div className="mt-7" data-guide="address">
              <GuidedField error={fieldErrors.slug} guide={copy.fields.slug} label="Website address">{(field) => <div className={`flex items-center rounded-xl border bg-card focus-within:ring-4 ${fieldErrors.slug ? "border-danger ring-4 ring-danger/15" : "border-border focus-within:border-ring focus-within:ring-ring/15"}`}><span className="pl-4 text-sm text-muted-foreground">/site/</span><input {...field} autoCapitalize="none" autoCorrect="off" className="min-w-0 flex-1 rounded-r-xl bg-transparent px-2 py-3 text-base font-normal outline-none" inputMode="url" maxLength={63} ref={slugRef} onChange={(event) => { setSlugEdited(true); update({ slug: normalizeWebsiteSlug(event.target.value) }); }} onKeyDown={enterAdvances("address", slugState === "available")} spellCheck={false} value={data.slug || ""} /></div>}</GuidedField>
              <p aria-live="polite" className={`mt-3 text-sm ${slugState === "available" ? "text-success" : slugState === "taken" || slugState === "error" ? "text-danger" : "text-muted-foreground"}`}>
                {slugState === "available" && <Check className="mr-1 inline" size={15} />}{customerSlugMessage(data.slug, slugState)}
              </p>
            </div>
          </>}

          {step === 4 && <>
            <h1 className="text-3xl font-semibold tracking-[-0.04em]">Review your website details</h1>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">{copy.review.intro}</p>
            <section aria-labelledby="wizard-designs-heading" className="mt-7 rounded-card border border-border bg-muted/30 p-4 text-sm leading-6"><h2 className="font-semibold text-foreground" id="wizard-designs-heading">{copy.designs.title}</h2><p className="mt-1 text-muted-foreground">{copy.designs.intro}</p><p className="mt-1 text-muted-foreground">{copy.designs.later}</p></section>
            <div className="mt-5" data-guide="design"><TemplatePickerErrorBoundary><TemplatePicker value={templateId} categoryFilter={data.businessType === "restaurant" ? "restaurant" : data.businessType === "personal" ? "personal" : data.businessType === "e-commerce" ? "e-commerce" : "cafe-bakery"} description="Choose a design" catalogValue={catalogTemplateId} onSelectCatalog={(id) => { setCatalogTemplateId(id); setGeneratedTemplateId(undefined); guide.complete("design"); }} onChange={(id) => { setTemplateId(id); setCatalogTemplateId(undefined); setGeneratedTemplateId(undefined); guide.complete("design"); }} selectedGeneratedTemplateId={generatedTemplateId} onSelectGenerated={(id) => { setGeneratedTemplateId(id); setCatalogTemplateId(undefined); guide.complete("design"); }} generatedTemplates={generatedTemplates} recommended={recommended}/></TemplatePickerErrorBoundary></div>
            <dl className="mt-7 divide-y divide-border rounded-card border border-border bg-card px-5">
              {[["Business", data.businessName], ["Website type", websiteTypeLabel(categoryForBusinessType(data.businessType))], ["Description", data.description], ["Phone", data.phone || "Not added"], ["Email", data.email || "Not added"], ["Address", data.address || "Not added"], ["Website address", `/site/${data.slug}`]].map(([label, value]) => <div className="grid gap-1 py-4 sm:grid-cols-[130px_1fr] sm:gap-4" key={label}><dt className="text-sm font-medium text-muted-foreground">{label}</dt><dd className="break-words text-sm font-medium text-foreground">{value}</dd></div>)}
            </dl>
            {typeState.needsConfirmation && <div data-guide="confirm"><WebsiteTypeConfirmation category={categoryForBusinessType(data.businessType)} checked={typeConfirmed} onChange={(checked) => { setTypeConfirmed(checked); if (checked) guide.complete("confirm"); }}/></div>}
            {typeDialogOpen && initialType && <ConfirmationDialog title={copy.confirmDialog.title(chosenTypeLabel)} description={copy.confirmDialog.body(websiteTypeLabel(initialType), chosenTypeLabel)} confirmLabel={copy.confirmDialog.confirm(chosenTypeLabel)} cancelLabel={copy.confirmDialog.cancel} busy={busy} onCancel={() => setTypeDialogOpen(false)} onConfirm={() => submit(true)}/>}
          </>}

          {error && <p className="mt-5 rounded-xl border border-danger/30 bg-danger-soft px-4 py-3 text-sm text-danger" role="alert">{error}</p>}

          <div className="mt-8 flex flex-col-reverse gap-3 border-t border-border pt-6 sm:flex-row sm:justify-between">
            {step > (createAnother ? 2 : 1) ? <button aria-hidden={guideControls || undefined} className={`inline-flex min-h-12 items-center justify-center gap-2 rounded-control border border-border px-5 text-sm font-semibold text-muted-foreground hover:bg-muted disabled:opacity-60 ${guideControls ? "invisible" : ""}`} disabled={busy} onClick={() => void goBack()} type="button"><ArrowLeft size={16} /> Back</button> : <span />}
            {step < 4 ? <button aria-hidden={(guideControls && step > 1) || undefined} className={`inline-flex min-h-12 items-center justify-center gap-2 rounded-control bg-primary px-6 text-sm font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-60 ${guideControls && step > 1 ? "invisible" : ""}`} data-guide={step === 1 ? "welcome" : undefined} disabled={busy} onClick={() => void continueStep()} type="button">{busy ? "Saving…" : step === 1 ? "Begin setup" : "Continue"}<ArrowRight size={16} /></button> : <button className="inline-flex min-h-12 items-center justify-center gap-2 rounded-control bg-primary px-6 text-sm font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-60" data-guide="create" disabled={busy} onClick={() => submit()} type="button">{busy ? copy.creating : copy.create}<Check size={16} /></button>}
          </div>
        </section>
      </main>
      {guide.open && guide.step && <GuidedTour closeLabel={guideCopy.hide} countLabel={guideCopy.count} index={Math.max(0, guideSteps.indexOf(guide.step))} interactive label={guideCopy.label} narrow={narrow} onClose={(outcome) => (outcome === "completed" ? guide.finish() : guide.hide())} onIndexChange={(index) => guide.goTo(guideSteps[index])} showBar={false} steps={tourSteps} />}
    </div>
  );
}
