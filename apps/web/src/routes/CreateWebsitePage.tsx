import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router";
import { CreateWebsiteInputSchema, WebsiteSlugSchema, type CafeTemplateDesignId } from "@habesha/contracts";
import { ApiError } from "@/lib/apiClient";
import { toast } from "sonner";
import { createWebsite, WebsiteCreationResponseError } from "@/features/websites/websiteApi";
import { getPublicWebsiteUrl } from "@/features/websites/publicWebsiteUrl";
import { TemplatePicker } from "@/features/websites/TemplatePicker";
import { fetchAdminCafeTemplates } from "@/features/admin/generatedTemplateApi";
import type { GeneratedTemplate } from "@habesha/contracts";
import { builtInTemplateCatalog } from "@/templates/catalog";
import { localDateTimeToIso, WebsiteExpirationPicker } from "@/components/WebsiteExpirationPicker";

export function CreateWebsitePage() {
  const navigate = useNavigate();
  const [slug, setSlug] = useState("");
  const [businessName, setBusinessName] = useState("");
  const [description, setDescription] = useState("");
  const [expiresOn, setExpiresOn] = useState("");
  const [expiresAtTime, setExpiresAtTime] = useState("23:59");
  const [errors, setErrors] = useState<Record<string, string>>({});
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
    if (expiresOn && (!expiresAt || Date.parse(expiresAt) <= Date.now())) { setErrors({ expiresAt: "Choose a valid expiration time in the future." }); return; }
    const parsed = CreateWebsiteInputSchema.safeParse({ slug: slug.trim().toLowerCase(), businessName, description, expiresAt, ...templateSelection() });
    if (!parsed.success) {
      setErrors(Object.fromEntries(parsed.error.issues.map((issue) => [String(issue.path[0]), issue.message])));
      return;
    }
    setSaving(true);
    try {
      const website = await createWebsite(parsed.data);
      navigate(`/admin/websites/${website.id}/settings`, { replace: true, state: { created: true } });
    } catch (cause) {
      if (cause instanceof WebsiteCreationResponseError) setNotice(cause.message);
      else if (cause instanceof ApiError && cause.code === "WEBSITE_SLUG_TAKEN") toast.error("That address is already in use. Choose another.");
      else if (cause instanceof ApiError && cause.details?.length) {
        setErrors(Object.fromEntries(cause.details.map((detail) => [detail.path[0] ?? "form", detail.message])));
      } else setNotice(cause instanceof Error ? cause.message : "The website could not be created. Try again.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div><Link className="text-sm text-muted-foreground hover:text-primary" to="/admin/websites">← Back to websites</Link><p className="mt-5 text-sm font-medium text-primary">New profile</p><h1 className="mt-1 text-3xl font-semibold tracking-tight">Create a website</h1><p className="mt-2 text-muted-foreground">Set up a structured profile. You can refine its information and SEO settings later.</p></div>
      <form className="space-y-6 rounded-2xl border border-border bg-card p-5 sm:p-8" noValidate onSubmit={(event) => { event.preventDefault(); if (step === 3) void submit(event); else { const expiry = localDateTimeToIso(expiresOn, expiresAtTime); if (expiresOn && (!expiry || Date.parse(expiry) <= Date.now())) { setErrors({ expiresAt: "Choose a valid expiration time in the future." }); return; } const parsed = CreateWebsiteInputSchema.safeParse({ slug: slug.trim().toLowerCase(), businessName, description, expiresAt: expiry, ...templateSelection() }); if (!parsed.success) setErrors(Object.fromEntries(parsed.error.issues.map((issue) => [String(issue.path[0]), issue.message]))); else { setErrors({}); setStep((current) => current === 1 ? 2 : 3); } } }}>
        <ol aria-label="Website setup progress" className="grid grid-cols-3 gap-2">{["Details", "Choose a design", "Review"].map((label, index) => <li key={label}><div className={`mb-2 h-1 rounded-full ${index + 1 <= step ? "bg-primary" : "bg-muted"}`} /><span className={`text-xs font-semibold ${index + 1 === step ? "text-primary" : "text-muted-foreground"}`}>{label}</span></li>)}</ol>
        {step === 1 ? <>
        <Field label="Business name" error={errors.businessName}><input autoComplete="organization" className="w-full rounded-lg border border-input bg-background px-3 py-2.5 text-sm" maxLength={200} onChange={(event) => setBusinessName(event.target.value)} required value={businessName} /></Field>
        <Field label="Website address" hint="Typing converts letters to lowercase and replaces characters other than a–z, 0–9, or hyphen with a hyphen. The final address must be 1–63 characters, start and end with a letter or number, and use single hyphens between parts." error={errors.slug}><div className="flex items-center rounded-lg border border-input bg-background"><span className="whitespace-nowrap pl-3 text-sm text-muted-foreground">/site/</span><input aria-describedby="slug-guidance" autoCapitalize="none" autoComplete="off" className="min-w-0 flex-1 rounded-r-lg bg-transparent px-2 py-2.5 text-sm outline-none" maxLength={63} onChange={(event) => setSlug(event.target.value.toLowerCase().replace(/[^a-z0-9-]/gu, "-"))} required value={slug} /></div><span className="sr-only" id="slug-guidance">Lowercase letters, numbers, and single hyphens only. The address is normalized as you type.</span></Field>
        {previewUrl && <section aria-label="Public URL preview" className="rounded-lg border border-border bg-muted/30 p-4"><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Public URL preview</p><p className="mt-2 break-all font-mono text-sm">{previewUrl}</p><p className={`mt-2 text-xs ${checkedSlug?.success ? "text-emerald-800" : "text-rose-800"}`}>{checkedSlug?.success ? "Address format is valid. The server will check whether it is already in use when you create the website." : "This address is not valid yet. Check its format before creating the website."}</p></section>}
        <Field label="Description" error={errors.description}><textarea className="min-h-32 w-full resize-y rounded-lg border border-input bg-background px-3 py-2.5 text-sm" maxLength={5000} onChange={(event) => setDescription(event.target.value)} required value={description} /></Field>
        <Field label="Expiration date" hint="Optional. The website becomes unavailable after the selected date and time. Leaving this blank means it has no scheduled expiry." error={errors.expiresAt}><WebsiteExpirationPicker date={expiresOn} time={expiresAtTime} onDateChange={setExpiresOn} onTimeChange={setExpiresAtTime}/></Field>
        </> : step === 2 ? <>
        <div><p className="text-sm font-medium text-primary">Step 2 of 3 · Choose a design</p><h2 className="mt-1 text-xl font-semibold">Choose a starting template</h2><p className="mt-1 text-sm text-muted-foreground">Your selected design defaults will be copied into the new website.</p></div>
        <TemplatePicker value={templateId} catalogValue={catalogTemplateId} onSelectCatalog={(id) => { setCatalogTemplateId(id); setGeneratedTemplateId(undefined); }} onChange={(id) => { setTemplateId(id); setCatalogTemplateId(undefined); setGeneratedTemplateId(undefined); }} selectedGeneratedTemplateId={generatedTemplateId} onSelectGenerated={(id) => { setGeneratedTemplateId(id); setCatalogTemplateId(undefined); }} generatedTemplates={generatedTemplates} generatedLoading={generatedLoading} generatedError={generatedError} onRetryGenerated={() => { setGeneratedError(undefined); setGeneratedRetry((value) => value + 1); }}/>
        </> : <section aria-label="Review website details" className="space-y-4 rounded-xl bg-muted/30 p-5"><p className="text-sm font-medium text-primary">Step 3 of 3 · Review</p><h2 className="text-lg font-semibold">Review website details</h2><dl className="grid gap-4 sm:grid-cols-2"><ReviewValue label="Business / website name" value={businessName}/><ReviewValue label="Website slug" value={`/site/${slug}`}/><ReviewValue label="Description" value={description}/><ReviewValue label="Expires on" value={expiresOn ? `${new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(new Date(`${expiresOn}T00:00:00`))} at ${expiresAtTime}` : "No scheduled expiry"}/><ReviewValue label="Selected design" value={generatedTemplateId ? generatedTemplates.find((item) => item.templateId === generatedTemplateId)?.displayName ?? generatedTemplateId : catalogTemplateId ? builtInTemplateCatalog.find((item) => item.id === catalogTemplateId)?.displayName ?? catalogTemplateId : builtInTemplateCatalog.find((item) => item.id === templateId)?.displayName ?? templateId}/></dl><p className="text-sm text-muted-foreground">This website will be created as an unpublished draft with no customer account or Owner assigned.</p></section>}
        {errors.form && <p className="text-sm text-destructive" role="alert">{errors.form}</p>}
        {notice && <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-950" role="alert">{notice} {notice.includes("Check your website list") && <Link className="font-semibold underline" to="/admin/websites">Open websites</Link>}</p>}
        <div className="flex flex-col-reverse justify-between gap-3 border-t border-border pt-5 sm:flex-row">{step > 1 ? <button className="rounded-lg border border-border px-4 py-2.5 text-sm font-medium" disabled={saving} onClick={() => setStep((current) => current === 3 ? 2 : 1)} type="button">Back</button> : <span/>}<div className="flex flex-col-reverse gap-3 sm:flex-row"><Link className="rounded-lg border border-border px-4 py-2.5 text-center text-sm font-medium" to="/admin/websites">Cancel</Link><button className="rounded-lg bg-primary px-5 py-2.5 text-sm font-medium text-primary-foreground disabled:opacity-60" disabled={saving} type="submit">{saving ? "Creating…" : step === 3 ? "Create website" : "Continue"}</button></div></div>
      </form>
    </div>
  );
}

function ReviewValue({ label, value }: { label: string; value: string }) { return <div><dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</dt><dd className="mt-1 whitespace-pre-wrap break-words text-sm">{value || "—"}</dd></div>; }

function Field({ label, hint, error, children }: { label: string; hint?: string; error?: string; children: React.ReactNode }) {
  return <label className="block space-y-2 text-sm font-medium">{label}{children}{hint && <span className="block text-xs font-normal text-muted-foreground">{hint}</span>}{error && <span className="block text-xs font-medium text-destructive" role="alert">{error}</span>}</label>;
}
