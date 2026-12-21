import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useLocation, useParams } from "react-router";
import { Pencil, Settings2 } from "lucide-react";
import { guidance } from "@/content/guidance";
import { UpdateWebsiteSettingsInputSchema, type WebsiteDetail, type WebsitePublication } from "@habesha/contracts";
import { ApiError } from "@/lib/apiClient";
import { notify, reportFormErrors } from "@/lib/notify";
import { fetchWebsite, fetchWebsiteEditorAccess, fetchWebsiteEditorData, fetchWebsitePublication, updateWebsiteSettings, updateWebsiteStatus } from "@/features/websites/websiteApi";
import { getPublicWebsiteUrl } from "@/features/websites/publicWebsiteUrl";
import { AdminWebsiteOwnerInvitationPanel } from "@/routes/AdminWebsiteOwnerInvitationPanel";
import { localDateTimeToIso, splitLocalDateTime, WebsiteExpirationPicker } from "@/components/WebsiteExpirationPicker";
import { CustomerPortalStatusBadge } from "@/components/CustomerPortalUI";
import { buttonClassName } from "@/components/ui/button";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";

const lifecycleLabels = { active: "Active", suspended: "Admin suspended", expired: "Expired" } as const;
const lifecycleClasses = { active: "bg-success-soft text-success", suspended: "bg-warning-soft text-warning", expired: "bg-danger-soft text-danger" } as const;
const publicationLabels = { published: "Published", changed: "Unpublished changes", unpublished: "Not yet published" } as const;
const lifecycleTones = { active: "success", suspended: "warning", expired: "error" } as const;
const publicationTones = { published: "success", changed: "warning", unpublished: "neutral" } as const;
const roleLabels = { owner: "Owner", editor: "Editor", viewer: "Viewer" } as const;

