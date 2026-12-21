import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router";
import { CreateWebsiteInputSchema, WebsiteSlugSchema, type CafeTemplateDesignId } from "@habesha/contracts";
import { ApiError } from "@/lib/apiClient";
import { notify, reportFormErrors } from "@/lib/notify";
import { createWebsite, WebsiteCreationResponseError } from "@/features/websites/websiteApi";
import { getPublicWebsiteUrl } from "@/features/websites/publicWebsiteUrl";
import { TemplatePicker } from "@/features/websites/TemplatePicker";
import { fetchAdminCafeTemplates } from "@/features/admin/generatedTemplateApi";
import type { GeneratedTemplate } from "@habesha/contracts";
import { builtInTemplateCatalog } from "@/templates/catalog";
import { localDateTimeToIso, WebsiteExpirationPicker } from "@/components/WebsiteExpirationPicker";
import { buttonClassName } from "@/components/ui/button";
import { controlClassName } from "@/components/ui/field";
import { cx } from "@/lib/cx";
import { ArrowLeft, Check } from "lucide-react";
import { PageHeader } from "@/components/ui/panel";

export function CreateWebsitePage() {
  const navigate = useNavigate();
  const [slug, setSlug] = useState("");
  const [businessName, setBusinessName] = useState("");
  const [description, setDescription] = useState("");
  const [expiresOn, setExpiresOn] = useState("");
  const [expiresAtTime, setExpiresAtTime] = useState("23:59");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const formRef = useRef<HTMLFormElement>(null);
  /** Marks each field's own message, then a red toast and focus on the first one that needs fixing. */
  const showFieldErrors = (next: Record<string, string>, toast = true) => {
    setErrors(next);
    const fields = Array.from(formRef.current?.querySelectorAll<HTMLElement>("[data-field]") ?? []);
    const invalid = fields.map((field) => ({ element: field.querySelector<HTMLElement>("input, textarea, select, button"), invalid: Boolean(next[field.dataset.field ?? ""]) }));
    if (!invalid.some((field) => field.invalid)) invalid.push({ element: null, invalid: true });
    if (toast) reportFormErrors(invalid);
    else invalid.find((field) => field.invalid)?.element?.focus();
  };
  const [notice, setNotice] = useState<string>();
  const [saving, setSaving] = useState(false);
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [templateId, setTemplateId] = useState<CafeTemplateDesignId>("modern-editorial");
  const [catalogTemplateId, setCatalogTemplateId] = useState<string>();
  const [generatedTemplateId, setGeneratedTemplateId] = useState<string>();
  const [generatedTemplates, setGeneratedTemplates] = useState<GeneratedTemplate[]>([]);
  const [generatedLoading, setGeneratedLoading] = useState(true);
  const [generatedError, setGeneratedError] = useState<string>();
  const [generatedRetry, setGeneratedRetry] = useState(0);
  const checkedSlug = slug ? WebsiteSlugSchema.safeParse(slug) : undefined;
  const previewUrl = slug ? getPublicWebsiteUrl(slug) : undefined;
  const templateSelection = () => generatedTemplateId ? { generatedTemplateId } : catalogTemplateId ? { catalogTemplateId } : { templateId };

  useEffect(() => {
    let current = true;
    setGeneratedLoading(true);
    void fetchAdminCafeTemplates({ limit: 100, offset: 0 }).then((result) => {
      if (current) { setGeneratedTemplates(result.templates.filter((item) => item.isVisible && item.status !== "archived")); setGeneratedError(undefined); }
    }).catch((cause: unknown) => { if (current) setGeneratedError(cause instanceof Error ? cause.message : "Generated designs could not be loaded."); })
      .finally(() => { if (current) setGeneratedLoading(false); });
    return () => { current = false; };
  }, [generatedRetry]);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) return;
    setErrors({});
    setNotice(undefined);
    const expiresAt = localDateTimeToIso(expiresOn, expiresAtTime);
    if (expiresOn && (!expiresAt || Date.parse(expiresAt) <= Date.now())) { showFieldErrors({ expiresAt: "Choose a valid expiration time in the future." }); return; }
    const parsed = CreateWebsiteInputSchema.safeParse({ slug: slug.trim().toLowerCase(), businessName, description, expiresAt, ...templateSelection() });
    if (!parsed.success) {
      showFieldErrors(Object.fromEntries(parsed.error.issues.map((issue) => [String(issue.path[0]), issue.message])));
      return;
    }
    setSaving(true);
    try {
      const website = await createWebsite(parsed.data);
      navigate(`/admin/websites/${website.id}/settings`, { replace: true, state: { created: true } });
    } catch (cause) {
      if (cause instanceof WebsiteCreationResponseError) setNotice(cause.message);
      else if (cause instanceof ApiError && cause.code === "WEBSITE_SLUG_TAKEN") notify.error("That address is already in use. Choose another.");
      else if (cause instanceof ApiError && cause.details?.length) {
        notify.failure(cause, "The website could not be created. Try again.");
        showFieldErrors(Object.fromEntries(cause.details.map((detail) => [detail.path[0] ?? "form", detail.message])), false);
      } else notify.failure(cause, "The website could not be created. Try again.", { retry: () => formRef.current?.requestSubmit() });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div><Link className="inline-flex items-center gap-1.5 text-sm font-semibold text-muted-foreground hover:text-foreground" to="/admin/websites"><ArrowLeft aria-hidden="true" size={15}/>Back to websites</Link><PageHeader className="mt-4" title="Create a website" description="Set up a structured profile. You can refine its information and SEO settings later."/></div>
      <div className="grid min-w-0 items-start gap-5 xl:grid-cols-[minmax(0,1fr)_20rem]">
      <form className="min-w-0 space-y-6 rounded-card border border-border bg-card p-5 shadow-raised sm:p-7" noValidate ref={formRef} onSubmit={(event) => { event.preventDefault(); if (step === 3) void submit(event); else { const expiry = localDateTimeToIso(expiresOn, expiresAtTime); if (expiresOn && (!expiry || Date.parse(expiry) <= Date.now())) { showFieldErrors({ expiresAt: "Choose a valid expiration time in the future." }); return; } const parsed = CreateWebsiteInputSchema.safeParse({ slug: slug.trim().toLowerCase(), businessName, description, expiresAt: expiry, ...templateSelection() }); if (!parsed.success) showFieldErrors(Object.fromEntries(parsed.error.issues.map((issue) => [String(issue.path[0]), issue.message]))); else { setErrors({}); setStep((current) => current === 1 ? 2 : 3); } } }}>
        <ol aria-label="Website setup progress" className="flex items-center gap-2 border-b border-border pb-5">{["Details", "Choose a design", "Review"].map((label, index) => <li aria-current={index + 1 === step ? "step" : undefined} className="flex min-w-0 flex-1 items-center gap-2 last:flex-none" key={label}><span className={`grid size-7 shrink-0 place-items-center rounded-full border text-xs font-bold ${index + 1 < step ? "border-brass-strong bg-brass-strong text-primary-foreground" : index + 1 === step ? "border-foreground bg-foreground text-background" : "border-border-strong bg-card text-muted-foreground"}`}>{index + 1 < step ? <Check aria-hidden="true" size={14}/> : index + 1}</span><span className={`truncate text-[13px] font-semibold max-sm:hidden ${index + 1 === step ? "text-foreground" : "text-muted-foreground"}`}>{label}</span>{index < 2 && <span aria-hidden="true" className={`h-px min-w-4 flex-1 ${index + 1 < step ? "bg-brass-strong" : "bg-border"}`}/>}</li>)}</ol>
        {step === 1 && <div><p className="text-xs font-semibold uppercase tracking-[0.06em] text-brass">Step 1 of 3 · Details</p><h2 className="mt-1 text-lg font-semibold tracking-[-0.01em]">Website details</h2></div>}
        {step === 1 ? <>
        <Field label="Business name" name="businessName" error={errors.businessName}><input autoComplete="organization" className={cx(controlClassName, "min-h-10 font-normal pointer-coarse:min-h-11")} maxLength={200} onChange={(event) => setBusinessName(event.target.value)} required value={businessName} /></Field>
        <Field label="Website address" hint="Typing converts letters to lowercase and replaces characters other than a–z, 0–9, or hyphen with a hyphen. The final address must be 1–63 characters, start and end with a letter or number, and use single hyphens between parts." name="slug" error={errors.slug}><div className="flex min-h-10 items-center rounded-control border border-input bg-card transition-colors hover:border-secondary-foreground focus-within:border-ring focus-within:outline-3 focus-within:outline-ring/25 pointer-coarse:min-h-11"><span className="whitespace-nowrap pl-3 text-sm text-muted-foreground">/site/</span><input aria-describedby="slug-guidance" autoCapitalize="none" autoComplete="off" className="min-w-0 flex-1 rounded-r-control bg-transparent px-2 py-2 text-sm font-normal outline-none" maxLength={63} onChange={(event) => setSlug(event.target.value.toLowerCase().replace(/[^a-z0-9-]/gu, "-"))} required value={slug} /></div><span className="sr-only" id="slug-guidance">Lowercase letters, numbers, and single hyphens only. The address is normalized as you type.</span></Field>
        {previewUrl && <section aria-label="Public URL preview" className="rounded-control border border-border bg-surface-secondary p-4"><p className="text-xs font-semibold text-muted-foreground">Public URL preview</p><p className="mt-2 break-all font-mono text-sm">{previewUrl}</p><p className={`mt-2 text-xs ${checkedSlug?.success ? "text-success" : "text-danger"}`}>{checkedSlug?.success ? "Address format is valid. The server will check whether it is already in use when you create the website." : "This address is not valid yet. Check its format before creating the website."}</p></section>}
        <Field label="Description" name="description" error={errors.description}><textarea className={cx(controlClassName, "min-h-32 resize-y py-2.5 font-normal leading-6")} maxLength={5000} onChange={(event) => setDescription(event.target.value)} required value={description} /></Field>
        <Field label="Expiration date" hint="Optional. The website becomes unavailable after the selected date and time. Leaving this blank means it has no scheduled expiry." name="expiresAt" error={errors.expiresAt}><WebsiteExpirationPicker date={expiresOn} time={expiresAtTime} onDateChange={setExpiresOn} onTimeChange={setExpiresAtTime}/></Field>
        </> : step === 2 ? <>
        <div><p className="text-xs font-semibold uppercase tracking-[0.06em] text-brass">Step 2 of 3 · Choose a design</p><h2 className="mt-1 text-lg font-semibold tracking-[-0.01em]">Choose a starting template</h2><p className="mt-1 text-sm text-muted-foreground">Your selected design defaults will be copied into the new website.</p></div>
        <TemplatePicker value={templateId} catalogValue={catalogTemplateId} onSelectCatalog={(id) => { setCatalogTemplateId(id); setGeneratedTemplateId(undefined); }} onChange={(id) => { setTemplateId(id); setCatalogTemplateId(undefined); setGeneratedTemplateId(undefined); }} selectedGeneratedTemplateId={generatedTemplateId} onSelectGenerated={(id) => { setGeneratedTemplateId(id); setCatalogTemplateId(undefined); }} generatedTemplates={generatedTemplates} generatedLoading={generatedLoading} generatedError={generatedError} onRetryGenerated={() => { setGeneratedError(undefined); setGeneratedRetry((value) => value + 1); }}/>
        </> : <section aria-label="Review website details" className="space-y-4 rounded-control border border-border bg-surface-secondary p-5"><p className="text-xs font-semibold uppercase tracking-[0.06em] text-brass">Step 3 of 3 · Review</p><h2 className="text-base font-semibold">Review website details</h2><dl className="grid gap-4 sm:grid-cols-2"><ReviewValue label="Business / website name" value={businessName}/><ReviewValue label="Website slug" value={`/site/${slug}`}/><ReviewValue label="Description" value={description}/><ReviewValue label="Expires on" value={expiresOn ? `${new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(new Date(`${expiresOn}T00:00:00`))} at ${expiresAtTime}` : "No scheduled expiry"}/><ReviewValue label="Selected design" value={generatedTemplateId ? generatedTemplates.find((item) => item.templateId === generatedTemplateId)?.displayName ?? generatedTemplateId : catalogTemplateId ? builtInTemplateCatalog.find((item) => item.id === catalogTemplateId)?.displayName ?? catalogTemplateId : builtInTemplateCatalog.find((item) => item.id === templateId)?.displayName ?? templateId}/></dl><p className="text-sm text-muted-foreground">This website will be created as an unpublished draft with no customer account or Owner assigned.</p></section>}
        {errors.form && <p className="text-sm text-danger" role="alert">{errors.form}</p>}
        {notice && <p className="rounded-control border border-warning/25 bg-warning-soft p-3 text-sm text-warning" role="alert">{notice} {notice.includes("Check your website list") && <Link className="font-semibold underline" to="/admin/websites">Open websites</Link>}</p>}
        <div className="flex flex-col-reverse justify-between gap-3 border-t border-border pt-5 sm:flex-row">{step > 1 ? <button className={buttonClassName({ variant: "secondary" })} disabled={saving} onClick={() => setStep((current) => current === 3 ? 2 : 1)} type="button">Back</button> : <span/>}<div className="flex flex-col-reverse gap-3 sm:flex-row"><Link className={buttonClassName({ variant: "secondary" })} to="/admin/websites">Cancel</Link><button className={buttonClassName({})} disabled={saving} type="submit">{saving ? "Creating…" : step === 3 ? "Create website" : "Continue"}</button></div></div>
      </form>
      <aside aria-label="What happens next" className="rounded-card border border-border bg-card p-5 shadow-raised xl:sticky xl:top-20"><h2 className="text-[15px] font-semibold">What happens next</h2><ol className="mt-4 space-y-4">{[["Draft created", "The website starts as an unpublished draft with no customer account or Owner assigned."], ["Design copied", "The selected design defaults are copied into the new website."], ["Refine in settings", "You go straight to the website settings to refine its information and SEO."], ["Publish when ready", "Publication follows the current publishing approval policy."]].map(([title, text], index) => <li className="flex gap-3" key={title}><span aria-hidden="true" className="grid size-6 shrink-0 place-items-center rounded-full border border-brass/25 bg-brass-soft text-xs font-bold text-brass">{index + 1}</span><div className="min-w-0"><p className="text-sm font-semibold">{title}</p><p className="mt-0.5 text-[13px] leading-5 text-muted-foreground">{text}</p></div></li>)}</ol></aside>
      </div>
    </div>
  );
}

function ReviewValue({ label, value }: { label: string; value: string }) { return <div><dt className="text-xs font-medium text-muted-foreground">{label}</dt><dd className="mt-1 whitespace-pre-wrap break-words text-sm">{value || "—"}</dd></div>; }

function Field({ label, name, hint, error, children }: { label: string; name: string; hint?: string; error?: string; children: React.ReactNode }) {
  return <label className="block space-y-2 text-sm font-medium" data-field={name}>{label}{children}{hint && <span className="block text-xs font-normal text-muted-foreground">{hint}</span>}{error && <span className="block text-xs font-medium text-danger" role="alert">{error}</span>}</label>;
}
