import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowDown, ArrowUp, Check, Plus, Save, Trash2 } from "lucide-react";
import { Link, useParams } from "react-router";
import { HomepageContentSchema, HomepageDestinationSchema, type HomepageContent, type HomepageSection, type HomepageSectionSettings, type ManagedHomepageSectionId } from "@habesha/contracts";
import { fetchAdminHomepageContent, saveAdminHomepageSection } from "@/features/marketing/homepageApi";
import { BaseSelect } from "@/components/ui/select";

const editorSections = ["hero", "features", "steps", "examples", "pricing", "faq", "contact", "footer", "sections"] as const satisfies readonly HomepageSection[];
type EditorSection = typeof editorSections[number];
const sectionInfo:Record<EditorSection,{title:string;description:string}>= {
  hero:{title:"Hero",description:"Edit the opening message and the primary and secondary homepage actions."},
  features:{title:"Features",description:"Manage the introduction and four platform feature cards."},
  steps:{title:"How it works",description:"Edit the introduction and four setup steps, including each availability label."},
  examples:{title:"Some of our templates",description:"Edit the showcase heading. The templates shown here come from the same public catalog as the Templates page."},
  pricing:{title:"Pricing",description:"Edit explanatory copy. Plans, prices, billing periods and capabilities remain connected to platform configuration."},
  faq:{title:"FAQ",description:"Add, edit, enable, disable, reorder or remove frequently asked questions."},
  contact:{title:"Contact information",description:"Optional contact details appear publicly only when supplied and valid."},
  footer:{title:"Footer",description:"Edit the platform description, approved navigation links and copyright line."},
  sections:{title:"Sections",description:"Choose which homepage sections appear and arrange their order. The Header and Footer stay in their existing positions."},
};
const managedSectionInfo:Record<ManagedHomepageSectionId,{title:string;description:string}>= {
  hero:{title:"Hero",description:"The opening homepage message and Featured previews."},
  categories:{title:"Business Categories",description:"Links to the available template categories."},
  templates:{title:"Some of our templates",description:"The public templates showcase."},
  features:{title:"Features",description:"The platform benefits and feature cards."},
  steps:{title:"How it works",description:"The steps for getting started."},
  pricing:{title:"Pricing",description:"Current plans and pricing information."},
  faq:{title:"FAQ",description:"Enabled frequently asked questions."},
  contact:{title:"Contact",description:"Contact details and links. The section may have little content until contact information is configured."},
};
const destinations=HomepageDestinationSchema.options;
const labels=(key:string)=>key.replace(/([A-Z])/gu," $1").replace(/^./u,(x)=>x.toUpperCase());
const textAreaKeys=new Set(["description","answer","emptyMessage","address","explanatoryText"]);
const pathSet=(root:unknown,path:(string|number)[],value:unknown):unknown=>{if(!path.length)return value;const [head,...tail]=path;if(Array.isArray(root)){const copy=[...root];copy[head as number]=pathSet(copy[head as number],tail,value);return copy;}const copy={...(root as Record<string,unknown>)};copy[head as string]=pathSet(copy[head as string],tail,value);return copy;};