export function WebsiteSettingsPage() {
  const { websiteId } = useParams();
  const location = useLocation();
  const customerRoute = location.pathname.startsWith("/customer/");
  const [website, setWebsite] = useState<WebsiteDetail>();
  const [publication, setPublication] = useState<WebsitePublication | null>(null);
  const [editorAvailable, setEditorAvailable] = useState(false);
  const [membershipRole, setMembershipRole] = useState<"owner" | "editor" | "viewer">();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [statusSaving, setStatusSaving] = useState(false);
  const [suspendConfirmationOpen, setSuspendConfirmationOpen] = useState(false);
  const [error, setError] = useState<string>();
  const [publicationError, setPublicationError] = useState<string>();
  const [notice, setNotice] = useState<string | undefined>(() => (location.state as { created?: boolean } | null)?.created ? "Website created with complete sample café content. Review and personalize it, then publish when it is ready for visitors." : undefined);
  const [copyFeedback, setCopyFeedback] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const formRef = useRef<HTMLFormElement>(null);
  /** Marks each field's own message, then a red toast and focus on the first one that needs fixing. */
  const showFieldErrors = (errors: Record<string, string>, toast = true) => {
    setFieldErrors(errors);
    const fields = Array.from(formRef.current?.querySelectorAll<HTMLElement>("[data-field]") ?? []);
    const invalid = fields.map((field) => ({ element: field.querySelector<HTMLElement>("input, textarea, select, button"), invalid: Boolean(errors[field.dataset.field ?? ""]) }));
    if (!invalid.some((field) => field.invalid)) invalid.push({ element: null, invalid: true });
    if (toast) reportFormErrors(invalid);
    else invalid.find((field) => field.invalid)?.element?.focus();
  };
  const [businessName, setBusinessName] = useState("");
  const [description, setDescription] = useState("");
  const [seoTitle, setSeoTitle] = useState("");
  const [seoDescription, setSeoDescription] = useState("");
  const [canonicalUrl, setCanonicalUrl] = useState("");
  const [openGraphImageUrl, setOpenGraphImageUrl] = useState("");
  const [expiresOn, setExpiresOn] = useState("");
  const [expiresAtTime, setExpiresAtTime] = useState("23:59");

  const applyWebsite = useCallback((value: WebsiteDetail) => {
    setWebsite(value);
    setBusinessName(value.businessName);
    setDescription(value.description);
    setSeoTitle(value.seoTitle);
    setSeoDescription(value.seoDescription);
    setCanonicalUrl(value.canonicalUrl ?? "");
    setOpenGraphImageUrl(value.openGraphImageUrl ?? "");
    const expiration = splitLocalDateTime(value.expiresAt);
    setExpiresOn(expiration.date);
    setExpiresAtTime(expiration.time);
  }, []);

  const load = useCallback(async () => {
    if (!websiteId) return;
    setLoading(true); setError(undefined); setPublicationError(undefined);
    try {
      const value = await fetchWebsite(websiteId);
      applyWebsite(value);
      if (customerRoute) {
        const access = await fetchWebsiteEditorAccess(websiteId);
        if (access.role !== "admin") setMembershipRole(access.role);
      }
      let supportsEditor = false;
      try { await fetchWebsiteEditorData(websiteId); supportsEditor = true; }
      catch (cause) {
        if (!(cause instanceof ApiError) || !["WEBSITE_TEMPLATE_UNSUPPORTED", "WEBSITE_DRAFT_MISSING"].includes(cause.code ?? "")) throw cause;
      }
      setEditorAvailable(supportsEditor);
      setPublication(null);
      if (supportsEditor) {
        try { setPublication(await fetchWebsitePublication(websiteId)); }
        catch (cause) { setPublicationError(cause instanceof Error ? cause.message : "Publication information is unavailable."); }
      }
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Website settings could not be loaded."); }
    finally { setLoading(false); }
  }, [applyWebsite, customerRoute, websiteId]);

  useEffect(() => { void load(); }, [load]);

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!websiteId || !website || saving) return;
    setNotice(undefined); setFieldErrors({});
    const originalExpiration = splitLocalDateTime(website.expiresAt);
    const expirationChanged = expiresOn !== originalExpiration.date || expiresAtTime !== originalExpiration.time;
    const expiration = customerRoute || !expirationChanged ? website.expiresAt : localDateTimeToIso(expiresOn, expiresAtTime);
    if (expirationChanged && expiresOn && (!expiration || Date.parse(expiration) <= Date.now())) {
      showFieldErrors({ expiresAt: "Choose a valid expiration time in the future." });
      return;
    }
    const parsed = UpdateWebsiteSettingsInputSchema.safeParse({
      expectedRevision: website.revision, businessName, description, seoTitle, seoDescription,
      canonicalUrl, openGraphImageUrl, expiresAt: expiration,
    });
    if (!parsed.success) {
      showFieldErrors(Object.fromEntries(parsed.error.issues.map((issue) => [String(issue.path[0]), issue.message])));
      return;
    }
    setSaving(true);
    try {
      applyWebsite(await updateWebsiteSettings(websiteId, parsed.data));
      setNotice("Settings saved.");
    } catch (cause) {
      if (cause instanceof ApiError && cause.code === "WEBSITE_REVISION_CONFLICT") notify.error("These settings changed elsewhere. Reload the latest version before saving again.");
      else if (cause instanceof ApiError && cause.details?.length) { notify.failure(cause, "Settings could not be saved."); showFieldErrors(Object.fromEntries(cause.details.map((detail) => [detail.path[0] ?? "form", detail.message])), false); }
      else notify.failure(cause, "Settings could not be saved.", { retry: () => formRef.current?.requestSubmit() });
    } finally { setSaving(false); }
  };

  const applyWebsiteStatus = async (suspend: boolean, reason: string) => {
    if (!websiteId || !website || statusSaving) return false;
    setStatusSaving(true); setNotice(undefined);
    try {
      const updatedStatus = await updateWebsiteStatus(websiteId, suspend ? "suspended" : "active", reason);
      applyWebsite({ ...website, status: updatedStatus.status, lifecycleState: updatedStatus.lifecycleState, expiresAt: updatedStatus.expiresAt, updatedAt: updatedStatus.updatedAt });
      setNotice(suspend ? "Website suspended. Its data and settings were preserved." : "Website reactivated.");
      return true;
    } catch (cause) { notify.failure(cause, "Website status could not be changed."); return false; }
    finally { setStatusSaving(false); }
  };

  const changeStatus = async () => {
    if (!websiteId || !website || statusSaving) return;
    const suspend = website.status !== "suspended";
    if (suspend) { setSuspendConfirmationOpen(true); return; }
    const confirmation = `Reactivate ${website.businessName}? Its current published version will be available again if it has not expired.`;
    if (!window.confirm(confirmation)) return;
    const reason = window.prompt("Reason for reactivating this website:")?.trim();
    if (!reason) return;
    await applyWebsiteStatus(false, reason);
  };

  const confirmWebsiteSuspension = async () => {
    if (!website || statusSaving) return;
    const reason = window.prompt("Reason for suspending this website:")?.trim();
    if (!reason) { setSuspendConfirmationOpen(false); return; }
    if (await applyWebsiteStatus(true, reason)) setSuspendConfirmationOpen(false);
  };

  if (loading) return <p className="rounded-card border border-border bg-card p-6 text-sm text-muted-foreground shadow-raised" role="status">Loading website settings…</p>;
  if (error && !website) return <section className="rounded-card border border-danger/30 bg-danger-soft p-5 text-danger" role="alert"><h1 className="font-semibold">Could not load website</h1><p className="mt-2 text-sm">{error}</p><button className="mt-3 underline" onClick={() => void load()} type="button">Try again</button></section>;
  if (!website) return null;

  const publicUrl = getPublicWebsiteUrl(website.slug);
  const hasPublishedVersion = Boolean(publication?.publishedVersionId);
  const canOpenPublicSite = hasPublishedVersion && website.lifecycleState === "active";
  const publicationState = !publication ? undefined : !publication.publishedVersionId ? "unpublished" : publication.hasUnpublishedChanges ? "changed" : "published";
  const publicationDate = publication?.publishedAt ? new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(publication.publishedAt)) : undefined;
  const copyPublicUrl = async () => {
    try { await navigator.clipboard.writeText(publicUrl); setCopyFeedback("Public link copied."); }
    catch {
      const input = document.querySelector<HTMLInputElement>("input[aria-label='Public website URL']");
      input?.select();
      setCopyFeedback(input && document.execCommand("copy") ? "Public link copied." : "Copy was unavailable. Select the URL and copy it manually.");
    }
  };

  return <div className="mx-auto max-w-5xl space-y-6">
    {customerRoute ? <header className="space-y-4">
      <Link className="inline-flex text-[13px] font-medium text-muted-foreground hover:text-foreground" to="/customer/dashboard">← Back to dashboard</Link>
      <section aria-label="Website summary" className="rounded-card border border-border bg-card p-4 shadow-raised sm:p-5"><div className="flex flex-wrap items-start justify-between gap-4"><div className="flex min-w-0 items-start gap-3.5"><span aria-hidden="true" className="grid size-12 shrink-0 place-items-center rounded-card bg-brass-soft text-brass-strong"><Settings2 size={22}/></span><div className="min-w-0"><p className="text-[13px] font-medium text-muted-foreground">Website settings</p><div className="mt-0.5 flex flex-wrap items-center gap-2"><h1 className="break-words text-[22px] font-semibold tracking-[-0.02em] text-foreground">{website.businessName}</h1><CustomerPortalStatusBadge dot tone={lifecycleTones[website.lifecycleState]}>{lifecycleLabels[website.lifecycleState]}</CustomerPortalStatusBadge>{publicationState && <CustomerPortalStatusBadge tone={publicationTones[publicationState]}>{publicationLabels[publicationState]}</CustomerPortalStatusBadge>}{membershipRole && <CustomerPortalStatusBadge tone="accent">{roleLabels[membershipRole]}</CustomerPortalStatusBadge>}</div><p className="mt-1 break-all font-mono text-xs text-muted-foreground">/site/{website.slug}</p><p className="mt-1.5 text-sm text-muted-foreground">Manage this website's public access and lifecycle.</p></div></div><div className="flex flex-wrap gap-2">{editorAvailable && membershipRole !== "viewer" && <Link className={buttonClassName()} to={`/customer/websites/${website.id}/editor`}><Pencil aria-hidden="true" size={16}/>{guidance.actions.editWebsite}</Link>}{canOpenPublicSite && <a className={buttonClassName({ variant: "secondary" })} href={publicUrl} rel="noreferrer" target="_blank">View website</a>}</div></div></section>
      <nav aria-label="Website sections" className="-mb-px flex gap-1 overflow-x-auto border-b border-border">{([["Settings", "settings"], ["Analytics", "analytics"], ["Team", "team"], ["Reviews", "reviews"]] as const).map(([label, segment]) => <Link aria-current={segment === "settings" ? "page" : undefined} className={`inline-flex min-h-10 shrink-0 items-center px-3 text-sm font-medium transition-colors ${segment === "settings" ? "text-foreground shadow-[inset_0_-2px_0_var(--foreground)]" : "text-muted-foreground hover:text-foreground"}`} key={segment} to={`/customer/websites/${website.id}/${segment}`}>{label}</Link>)}</nav>
    </header> : <header><Link className="text-sm text-muted-foreground hover:text-primary" to={customerRoute ? "/customer/dashboard" : "/admin/websites"}>{customerRoute ? "← Back to dashboard" : "← Back to websites"}</Link><div className="mt-5 flex flex-col justify-between gap-4 sm:flex-row sm:items-end"><div><p className="text-sm font-medium text-primary">Website settings</p><h1 className="mt-1 inline-flex items-center gap-3 text-3xl font-semibold tracking-tight"><Settings2 aria-hidden="true" className="text-primary" size={25}/>{website.businessName}</h1><p className="mt-2 text-sm text-muted-foreground">Manage this website's public access and lifecycle.</p></div><span className={`w-fit rounded-full px-3 py-1.5 text-sm font-medium ${lifecycleClasses[website.lifecycleState]}`}>{lifecycleLabels[website.lifecycleState]}</span></div></header>}
    {error && <p className="rounded-control border border-danger/30 bg-danger-soft p-3 text-sm text-danger" role="alert">{error}</p>}
    {notice && <p className="rounded-control border border-success/30 bg-success-soft p-3 text-sm text-success" role="status">{notice}</p>}

    {(location.state as { created?: boolean } | null)?.created && <section className="rounded-card border border-success/30 bg-success-soft p-4 text-success sm:p-5"><h2 className="font-semibold">Website created</h2><p className="mt-1 text-sm leading-6 text-success">Your new website is an unpublished draft with complete sample café content. Review and personalize it in the editor, then publish when it is ready for visitors.</p>{editorAvailable && <Link className={buttonClassName({ className: "mt-3" })} to={`/admin/websites/${website.id}/editor`}>Continue to content editor</Link>}</section>}

    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
    <div className="min-w-0 space-y-4">
    <section aria-labelledby="website-overview-heading" className="rounded-card border border-border bg-card p-5 shadow-raised">
      <h2 id="website-overview-heading" className="text-[15px] font-semibold text-foreground">Website overview</h2>
      <dl className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <OverviewValue label="Business name" value={website.businessName} />
        <OverviewValue label="Website slug" value={website.slug} />
        <OverviewValue label="Draft revision" value={website.revision ? `Revision ${website.revision}` : "No editable draft"} />
        <OverviewValue label="Lifecycle status" value={lifecycleLabels[website.lifecycleState]} />
        <OverviewValue label="Expiration" value={website.expiresAt ? new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(new Date(website.expiresAt)) : "No scheduled expiry"} />
        <OverviewValue label="Last updated" value={new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(website.updatedAt))} />
      </dl>
    </section>

    {!customerRoute && websiteId && <AdminWebsiteOwnerInvitationPanel websiteId={websiteId} websiteName={website.businessName} websiteSlug={website.slug}/>}

    <section aria-label="Website actions" className="flex flex-col justify-between gap-4 rounded-card border border-border bg-card p-5 shadow-raised sm:flex-row sm:items-center">
      <div><h2 className="text-[15px] font-semibold text-foreground">Content and lifecycle</h2><p className="mt-1 max-w-2xl text-sm text-muted-foreground">Edit and preview the draft separately from publishing. Suspending hides the public website but preserves its data.</p></div>
      <div className="flex flex-wrap gap-2">{editorAvailable ? (!customerRoute || membershipRole !== "viewer" ? <Link className={buttonClassName()} to={customerRoute ? `/customer/websites/${website.id}/editor` : `/admin/websites/${website.id}/editor`}>{guidance.actions.editWebsite}</Link> : <span className="inline-flex min-h-9 items-center text-sm text-muted-foreground">Viewer access is read-only.</span>) : <span className="inline-flex min-h-9 items-center text-sm text-muted-foreground">The editor is unavailable for this website content.</span>}{!customerRoute && <button className={buttonClassName({ variant: "secondary" })} disabled={statusSaving} onClick={() => void changeStatus()} type="button">{statusSaving ? "Updating…" : website.status === "suspended" ? "Reactivate website" : "Suspend website"}</button>}</div>
    </section>

    {!editorAvailable && <section className="rounded-card border border-border bg-card p-5 shadow-raised sm:p-6"><div className="mb-5"><h2 className="text-[15px] font-semibold text-foreground">Business profile</h2><p className="mt-1 text-sm text-muted-foreground">These fields are stored in the editable website draft. The public address is fixed after creation so existing links are not changed silently.</p></div><form className="space-y-5" noValidate onSubmit={(event) => void save(event)} ref={formRef}>
      <Field label="Business name" name="businessName" error={fieldErrors.businessName}><input className="min-h-10 w-full rounded-control border border-border-strong bg-card px-3 py-2 text-sm font-normal shadow-raised" maxLength={200} onChange={(event) => setBusinessName(event.target.value)} value={businessName} /></Field>
      <Field label="Description" name="description" error={fieldErrors.description}><textarea className="min-h-32 w-full rounded-control border border-border-strong bg-card px-3 py-2 text-sm font-normal shadow-raised" maxLength={5000} onChange={(event) => setDescription(event.target.value)} value={description} /></Field>
      <div className="border-t border-border pt-5"><h3 className="font-medium">Search and sharing</h3><p className="mt-1 text-sm text-muted-foreground">Optional URLs must use HTTP or HTTPS.</p></div>
      <Field label="SEO title" name="seoTitle" error={fieldErrors.seoTitle}><input className="min-h-10 w-full rounded-control border border-border-strong bg-card px-3 py-2 text-sm font-normal shadow-raised" maxLength={300} onChange={(event) => setSeoTitle(event.target.value)} value={seoTitle} /></Field>
      <Field label="SEO description" name="seoDescription" error={fieldErrors.seoDescription}><textarea className="min-h-24 w-full rounded-control border border-border-strong bg-card px-3 py-2 text-sm font-normal shadow-raised" maxLength={1000} onChange={(event) => setSeoDescription(event.target.value)} value={seoDescription} /></Field>
      <Field label="Canonical URL" name="canonicalUrl" error={fieldErrors.canonicalUrl}><input className="min-h-10 w-full rounded-control border border-border-strong bg-card px-3 py-2 text-sm font-normal shadow-raised" onChange={(event) => setCanonicalUrl(event.target.value)} placeholder="https://example.com/site/luna-cafe" type="url" value={canonicalUrl} /></Field>
      <Field label="Social sharing image URL" name="openGraphImageUrl" error={fieldErrors.openGraphImageUrl}><input className="min-h-10 w-full rounded-control border border-border-strong bg-card px-3 py-2 text-sm font-normal shadow-raised" onChange={(event) => setOpenGraphImageUrl(event.target.value)} placeholder="https://example.com/image.jpg" type="url" value={openGraphImageUrl} /></Field>
      {!customerRoute && <><div className="border-t border-border pt-5"><h3 className="font-medium">Expiration</h3><p className="mt-1 text-sm text-muted-foreground">When this date and time are reached, the public website becomes unavailable. Expiration is separate from suspension; clearing the date removes scheduled expiry without deleting content.</p></div><Field label="Expires on" name="expiresAt" error={fieldErrors.expiresAt}><WebsiteExpirationPicker date={expiresOn} time={expiresAtTime} onDateChange={setExpiresOn} onTimeChange={setExpiresAtTime}/></Field></>}
      {fieldErrors.form && <p className="text-sm text-destructive" role="alert">{fieldErrors.form}</p>}
      <div className="flex justify-end border-t border-border pt-5"><button className={buttonClassName()} disabled={saving} type="submit">{saving ? "Saving…" : "Save settings"}</button></div>
    </form></section>}
    </div>
    <div className="min-w-0 space-y-4">
    <section aria-labelledby="public-url-heading" className="rounded-card border border-border bg-card p-5 shadow-raised">
      <h2 id="public-url-heading" className="text-[15px] font-semibold text-foreground">Public URL</h2><p className="mt-1 text-sm text-muted-foreground">This is the address visitors will use after the website is published.</p>
      <div className="mt-4 grid gap-2"><input aria-label="Public website URL" className="min-h-10 min-w-0 rounded-control border border-border bg-surface-secondary px-3 font-mono text-[13px] text-foreground" onFocus={(event) => event.currentTarget.select()} readOnly value={publicUrl} /><div className="flex flex-wrap gap-2"><button className={buttonClassName({ variant: "secondary" })} onClick={() => void copyPublicUrl()} type="button">Copy link</button>{canOpenPublicSite && !customerRoute && <a className={buttonClassName()} href={publicUrl} rel="noreferrer" target="_blank">View website</a>}</div></div>
      {copyFeedback && <p className="mt-2 text-sm text-muted-foreground" role="status">{copyFeedback}</p>}
      {publicationError && <p className="mt-3 text-sm text-warning" role="status">Publication details are unavailable: {publicationError}</p>}
      {!canOpenPublicSite && <p className="mt-3 text-sm text-muted-foreground">{website.lifecycleState === "suspended" ? "The website is suspended, so visitors currently see an unavailable page." : website.lifecycleState === "expired" ? "The website has expired, so visitors currently see an unavailable page." : hasPublishedVersion ? "This published website is not currently available to visitors." : publication ? "This website has not been published. Visitors cannot open it yet." : "Publication information is not available for this website."}</p>}
    </section>

    <section aria-labelledby="publication-heading" className="rounded-card border border-border bg-card p-5 shadow-raised">
      <div className="flex flex-wrap items-start justify-between gap-3"><div><h2 id="publication-heading" className="text-[15px] font-semibold text-foreground">Publication</h2><p className="mt-1 text-sm text-muted-foreground">Publication and lifecycle are separate: a published website can still be suspended or expired.</p></div>{publicationState && <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${publicationState === "published" ? "bg-success-soft text-success" : publicationState === "changed" ? "bg-warning-soft text-warning" : "bg-muted text-muted-foreground"}`}>{publicationLabels[publicationState]}</span>}</div>
      {publication ? publication.publishedVersionId ? <div className="mt-4 space-y-1 text-sm"><p>Published version <strong>{publication.versionNumber}</strong>{publicationDate && <> · Published {publicationDate}</>}</p>{publication.hasUnpublishedChanges && <p className="text-warning">The saved draft has changes that are not visible to visitors. Open the editor to review and publish them.</p>}</div> : <p className="mt-4 text-sm text-muted-foreground">No version has been published yet. Creating the website does not publish it.</p> : <p className="mt-4 text-sm text-muted-foreground">Publication details are unavailable for this website.</p>}
    </section>

    </div>
    </div>
    {!customerRoute && <AlertDialog open={suspendConfirmationOpen} onOpenChange={(open) => { if (!statusSaving) setSuspendConfirmationOpen(open); }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Suspend this website?</AlertDialogTitle>
          <AlertDialogDescription><strong className="font-semibold text-foreground">{website.businessName}</strong> will be suspended, so visitors will see an unavailable page. Its content and publication history will remain stored.</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={statusSaving} onClick={() => setSuspendConfirmationOpen(false)}>Cancel</AlertDialogCancel>
          <AlertDialogAction disabled={statusSaving} onClick={() => void confirmWebsiteSuspension()}>{statusSaving ? "Suspending…" : "Suspend website"}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>}
  </div>;
}

function OverviewValue({ label, value }: { label: string; value: string }) { return <div className="min-w-0"><dt className="text-xs font-medium text-muted-foreground">{label}</dt><dd className="mt-0.5 break-words text-sm font-medium text-foreground">{value}</dd></div>; }
function Field({ label, name, error, children }: { label: string; name: string; error?: string; children: React.ReactNode }) { return <label className="block space-y-1.5 text-[13px] font-medium text-foreground" data-field={name}>{label}{children}{error && <span className="block text-xs font-medium text-destructive" role="alert">{error}</span>}</label>; }
