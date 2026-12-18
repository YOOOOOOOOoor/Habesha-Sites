import { useEffect, useState, type ReactNode } from "react";
import { ArrowDown, ArrowLeft, ArrowUp, ImagePlus, Plus, Save, Trash2 } from "lucide-react";
import { Link } from "react-router";
import { PersonalBuiltInTemplateIdSchema, PersonalWebsiteContentV1Schema, type PersonalBuiltInTemplateId, type PersonalWebsiteContentV1, type SharedMediaReference } from "@habesha/contracts";
import { fetchTemplateDefault, saveTemplateDefault, uploadTemplateDefaultImage } from "@/features/admin/templateDefaultsApi";
import { builtInTemplateCatalog } from "@/templates/catalog";
import { resolvePublicRenderer, type PublicRendererContext } from "@/templates/rendererRegistry";
import { RestaurantPreviewFrame } from "@/templates/restaurant/RestaurantPreviewFrame";
import { previewDevicePresets, type PreviewDevice } from "@/templates/cafe/previewScale";

const inputClass = "mt-1 w-full rounded-lg border border-border bg-background px-3 py-2.5 text-sm";
const personalId = (id: string): id is PersonalBuiltInTemplateId => PersonalBuiltInTemplateIdSchema.safeParse(id).success;
const newId = (prefix: string) => `${prefix}-${crypto.randomUUID()}`;
const move = <T,>(items: T[], index: number, offset: number) => {
  const next = [...items]; const target = index + offset;
  if (target >= 0 && target < next.length) [next[index], next[target]] = [next[target]!, next[index]!];
  return next;
};

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="block text-sm font-medium">{label}{children}</label>;
}

function TextControl({ label, value, onChange, multiline = false, type = "text" }: { label: string; value: string; onChange(value: string): void; multiline?: boolean; type?: string }) {
  return <Field label={label}>{multiline
    ? <textarea className={inputClass} rows={3} value={value} onChange={(event) => onChange(event.target.value)} />
    : <input className={inputClass} type={type} value={value} onChange={(event) => onChange(event.target.value)} />}</Field>;
}

function ItemActions({ index, count, onMove, onRemove }: { index: number; count: number; onMove(offset: number): void; onRemove(): void }) {
  return <div className="flex shrink-0 items-center gap-1">
    <button aria-label="Move item up" className="rounded-md border p-2 disabled:opacity-40" disabled={index === 0} onClick={() => onMove(-1)} type="button"><ArrowUp size={14} /></button>
    <button aria-label="Move item down" className="rounded-md border p-2 disabled:opacity-40" disabled={index === count - 1} onClick={() => onMove(1)} type="button"><ArrowDown size={14} /></button>
    <button aria-label="Remove item" className="rounded-md border border-danger/30 p-2 text-danger" onClick={onRemove} type="button"><Trash2 size={14} /></button>
  </div>;
}

function Section({ title, description, children, open = false }: { title: string; description?: string; children: ReactNode; open?: boolean }) {
  return <details className="rounded-xl border border-border bg-card" open={open}>
    <summary className="flex cursor-pointer list-none items-start justify-between gap-3 px-4 py-3 font-semibold marker:hidden focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring sm:px-5">
      <span>{title}{description && <span className="mt-1 block text-xs font-normal leading-5 text-muted-foreground">{description}</span>}</span><span aria-hidden="true" className="shrink-0 text-muted-foreground">⌄</span>
    </summary>
    <div className="space-y-4 border-t border-border p-4 sm:p-5">{children}</div>
  </details>;
}