function HomepageSectionsManager({ value, onChange }: { value: HomepageSectionSettings; onChange(value: HomepageSectionSettings): void }) {
  const move = (sectionId: ManagedHomepageSectionId, direction: -1 | 1) => {
    const index = value.order.indexOf(sectionId);
    const target = index + direction;
    if (target < 0 || target >= value.order.length) return;
    const order = [...value.order];
    const [item] = order.splice(index, 1);
    order.splice(target, 0, item!);
    onChange({ ...value, order });
  };
  const toggle = (sectionId: ManagedHomepageSectionId) => onChange({ ...value, visibility: { ...value.visibility, [sectionId]: !value.visibility[sectionId] } });
  return <section aria-label="Homepage section visibility and order" className="space-y-5">
    <div className="rounded-xl border border-border bg-muted/40 p-4"><p className="text-sm font-semibold text-foreground">Homepage structure</p><p className="mt-1 text-sm leading-6 text-muted-foreground">Use the arrows to change display order and the visibility switch to show or hide a section. The Header and Footer stay in their existing positions.</p></div>
    <ol className="space-y-3">{value.order.map((sectionId, index) => {
      const info = managedSectionInfo[sectionId];
      const visible = value.visibility[sectionId];
      return <li className="flex flex-col gap-4 rounded-xl border border-border bg-card p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between sm:p-5" key={sectionId}>
        <div className="flex min-w-0 items-start gap-3"><span aria-label={`Position ${index + 1}`} className="grid size-10 shrink-0 place-items-center rounded-xl border border-primary/30 bg-primary/10 text-sm font-bold text-accent-foreground">{String(index + 1).padStart(2, "0")}</span><div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><h4 className="font-semibold text-foreground">{info.title}</h4><span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${visible ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300" : "bg-muted text-muted-foreground"}`}>{visible ? "Visible" : "Hidden"}</span></div><p className="mt-1 text-sm leading-5 text-muted-foreground">{info.description}</p></div></div>
        <div className="flex shrink-0 items-center justify-between gap-3 sm:justify-end"><button aria-checked={visible} aria-label={`${visible ? "Hide" : "Show"} ${info.title}`} className={`min-h-10 min-w-24 rounded-lg border px-3 text-sm font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring ${visible ? "border-primary bg-primary text-primary-foreground hover:bg-primary-hover" : "border-border bg-muted text-muted-foreground hover:bg-accent hover:text-accent-foreground"}`} onClick={() => toggle(sectionId)} role="switch" type="button">{visible ? "Hide section" : "Show section"}</button><div className="flex gap-1" aria-label={`Reorder ${info.title}`}><button aria-label={`Move ${info.title} up`} className="inline-flex size-10 items-center justify-center rounded-lg border border-border bg-background text-foreground transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-40" disabled={index === 0} onClick={() => move(sectionId, -1)} type="button"><ArrowUp aria-hidden="true" size={16} /></button><button aria-label={`Move ${info.title} down`} className="inline-flex size-10 items-center justify-center rounded-lg border border-border bg-background text-foreground transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-40" disabled={index === value.order.length - 1} onClick={() => move(sectionId, 1)} type="button"><ArrowDown aria-hidden="true" size={16} /></button></div></div>
      </li>;
    })}</ol>
  </section>;
}
export function AdminHomepageEditorPage(){
  const {section:rawSection="hero"}=useParams();
  const section=editorSections.includes(rawSection as EditorSection)?rawSection as EditorSection:"hero";
  const [saved,setSaved]=useState<HomepageContent>();
  const [draft,setDraft]=useState<HomepageContent>();
  const [reason,setReason]=useState("");
  const [loading,setLoading]=useState(true);
  const [saving,setSaving]=useState(false);
  const [error,setError]=useState("");
  const [message,setMessage]=useState("");
  const load=useCallback(async()=>{setLoading(true);setError("");try{const value=await fetchAdminHomepageContent();setSaved(value);setDraft(value);}catch(e){setError(e instanceof Error?e.message:"Homepage content could not be loaded.");}finally{setLoading(false);}},[]);
  useEffect(()=>{void load();},[load]);
  const sectionDraft=draft?.[section];
  const validation=useMemo(()=>sectionDraft?HomepageContentSchema.shape[section].safeParse(sectionDraft):undefined,[section,sectionDraft]);
  const dirty=!!saved&&!!draft&&JSON.stringify(saved[section])!==JSON.stringify(draft[section]);
  const update=(path:(string|number)[],value:unknown)=>setDraft((current)=>current?pathSet(current,path,value) as HomepageContent:current);
  const save=async()=>{if(!sectionDraft||!validation?.success||!dirty||!reason.trim())return;setSaving(true);setError("");setMessage("");try{await saveAdminHomepageSection(section,validation.data,reason.trim());const next={...draft!,[section]:validation.data};setSaved(next);setDraft(next);setReason("");setMessage(`${sectionInfo[section].title} saved and published.`);}catch(e){setError(e instanceof Error?e.message:"Homepage section could not be saved.");}finally{setSaving(false);}};
    if (loading) return <div className="grid min-h-56 place-items-center rounded-2xl border border-border bg-card p-8 text-center shadow-sm" role="status"><div><span className="mx-auto grid size-12 place-items-center rounded-2xl bg-primary/15 text-accent-foreground"><Save aria-hidden="true" size={20} /></span><p className="mt-3 text-sm font-medium text-muted-foreground">Loading saved homepage content…</p></div></div>;
  if (!draft || !saved) return <div className="rounded-2xl border border-destructive/30 bg-destructive/5 p-5 text-sm text-foreground" role="alert"><p className="font-semibold">Homepage content could not be opened.</p><p className="mt-1 text-muted-foreground">{error}</p><button className="mt-4 min-h-10 rounded-lg border border-border bg-card px-4 font-semibold text-foreground transition-colors hover:bg-muted" onClick={() => void load()} type="button">Try again</button></div>;
  return <div className="space-y-5">
    <header className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
      <div className="relative overflow-hidden bg-[#111111] px-5 py-6 text-white sm:px-7 sm:py-7"><div aria-hidden="true" className="absolute -right-12 -top-20 size-64 rounded-full border border-[#D5A642]/25" /><div aria-hidden="true" className="absolute -right-4 -top-12 size-48 rounded-full border border-[#D5A642]/15" /><div className="relative max-w-3xl"><p className="text-xs font-bold uppercase tracking-[.18em] text-[#D5A642]">Homepage editor / {sectionInfo[section].title}</p><h2 className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">{sectionInfo[section].title}</h2><p className="mt-2 max-w-2xl text-sm leading-6 text-white/70">{sectionInfo[section].description}</p></div></div>
      <nav aria-label="Homepage editor sections" className="grid grid-cols-2 gap-2 border-t border-border bg-muted/30 p-3 sm:grid-cols-3 lg:grid-cols-5 lg:p-4">{editorSections.map((item, index) => <Link aria-current={section === item ? "page" : undefined} className={`group flex min-h-[3.2rem] min-w-0 items-center gap-2 rounded-xl border px-3 py-2.5 text-left text-sm font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring ${section === item ? "border-primary/50 bg-primary/10 text-foreground shadow-sm" : "border-transparent bg-transparent text-muted-foreground hover:border-border hover:bg-card hover:text-foreground"}`} key={item} to={`/admin/homepage/content/${item}`}><span className={`grid size-7 shrink-0 place-items-center rounded-lg text-[11px] font-bold ${section === item ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground group-hover:bg-accent group-hover:text-accent-foreground"}`}>{String(index + 1).padStart(2, "0")}</span><span className="truncate">{sectionInfo[item].title}</span></Link>)}</nav>
    </header>
    {error && <p className="rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-foreground" role="alert">{error}</p>}
    {message && <p className="rounded-xl border border-emerald-500/25 bg-emerald-500/10 p-4 text-sm text-emerald-800 dark:text-emerald-200" role="status"><Check className="mr-2 inline" size={16} />{message}</p>}
    <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_19rem]">
      <section className="min-w-0 rounded-2xl border border-border bg-card p-4 shadow-sm sm:p-6" aria-label={`${sectionInfo[section].title} editor`}>
        <div className="mb-5 flex flex-wrap items-start justify-between gap-3 border-b border-border pb-4"><div><p className="text-xs font-bold uppercase tracking-[.14em] text-primary">Section content</p><h3 className="mt-1 text-lg font-semibold text-foreground">Edit {sectionInfo[section].title}</h3></div>{dirty && <span className="rounded-full border border-amber-500/30 bg-amber-500/10 px-3 py-1 text-xs font-semibold text-amber-800 dark:text-amber-200">Unsaved changes</span>}</div>
        {section === "sections" ? <HomepageSectionsManager value={sectionDraft as HomepageSectionSettings} onChange={(value) => update(["sections"], value)} /> : <ContentFields value={sectionDraft} path={[section]} onChange={update} />}
        {!validation?.success && validation && <div className="mt-5 rounded-xl border border-destructive/30 bg-destructive/5 p-4" role="alert"><p className="text-sm font-semibold text-foreground">Please correct these fields before saving:</p><ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-destructive">{validation.error.issues.map((issue, i) => <li key={`${issue.path.join(".")}-${i}`}>{issue.path.slice(1).join(" · ") || "Section"}: {issue.message}</li>)}</ul></div>}
      </section>
      <aside className="space-y-4 xl:sticky xl:top-5">
        <section className="rounded-2xl border border-border bg-card p-4 shadow-sm sm:p-5" aria-labelledby="homepage-save-title"><div className="flex items-center gap-3"><span className="grid size-10 place-items-center rounded-xl bg-primary/15 text-accent-foreground"><Save aria-hidden="true" size={18} /></span><div><h3 className="font-semibold text-foreground" id="homepage-save-title">Save changes</h3><p className="text-xs text-muted-foreground">Updates publish after saving.</p></div></div>
          <label className="mt-5 block text-sm font-semibold text-foreground">Change reason <span className="text-destructive">*</span><textarea className="mt-2 min-h-24 w-full resize-y rounded-xl border border-input bg-background px-3 py-2.5 text-sm font-normal text-foreground shadow-sm outline-none transition focus:border-ring focus:ring-2 focus:ring-ring/30 placeholder:text-muted-foreground" maxLength={500} value={reason} onChange={e => setReason(e.target.value)} placeholder="Required for the configuration history" /></label>
          <p className="mt-2 text-xs leading-5 text-muted-foreground">This reason is recorded with the homepage configuration history.</p>
          <button className="mt-4 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 text-sm font-bold text-primary-foreground shadow-sm transition hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-45" disabled={!dirty || !validation?.success || !reason.trim() || saving} onClick={() => void save()} type="button"><Save aria-hidden="true" size={16} />{saving ? "Saving…" : "Save section"}</button>
          <div className="mt-4 border-t border-border pt-3 text-xs leading-5 text-muted-foreground">{dirty ? "Your edits are not saved yet." : "All changes in this section are saved."}</div>
        </section>
        <section className="rounded-2xl border border-border bg-muted/30 p-4 sm:p-5"><p className="text-xs font-bold uppercase tracking-[.14em] text-primary">About this section</p><p className="mt-2 text-sm font-semibold text-foreground">{sectionInfo[section].title}</p><p className="mt-1 text-sm leading-6 text-muted-foreground">{sectionInfo[section].description}</p></section>
      </aside>
    </div>
  </div>;
}
function ContentFields({ value, path, onChange }: { value: unknown; path: (string | number)[]; onChange: (path: (string | number)[], value: unknown) => void }) {
  if (Array.isArray(value)) {
    const section = String(path[0]);
    const starters: Record<string, unknown> = { "features.items": { number: "05", title: "New feature", description: "Describe this feature." }, "steps.items": { number: "05", title: "New step", description: "Describe this step.", availability: "Available now" }, "faq.items": { id: `question-${Date.now()}`, question: "New question", answer: "Add an answer.", enabled: true }, "contact.otherLinks": { label: "Website", url: "https://" }, "footer.links": { label: "New link", destination: "#home" } };
    const key = path.slice(0, 2).join(".");
    const fixed = key === "features.items" || key === "steps.items";
    return <div className="space-y-4">{value.map((entry, index) => <article className="rounded-xl border border-border bg-muted/20 p-4 sm:p-5" key={(entry as { id?: string })?.id ?? index}>
      <div className="mb-4 flex items-center justify-between gap-3 border-b border-border pb-3"><div className="flex items-center gap-3"><span className="grid size-8 place-items-center rounded-lg bg-primary/15 text-xs font-bold text-accent-foreground">{String(index + 1).padStart(2, "0")}</span><p className="text-sm font-semibold text-foreground">{labels(section)} item {index + 1}</p></div><div className="flex gap-1">
        <button aria-label={`Move item ${index + 1} up`} className="inline-flex size-9 items-center justify-center rounded-lg border border-border bg-background text-foreground transition-colors hover:bg-muted disabled:opacity-35" disabled={index === 0} onClick={() => { const next = [...value]; [next[index - 1], next[index]] = [next[index]!, next[index - 1]!]; onChange(path, next); }} type="button"><ArrowUp aria-hidden="true" size={15} /></button>
        <button aria-label={`Move item ${index + 1} down`} className="inline-flex size-9 items-center justify-center rounded-lg border border-border bg-background text-foreground transition-colors hover:bg-muted disabled:opacity-35" disabled={index === value.length - 1} onClick={() => { const next = [...value]; [next[index], next[index + 1]] = [next[index + 1]!, next[index]!]; onChange(path, next); }} type="button"><ArrowDown aria-hidden="true" size={15} /></button>
        {!fixed && <button aria-label={`Delete item ${index + 1}`} className="inline-flex size-9 items-center justify-center rounded-lg border border-destructive/20 bg-background text-destructive transition-colors hover:bg-destructive/10" onClick={() => onChange(path, value.filter((_, i) => i !== index))} type="button"><Trash2 aria-hidden="true" size={15} /></button>}
      </div></div><ContentFields value={entry} path={[...path, index]} onChange={onChange} />
    </article>)}
      {!fixed && <button className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-primary/40 bg-primary/5 px-4 text-sm font-semibold text-foreground transition-colors hover:bg-primary/10" onClick={() => onChange(path, [...value, starters[key] ?? {}])} type="button"><Plus aria-hidden="true" size={15} />Add {section === "faq" ? "question" : "item"}</button>}
      {section === "faq" && <p className="text-xs leading-5 text-muted-foreground">Disable a question to hide it publicly without deleting it.</p>}
    </div>;
  }
  if (value && typeof value === "object") return <div className="grid gap-4 sm:grid-cols-2">{Object.entries(value as Record<string, unknown>).filter(([key]) => !(path[0] === "hero" && ["ctaEyebrow", "ctaHeading", "ctaDescription", "ctaButtonLabel", "ctaDestination"].includes(key))).map(([key, child]) => {
    const childPath = [...path, key];
    const fullWidth = typeof child === "object" && child !== null;
    return <div className={fullWidth ? "sm:col-span-2" : ""} key={key}>
      {fullWidth ? <fieldset className="rounded-xl border border-border bg-muted/20 p-4 sm:p-5"><legend className="px-1 text-sm font-semibold text-foreground">{labels(key)}</legend><ContentFields value={child} path={childPath} onChange={onChange} /></fieldset> : <label className="block text-sm font-semibold text-foreground">{labels(key)}
        {key === "destination" || key.endsWith("Destination") ? <BaseSelect className="mt-1.5 min-h-11 w-full rounded-xl border border-input bg-background px-3 text-sm text-foreground focus-visible:outline focus-visible:ring-2 focus-visible:ring-ring/30" value={String(child)} onValueChange={next => onChange(childPath, next)} options={destinations.map(d => ({ value: d, label: d }))} />
          : key === "enabled" ? <span className="mt-2 flex min-h-11 items-center gap-3 rounded-xl border border-border bg-background px-3"><input className="size-4 accent-primary" checked={Boolean(child)} onChange={e => onChange(childPath, e.target.checked)} type="checkbox" /><span className="text-sm font-normal text-muted-foreground">{child ? "Enabled and visible publicly" : "Disabled and hidden publicly"}</span></span>
            : textAreaKeys.has(key) || String(child).length > 90 ? <textarea className="mt-1.5 min-h-28 w-full resize-y rounded-xl border border-input bg-background px-3 py-2.5 text-sm font-normal leading-6 text-foreground shadow-sm outline-none transition placeholder:text-muted-foreground focus:border-ring focus:ring-2 focus:ring-ring/30" maxLength={1200} value={String(child)} onChange={e => onChange(childPath, e.target.value)} />
              : <input className="mt-1.5 min-h-11 w-full rounded-xl border border-input bg-background px-3 text-sm font-normal text-foreground shadow-sm outline-none transition placeholder:text-muted-foreground focus:border-ring focus:ring-2 focus:ring-ring/30" maxLength={500} type={key === "email" ? "email" : key === "phone" || key === "whatsapp" ? "tel" : key.toLowerCase().includes("url") || ["facebook", "instagram", "telegram", "linkedin"].includes(key) ? "url" : "text"} value={String(child)} onChange={e => onChange(childPath, e.target.value)} />}
      </label>}
    </div>;
  })}</div>;
  return null;
}