export function PersonalTemplateDefaultsEditor({ templateId }: { templateId: PersonalBuiltInTemplateId }) {
  const template = builtInTemplateCatalog.find((item) => item.id === templateId)!;
  const Renderer = resolvePublicRenderer(template.rendererKey);
  const portfolio = templateId === "personal-portfolio";
  const [content, setContent] = useState<PersonalWebsiteContentV1>();
  const [saved, setSaved] = useState<PersonalWebsiteContentV1>();
  const [revision, setRevision] = useState(1);
  const [device, setDevice] = useState<PreviewDevice>("desktop");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const dirty = Boolean(content && saved && JSON.stringify(content) !== JSON.stringify(saved));

  useEffect(() => {
    let active = true;
    void fetchTemplateDefault(templateId).then((item) => {
      if (!active) return;
      const parsed = PersonalWebsiteContentV1Schema.parse(item.content);
      setContent(parsed); setSaved(parsed); setRevision(item.revision);
    }).catch((cause: unknown) => { if (active) setError(cause instanceof Error ? cause.message : "Personal template defaults could not be loaded."); });
    return () => { active = false; };
  }, [templateId]);

  const update = (change: (draft: PersonalWebsiteContentV1) => void) => {
    setContent((current) => { if (!current) return current; const draft = structuredClone(current); change(draft); return draft; });
    setNotice("");
  };
  const uploadImage = async (file: File | undefined, assign: (draft: PersonalWebsiteContentV1, image: SharedMediaReference) => void) => {
    if (!file) return;
    setUploading(true); setError("");
    try {
      const media = await uploadTemplateDefaultImage(templateId, file);
      update((draft) => assign(draft, { url: media.imageUrl, alt: file.name.replace(/\.[^.]+$/u, "") }));
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Image upload failed."); }
    finally { setUploading(false); }
  };
  const imageControl = (label: string, image: SharedMediaReference | undefined, assign: (draft: PersonalWebsiteContentV1, value: SharedMediaReference | undefined) => void) => <div className="space-y-3 rounded-lg border border-dashed border-border p-3">
    <div className="flex flex-wrap items-center justify-between gap-2"><span className="text-sm font-medium">{label}</span><label className="inline-flex min-h-9 cursor-pointer items-center gap-2 rounded-lg border px-3 text-xs font-semibold"><ImagePlus size={14} />{uploading ? "Uploading…" : image ? "Replace image" : "Upload image"}<input accept="image/jpeg,image/png,image/webp" className="sr-only" disabled={uploading} onChange={(event) => { void uploadImage(event.currentTarget.files?.[0], assign); event.currentTarget.value = ""; }} type="file" /></label></div>
    {image ? <>
      <img alt={image.alt ?? "Template image preview"} className="max-h-56 w-full rounded-md bg-muted object-contain" onError={(event) => { event.currentTarget.style.display = "none"; }} src={image.url.startsWith("/media/") ? `/api/v1/admin/template-defaults/${encodeURIComponent(templateId)}/media/${image.url.slice(7)}` : image.url} />
      <TextControl label="Alt text" value={image.alt ?? ""} onChange={(value) => update((draft) => assign(draft, { ...image, alt: value }))} />
      <TextControl label="Caption" value={image.caption ?? ""} onChange={(value) => update((draft) => assign(draft, { ...image, caption: value }))} />
      <button className="text-sm text-danger underline" onClick={() => update((draft) => assign(draft, undefined))} type="button">Remove image</button>
    </> : <p className="text-xs text-muted-foreground">No image selected. Upload a JPEG, PNG or WebP to add one.</p>}
  </div>;
  const addButton = (label: string, onClick: () => void) => <button className="inline-flex min-h-9 items-center gap-2 rounded-lg border px-3 text-xs font-semibold hover:bg-muted" onClick={onClick} type="button"><Plus size={14} />{label}</button>;

  const save = async () => {
    if (!content || !dirty) return;
    const parsed = PersonalWebsiteContentV1Schema.safeParse(content);
    if (!parsed.success) { setError(parsed.error.issues[0]?.message ?? "Review the template defaults and try again."); return; }
    setBusy(true); setError(""); setNotice("");
    try {
      const result = await saveTemplateDefault(templateId, { expectedRevision: revision, content: parsed.data });
      const next = PersonalWebsiteContentV1Schema.parse(result.content);
      setContent(next); setSaved(next); setRevision(result.revision); setNotice("Template defaults saved. New websites will use this version.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Template defaults could not be saved."); }
    finally { setBusy(false); }
  };

  if (!content) return <main className="mx-auto max-w-3xl p-8" aria-busy="true"><Link to="/admin/templates">← Template Library</Link><p className="mt-6" role={error ? "alert" : "status"}>{error || "Loading Personal defaults…"}</p></main>;
  const context: PublicRendererContext = { template, content, designConfiguration: template.defaultDesign, mode: "preview", media: { basePath: `/api/v1/admin/template-defaults/${encodeURIComponent(templateId)}/media`, resolve: (source) => { const value = typeof source === "string" ? source : source.url; const asset = value.match(/^\/media\/([0-9a-f-]{36})$/u); return asset ? `/api/v1/admin/template-defaults/${encodeURIComponent(templateId)}/media/${asset[1]}` : value; } }, navigation: { path: `/site/template-${templateId}`, navigate() {} }, actions: {} };
  const portfolioProjects = content.modules.portfolio?.projects ?? [];
  const experience = content.modules.experience?.items ?? [];
  const education = content.modules.education?.items ?? [];
  const skills = content.modules.skills?.items ?? [];
  const services = content.modules.services?.items ?? [];
  const testimonials = content.modules.testimonials?.items ?? [];
  const socialEntries = Object.entries(content.social ?? {});

  return <div className="mx-auto max-w-[1500px] space-y-5 p-4 text-foreground sm:p-6">
    <header className="flex flex-wrap items-center justify-between gap-4 rounded-card border bg-card p-4"><div className="flex items-center gap-3"><Link aria-label="Back to Template Library" className="rounded-lg border p-2" to="/admin/templates"><ArrowLeft size={17} /></Link><div><p className="text-xs font-semibold uppercase tracking-wide text-primary">Personal template defaults</p><h1 className="text-xl font-semibold">{template.displayName}</h1></div></div><div className="flex items-center gap-3">{dirty && <span className="text-xs text-warning">Unsaved changes</span>}<button className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground disabled:opacity-50" disabled={!dirty || busy || uploading} onClick={() => void save()} type="button"><Save size={16} />{busy ? "Saving…" : "Save defaults"}</button></div></header>
    {error && <p className="rounded-lg border border-danger/30 bg-danger-soft p-3 text-sm text-danger" role="alert">{error}</p>}{notice && <p className="rounded-lg border border-success/30 bg-success-soft p-3 text-sm text-success" role="status">{notice}</p>}
    <div className="grid gap-5 xl:grid-cols-[minmax(350px,.9fr)_minmax(500px,1.1fr)]">
      <section className="min-w-0 space-y-3 rounded-card border bg-card p-3 sm:p-5" aria-label={`${template.displayName} default content`}>
        <Section title="Introduction" description={portfolio ? "Identity and the opening message." : "Identity and portrait-led opening."} open>
          <TextControl label="Name" value={content.identity.name} onChange={(value) => update((draft) => { draft.identity.name = value; draft.seo.title = value; })} />
          <TextControl label={portfolio ? "Profession / tagline" : "Tagline"} value={content.identity.tagline ?? ""} onChange={(value) => update((draft) => { draft.modules.personal ??= { version: 1 }; if (value) { draft.identity.tagline = value; draft.modules.personal.profession = value; } else { delete draft.identity.tagline; delete draft.modules.personal.profession; } })} />
          <TextControl label="Hero heading" multiline value={content.hero?.title ?? ""} onChange={(value) => update((draft) => { draft.hero = { ...draft.hero, title: value }; })} />
          <TextControl label={portfolio ? "Hero introduction" : "Introduction"} multiline value={content.hero?.text ?? ""} onChange={(value) => update((draft) => { draft.hero = { ...draft.hero, text: value }; })} />
          {!portfolio && imageControl("Portrait / hero image", content.hero?.image, (draft, image) => { draft.hero = { ...draft.hero, image }; })}
        </Section>

        <Section title="Story" description={portfolio ? "About text, location, availability, and supporting image." : "Personal story and supporting image."}>
          <TextControl label="Story heading" value={content.introduction?.title ?? ""} onChange={(value) => update((draft) => { draft.introduction = { ...draft.introduction, title: value }; })} />
          <TextControl label={portfolio ? "About text" : "Personal story"} multiline value={content.introduction?.body ?? content.modules.personal?.story ?? ""} onChange={(value) => update((draft) => { draft.introduction = { ...draft.introduction, body: value }; draft.modules.personal ??= { version: 1 }; draft.modules.personal.story = value; })} />
          <TextControl label="Location" value={content.modules.personal?.location ?? ""} onChange={(value) => update((draft) => { draft.modules.personal ??= { version: 1 }; draft.modules.personal.location = value; })} />
          <TextControl label="Availability" value={content.modules.personal?.availability ?? ""} onChange={(value) => update((draft) => { draft.modules.personal ??= { version: 1 }; draft.modules.personal.availability = value; })} />
          {imageControl("Supporting story image", content.introduction?.image, (draft, image) => { draft.introduction = { ...draft.introduction, image }; })}
        </Section>

        {portfolio && <>
          <Section title="Hero image" description="Upload or replace the Portfolio hero image; edit its alt text and caption.">
            {imageControl("Hero image", content.hero?.image, (draft, image) => { draft.hero = { ...draft.hero, image }; })}
          </Section>
          <Section title="Skills and tools" description="Shown in the Toolkit section.">
            <header className="flex items-center justify-between gap-2"><p className="text-sm text-muted-foreground">{skills.length ? `${skills.length} skills` : "No skills added."}</p>{addButton("Add skill", () => update((draft) => { draft.modules.skills ??= { version: 1, items: [] }; draft.modules.skills.items.push({ name: "New skill", tools: [] }); }))}</header>
            {skills.length === 0 && <p className="rounded-md border border-dashed p-3 text-sm text-muted-foreground">Add a skill to show professional strengths and tools.</p>}
            {skills.map((skill, index) => <article className="space-y-3 rounded-lg border p-3" key={`skill-${index}`}><header className="flex items-center justify-between"><h3 className="text-sm font-semibold">Skill {index + 1}</h3><ItemActions index={index} count={skills.length} onMove={(offset) => update((draft) => { if (draft.modules.skills) draft.modules.skills.items = move(draft.modules.skills.items, index, offset); })} onRemove={() => update((draft) => { draft.modules.skills?.items.splice(index, 1); })} /></header><TextControl label="Skill name" value={skill.name} onChange={(value) => update((draft) => { const item = draft.modules.skills?.items[index]; if (item) item.name = value; })} /><TextControl label="Tools (comma separated)" value={skill.tools?.join(", ") ?? ""} onChange={(value) => update((draft) => { const item = draft.modules.skills?.items[index]; if (item) item.tools = value.split(",").map((tool) => tool.trim()).filter(Boolean); })} /><label className="block text-sm font-medium">Proficiency<select className={inputClass} value={skill.proficiency ?? ""} onChange={(event) => update((draft) => { const item = draft.modules.skills?.items[index]; if (item) item.proficiency = event.target.value ? event.target.value as NonNullable<typeof item.proficiency> : undefined; })}><option value="">Not specified</option>{["familiar", "working", "advanced", "expert"].map((value) => <option key={value}>{value}</option>)}</select></label></article>)}
          </Section>
          <Section title="Experience" description="Roles are displayed in the saved order.">
            <header className="flex items-center justify-between gap-2"><p className="text-sm text-muted-foreground">{experience.length ? `${experience.length} roles` : "No experience added."}</p>{addButton("Add role", () => update((draft) => { draft.modules.experience ??= { version: 1, items: [] }; draft.modules.experience.items.push({ id: newId("role"), organization: "Organization", role: "New role" }); }))}</header>
            {experience.length === 0 && <p className="rounded-md border border-dashed p-3 text-sm text-muted-foreground">Add a role to show professional experience.</p>}
            {experience.map((role, index) => <article className="space-y-3 rounded-lg border p-3" key={role.id}><header className="flex items-center justify-between"><h3 className="text-sm font-semibold">Role {index + 1}</h3><ItemActions index={index} count={experience.length} onMove={(offset) => update((draft) => { if (draft.modules.experience) draft.modules.experience.items = move(draft.modules.experience.items, index, offset); })} onRemove={() => update((draft) => { draft.modules.experience?.items.splice(index, 1); })} /></header><div className="grid gap-3 sm:grid-cols-2"><TextControl label="Role" value={role.role} onChange={(value) => update((draft) => { const item = draft.modules.experience?.items[index]; if (item) item.role = value; })} /><TextControl label="Organization" value={role.organization} onChange={(value) => update((draft) => { const item = draft.modules.experience?.items[index]; if (item) item.organization = value; })} /><TextControl label="Location" value={role.location ?? ""} onChange={(value) => update((draft) => { const item = draft.modules.experience?.items[index]; if (item) item.location = value; })} /><TextControl label="Start date" value={role.startDate ?? ""} onChange={(value) => update((draft) => { const item = draft.modules.experience?.items[index]; if (item) item.startDate = value; })} /><TextControl label="End date" value={role.endDate ?? ""} onChange={(value) => update((draft) => { const item = draft.modules.experience?.items[index]; if (item) item.endDate = value; })} /><TextControl label="Link" value={role.href ?? ""} onChange={(value) => update((draft) => { const item = draft.modules.experience?.items[index]; if (item) item.href = value; })} /></div><TextControl label="Description" multiline value={role.description ?? ""} onChange={(value) => update((draft) => { const item = draft.modules.experience?.items[index]; if (item) item.description = value; })} />{imageControl("Role image", role.image, (draft, image) => { const item = draft.modules.experience?.items[index]; if (item) item.image = image; })}</article>)}
          </Section>
          <Section title="Education" description="Education items are displayed in the saved order.">
            <header className="flex items-center justify-between gap-2"><p className="text-sm text-muted-foreground">{education.length ? `${education.length} entries` : "No education added."}</p>{addButton("Add education", () => update((draft) => { draft.modules.education ??= { version: 1, items: [] }; draft.modules.education.items.push({ id: newId("education"), institution: "Institution", qualification: "Qualification" }); }))}</header>
            {education.length === 0 && <p className="rounded-md border border-dashed p-3 text-sm text-muted-foreground">Add a qualification or course to show education.</p>}
            {education.map((item, index) => <article className="space-y-3 rounded-lg border p-3" key={item.id}><header className="flex items-center justify-between"><h3 className="text-sm font-semibold">Education {index + 1}</h3><ItemActions index={index} count={education.length} onMove={(offset) => update((draft) => { if (draft.modules.education) draft.modules.education.items = move(draft.modules.education.items, index, offset); })} onRemove={() => update((draft) => { draft.modules.education?.items.splice(index, 1); })} /></header><div className="grid gap-3 sm:grid-cols-2"><TextControl label="Institution" value={item.institution} onChange={(value) => update((draft) => { const row = draft.modules.education?.items[index]; if (row) row.institution = value; })} /><TextControl label="Qualification" value={item.qualification} onChange={(value) => update((draft) => { const row = draft.modules.education?.items[index]; if (row) row.qualification = value; })} /><TextControl label="Field" value={item.field ?? ""} onChange={(value) => update((draft) => { const row = draft.modules.education?.items[index]; if (row) row.field = value; })} /><TextControl label="Start date" value={item.startDate ?? ""} onChange={(value) => update((draft) => { const row = draft.modules.education?.items[index]; if (row) row.startDate = value; })} /><TextControl label="End date" value={item.endDate ?? ""} onChange={(value) => update((draft) => { const row = draft.modules.education?.items[index]; if (row) row.endDate = value; })} /></div><TextControl label="Description" multiline value={item.description ?? ""} onChange={(value) => update((draft) => { const row = draft.modules.education?.items[index]; if (row) row.description = value; })} /></article>)}
          </Section>
        </>}

        <Section title="Selected work" description="Projects are displayed in order; project image alt text and captions are editable.">
          <header className="flex items-center justify-between gap-2"><p className="text-sm text-muted-foreground">{portfolioProjects.length ? `${portfolioProjects.length} projects` : "No selected work added."}</p>{addButton("Add project", () => update((draft) => { draft.modules.portfolio ??= { version: 1, projects: [] }; draft.modules.portfolio.projects.push({ id: newId("project"), title: "New project" }); }))}</header>
          {portfolioProjects.length === 0 && <p className="rounded-md border border-dashed p-3 text-sm text-muted-foreground">Add selected work to populate the project section.</p>}
          {portfolioProjects.map((project, index) => <article className="space-y-3 rounded-lg border p-3" key={project.id}><header className="flex items-center justify-between"><h3 className="text-sm font-semibold">Project {index + 1}</h3><ItemActions index={index} count={portfolioProjects.length} onMove={(offset) => update((draft) => { if (draft.modules.portfolio) draft.modules.portfolio.projects = move(draft.modules.portfolio.projects, index, offset); })} onRemove={() => update((draft) => { draft.modules.portfolio?.projects.splice(index, 1); })} /></header><TextControl label="Title" value={project.title} onChange={(value) => update((draft) => { const item = draft.modules.portfolio?.projects[index]; if (item) item.title = value; })} /><TextControl label="Description" multiline value={project.description ?? ""} onChange={(value) => update((draft) => { const item = draft.modules.portfolio?.projects[index]; if (item) item.description = value; })} /><TextControl label="Project link" value={project.href ?? ""} onChange={(value) => update((draft) => { const item = draft.modules.portfolio?.projects[index]; if (item) item.href = value; })} />{imageControl("Project image", project.image, (draft, image) => { const item = draft.modules.portfolio?.projects[index]; if (item) item.image = image; })}</article>)}
        </Section>

        {!portfolio && <>
          <Section title="Services" description="Optional image, description, and action for each service.">
            <header className="flex items-center justify-between gap-2"><p className="text-sm text-muted-foreground">{services.length ? `${services.length} services` : "No services added."}</p>{addButton("Add service", () => update((draft) => { draft.modules.services ??= { version: 1, items: [] }; draft.modules.services.items.push({ id: newId("service"), name: "New service" }); }))}</header>
            {services.length === 0 && <p className="rounded-md border border-dashed p-3 text-sm text-muted-foreground">Add a service to describe ways to work together.</p>}
            {services.map((service, index) => <article className="space-y-3 rounded-lg border p-3" key={service.id}><header className="flex items-center justify-between"><h3 className="text-sm font-semibold">Service {index + 1}</h3><ItemActions index={index} count={services.length} onMove={(offset) => update((draft) => { if (draft.modules.services) draft.modules.services.items = move(draft.modules.services.items, index, offset); })} onRemove={() => update((draft) => { draft.modules.services?.items.splice(index, 1); })} /></header><TextControl label="Name" value={service.name} onChange={(value) => update((draft) => { const item = draft.modules.services?.items[index]; if (item) item.name = value; })} /><TextControl label="Description" multiline value={service.description ?? ""} onChange={(value) => update((draft) => { const item = draft.modules.services?.items[index]; if (item) item.description = value; })} /><div className="grid gap-3 sm:grid-cols-2"><TextControl label="Action label" value={service.action?.label ?? ""} onChange={(value) => update((draft) => { const item = draft.modules.services?.items[index]; if (item) item.action = value ? { label: value, href: item.action?.href ?? "#contact" } : undefined; })} /><TextControl label="Action link" value={service.action?.href ?? ""} onChange={(value) => update((draft) => { const item = draft.modules.services?.items[index]; if (item) item.action = value ? { label: item.action?.label ?? "Learn more", href: value } : undefined; })} /></div>{imageControl("Service image", service.image, (draft, image) => { const item = draft.modules.services?.items[index]; if (item) item.image = image; })}</article>)}
          </Section>
          <Section title="Gallery" description="Upload images, add captions and alt text, and reorder the gallery.">
            <header className="flex flex-wrap items-center justify-between gap-2"><p className="text-sm text-muted-foreground">{content.gallery?.length ? `${content.gallery.length} images` : "No gallery images added."}</p><label className="inline-flex min-h-9 cursor-pointer items-center gap-2 rounded-lg border px-3 text-xs font-semibold"><ImagePlus size={14} />{uploading ? "Uploading…" : "Upload gallery image"}<input accept="image/jpeg,image/png,image/webp" className="sr-only" disabled={uploading} onChange={(event) => { void uploadImage(event.currentTarget.files?.[0], (draft, image) => { draft.gallery ??= []; draft.gallery.push(image); }); event.currentTarget.value = ""; }} type="file" /></label></header>
            {(!content.gallery || content.gallery.length === 0) && <p className="rounded-md border border-dashed p-3 text-sm text-muted-foreground">Add editorial images to create the gallery section.</p>}
            {(content.gallery ?? []).map((image, index, all) => <article className="space-y-3 rounded-lg border p-3" key={`gallery-${index}`}><header className="flex items-center justify-between"><h3 className="text-sm font-semibold">Gallery image {index + 1}</h3><ItemActions index={index} count={all.length} onMove={(offset) => update((draft) => { if (draft.gallery) draft.gallery = move(draft.gallery, index, offset); })} onRemove={() => update((draft) => { draft.gallery?.splice(index, 1); })} /></header>{imageControl("Gallery image", image, (draft, next) => { if (!draft.gallery) return; if (next) draft.gallery[index] = next; else draft.gallery.splice(index, 1); })}</article>)}
          </Section>
          <Section title="Testimonials" description="Quotes appear in the order shown here.">
            <header className="flex items-center justify-between gap-2"><p className="text-sm text-muted-foreground">{testimonials.length ? `${testimonials.length} testimonials` : "No testimonials added."}</p>{addButton("Add testimonial", () => update((draft) => { draft.modules.testimonials ??= { version: 1, items: [] }; draft.modules.testimonials.items.push({ id: newId("testimonial"), quote: "New testimonial", author: "Client name" }); }))}</header>
            {testimonials.length === 0 && <p className="rounded-md border border-dashed p-3 text-sm text-muted-foreground">Add a testimonial when you have a quote to feature.</p>}
            {testimonials.map((testimonial, index) => <article className="space-y-3 rounded-lg border p-3" key={testimonial.id}><header className="flex items-center justify-between"><h3 className="text-sm font-semibold">Testimonial {index + 1}</h3><ItemActions index={index} count={testimonials.length} onMove={(offset) => update((draft) => { if (draft.modules.testimonials) draft.modules.testimonials.items = move(draft.modules.testimonials.items, index, offset); })} onRemove={() => update((draft) => { draft.modules.testimonials?.items.splice(index, 1); })} /></header><TextControl label="Quote" multiline value={testimonial.quote} onChange={(value) => update((draft) => { const item = draft.modules.testimonials?.items[index]; if (item) item.quote = value; })} /><TextControl label="Author" value={testimonial.author} onChange={(value) => update((draft) => { const item = draft.modules.testimonials?.items[index]; if (item) item.author = value; })} /><TextControl label="Attribution" value={testimonial.attribution ?? ""} onChange={(value) => update((draft) => { const item = draft.modules.testimonials?.items[index]; if (item) item.attribution = value || undefined; })} /></article>)}
          </Section>
        </>}

        <Section title="Contact and social links" description="Contact heading and description are currently fixed in the renderers; the contract has no fields for them.">
          <TextControl label="Email" type="email" value={content.contact?.email ?? ""} onChange={(value) => update((draft) => { draft.contact = { ...draft.contact, email: value || undefined }; })} />
          <TextControl label="Phone" value={content.contact?.phone ?? ""} onChange={(value) => update((draft) => { draft.contact = { ...draft.contact, phone: value || undefined }; })} />
          <TextControl label="Address" multiline value={content.contact?.address ?? ""} onChange={(value) => update((draft) => { draft.contact = { ...draft.contact, address: value || undefined }; })} />
          <header className="flex items-center justify-between gap-2"><h3 className="text-sm font-semibold">Hours / availability details</h3>{addButton("Add contact detail", () => update((draft) => { draft.contact ??= {}; draft.contact.hours ??= []; draft.contact.hours.push({ label: "Availability", value: "Contact for details" }); }))}</header>
          {(content.contact?.hours ?? []).map((hours, index, all) => <div className="grid gap-3 rounded-lg border p-3 sm:grid-cols-[minmax(0,.7fr)_minmax(0,1.3fr)_auto] sm:items-end" key={`hours-${index}`}><TextControl label="Label" value={hours.label} onChange={(value) => update((draft) => { const item = draft.contact?.hours?.[index]; if (item) item.label = value; })} /><TextControl label="Value" value={hours.value} onChange={(value) => update((draft) => { const item = draft.contact?.hours?.[index]; if (item) item.value = value; })} /><ItemActions index={index} count={all.length} onMove={(offset) => update((draft) => { if (draft.contact?.hours) draft.contact.hours = move(draft.contact.hours, index, offset); })} onRemove={() => update((draft) => { draft.contact?.hours?.splice(index, 1); })} /></div>)}
          <header className="flex items-center justify-between gap-2"><h3 className="text-sm font-semibold">Social links</h3>{addButton("Add social link", () => update((draft) => { draft.social ??= {}; let key = "Instagram"; let suffix = 2; while (key in draft.social) key = `Social ${suffix++}`; draft.social[key] = "https://"; }))}</header>
          {socialEntries.length === 0 && <p className="rounded-md border border-dashed p-3 text-sm text-muted-foreground">Add a social profile to show links on the site.</p>}
          {socialEntries.map(([network, href], index) => <div className="grid gap-3 rounded-lg border p-3 sm:grid-cols-[minmax(0,.7fr)_minmax(0,1.3fr)_auto] sm:items-end" key={`${network}-${index}`}><TextControl label="Network label" value={network} onChange={(value) => update((draft) => { const entries = Object.entries(draft.social ?? {}); entries[index] = [value || "Social link", entries[index]?.[1] ?? ""]; draft.social = Object.fromEntries(entries); })} /><TextControl label="Profile URL" value={href} onChange={(value) => update((draft) => { if (draft.social?.[network] !== undefined) draft.social[network] = value; })} /><button aria-label="Remove social link" className="h-10 justify-self-start rounded-md border border-danger/30 px-3 text-sm text-danger sm:justify-self-auto" onClick={() => update((draft) => { const entries = Object.entries(draft.social ?? {}); entries.splice(index, 1); draft.social = Object.fromEntries(entries); })} type="button">Remove</button></div>)}
        </Section>

        <Section title="Navigation" description="Edit labels and links. Links are stored in display order.">
          <header className="flex items-center justify-between gap-2"><p className="text-sm text-muted-foreground">{content.navigation.length} navigation links</p>{addButton("Add navigation link", () => update((draft) => { draft.navigation.push({ label: "New link", href: "#contact" }); }))}</header>
          {content.navigation.map((item, index, all) => <div className="grid gap-3 rounded-lg border p-3 sm:grid-cols-[minmax(0,.8fr)_minmax(0,1.2fr)_auto] sm:items-end" key={`navigation-${index}`}><TextControl label="Label" value={item.label} onChange={(value) => update((draft) => { const row = draft.navigation[index]; if (row) row.label = value; })} /><TextControl label="Link" value={item.href} onChange={(value) => update((draft) => { const row = draft.navigation[index]; if (row) row.href = value; })} /><ItemActions index={index} count={all.length} onMove={(offset) => update((draft) => { draft.navigation = move(draft.navigation, index, offset); })} onRemove={() => update((draft) => { draft.navigation.splice(index, 1); })} /></div>)}
        </Section>
      </section>
      <aside className="min-w-0 rounded-card border bg-card p-3 sm:p-4 xl:sticky xl:top-5 xl:h-[calc(100dvh-2.5rem)] xl:overflow-auto"><div className="mb-3 flex items-center justify-between"><div><h2 className="font-semibold">Live preview</h2><p className="text-xs text-muted-foreground">Unsaved edits appear immediately.</p></div><div className="flex gap-1">{(["desktop", "tablet", "mobile"] as const).map((size) => <button aria-label={`${size} preview`} aria-pressed={device === size} className={`rounded-md px-3 py-2 text-xs capitalize ${device === size ? "bg-primary/10 text-primary" : "text-muted-foreground"}`} key={size} onClick={() => setDevice(size)} type="button">{size}</button>)}</div></div><RestaurantPreviewFrame renderer={Renderer} context={context} width={previewDevicePresets[device].width} height={previewDevicePresets[device].height} label={`${template.displayName} defaults ${device} preview`} /></aside>
    </div>
  </div>;
}

export function isPersonalTemplateId(templateId: string): templateId is PersonalBuiltInTemplateId { return personalId(templateId); }
