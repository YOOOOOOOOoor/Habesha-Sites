import { useId, useMemo, useState } from "react";
import { Check, EyeOff, Monitor, Search, Smartphone } from "lucide-react";
import type { CatalogTemplate, HomepageTemplateRef } from "@habesha/contracts";
import { controlClassName } from "@/components/ui/field";
import { templateScreenshot, type TemplateScreenshot } from "@/features/marketing/home/homeAssets";
import { TEMPLATE_CATEGORY_LABELS } from "@/features/marketing/home/homeUi";
import { getAt, type Path } from "./editorModel";
import { useEditor } from "./editorFields";
import { Modal } from "./ImageLibrary";

export type ScreenshotKind = "desktop" | "mobile";

const KIND_TEXT: Record<ScreenshotKind, { noun: string; missing: string }> = {
  desktop: { noun: "desktop screenshot", missing: "No desktop screenshot yet, so it cannot fill a browser frame." },
  mobile: { noun: "mobile screenshot", missing: "No mobile screenshot yet, so it cannot fill the phone frame." },
};

/** A screenshot thumbnail at a fixed shape: a browser window for desktop, a phone for mobile. */
function ShotThumb({ shot, kind, size = "card" }: { shot: TemplateScreenshot | undefined; kind: ScreenshotKind; size?: "card" | "field" }) {
  const shape = kind === "mobile"
    ? size === "field" ? "h-24 w-[3.25rem] rounded-[10px]" : "aspect-[9/16] w-full rounded-[14px]"
    : size === "field" ? "h-[4.5rem] w-28 rounded-[8px]" : "aspect-[4/3] w-full rounded-[8px]";
  return <span className={`relative block shrink-0 overflow-hidden border border-border bg-muted ${shape}`}>
    {kind === "desktop" && <span aria-hidden="true" className="absolute inset-x-0 top-0 z-10 flex h-3 items-center gap-0.5 border-b border-black/10 bg-white/85 px-1.5"><i className="size-1 rounded-full bg-black/25" /><i className="size-1 rounded-full bg-black/25" /><i className="size-1 rounded-full bg-black/25" /></span>}
    {shot
      ? <img alt="" className={`size-full object-cover object-top ${kind === "desktop" ? "pt-3" : ""}`} decoding="async" loading="lazy" src={shot.src} />
      : <span className="grid size-full place-items-center px-2 text-center text-[11px] leading-4 text-muted-foreground">No screenshot</span>}
  </span>;
}

/** A gallery of every visible template, for choosing what one showcase frame shows. Templates without the needed screenshot are listed apart and cannot be chosen. */
export function TemplatePickerDialog({ title, kind, templates, selectedId, onChoose, onClose }: {
  title: string;
  kind: ScreenshotKind;
  templates: CatalogTemplate[];
  selectedId: string | undefined;
  onChoose(templateId: string): void;
  onClose(): void;
}) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<string>("all");
  const categories = useMemo(() => [...new Set(templates.map((template) => template.category))], [templates]);
  const matches = templates.filter((template) => (category === "all" || template.category === category)
    && (!query.trim() || `${template.displayName} ${TEMPLATE_CATEGORY_LABELS[template.category] ?? ""}`.toLowerCase().includes(query.trim().toLowerCase())));
  const eligible = matches.filter((template) => templateScreenshot(template.id, kind));
  const unavailable = matches.filter((template) => !templateScreenshot(template.id, kind));
  const grid = kind === "mobile" ? "grid-cols-3 sm:grid-cols-4 lg:grid-cols-5" : "grid-cols-2 sm:grid-cols-3";
  const chip = (active: boolean) => `rounded-full border px-3 py-1 text-xs font-semibold transition-colors ${active ? "border-foreground bg-foreground text-background" : "border-border text-muted-foreground hover:bg-muted hover:text-foreground"}`;

  return <Modal description={`Choose the template this frame shows. Each card is the template's latest ${KIND_TEXT[kind].noun}.`} onClose={onClose} title={title} wide>
    <div className="flex flex-col gap-4 p-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div aria-label="Filter by category" className="flex flex-wrap gap-1.5" role="group">
          <button aria-pressed={category === "all"} className={chip(category === "all")} onClick={() => setCategory("all")} type="button">All</button>
          {categories.map((value) => <button aria-pressed={category === value} className={chip(category === value)} key={value} onClick={() => setCategory(value)} type="button">{TEMPLATE_CATEGORY_LABELS[value] ?? value}</button>)}
        </div>
        <label className="relative block sm:w-56"><span className="sr-only">Search templates</span><Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" size={15} /><input className={`${controlClassName} min-h-9 pl-9`} onChange={(event) => setQuery(event.target.value)} placeholder="Search templates" type="search" value={query} /></label>
      </div>

      {eligible.length ? <ul className={`grid gap-3 ${grid}`}>{eligible.map((template) => {
        const selected = template.id === selectedId;
        const categoryLabel = TEMPLATE_CATEGORY_LABELS[template.category] ?? template.category;
        return <li key={template.id}>
          <button aria-label={`${template.displayName}, ${categoryLabel}${selected ? ", selected" : ""}`} aria-pressed={selected} className={`group flex w-full flex-col gap-2 rounded-card border p-2 text-left transition-[border-color,box-shadow,transform] duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${selected ? "border-foreground bg-muted/60 ring-2 ring-foreground ring-offset-2 ring-offset-card" : "border-border bg-card hover:-translate-y-0.5 hover:border-foreground/40 hover:shadow-md"}`} onClick={() => onChoose(template.id)} type="button">
            <span className="relative block">
              <ShotThumb kind={kind} shot={templateScreenshot(template.id, kind)} />
              {selected && <span className="absolute right-1.5 top-4 z-20 inline-flex items-center gap-1 rounded-full bg-foreground px-2 py-0.5 text-[11px] font-semibold text-background shadow"><Check aria-hidden="true" size={12} strokeWidth={3} />Selected</span>}
            </span>
            <span className="min-w-0 px-0.5"><span className="block truncate text-sm font-semibold text-foreground">{template.displayName}</span><span className="block truncate text-xs text-muted-foreground">{categoryLabel}</span></span>
          </button>
        </li>;
      })}</ul> : <p className="rounded-control border border-dashed border-border px-3 py-6 text-center text-sm text-muted-foreground">{query || category !== "all" ? "No templates with a screenshot match this filter." : `No visible template has a ${KIND_TEXT[kind].noun} yet.`}</p>}

      {unavailable.length > 0 && <section aria-label="Unavailable templates" className="flex flex-col gap-2 border-t border-border pt-4">
        <h3 className="text-xs font-semibold uppercase tracking-[0.08em] text-muted-foreground">Not available for this frame</h3>
        <ul className="flex flex-col gap-1.5">{unavailable.map((template) => <li className="flex items-center gap-2.5 rounded-control border border-dashed border-border px-3 py-2 text-sm" key={template.id}>
          {kind === "mobile" ? <Smartphone aria-hidden="true" className="shrink-0 text-muted-foreground" size={15} /> : <Monitor aria-hidden="true" className="shrink-0 text-muted-foreground" size={15} />}
          <span className="min-w-0"><span className="font-semibold text-foreground">{template.displayName}</span> <span className="text-muted-foreground">· {TEMPLATE_CATEGORY_LABELS[template.category] ?? template.category}</span><span className="block text-xs text-muted-foreground">{KIND_TEXT[kind].missing}</span></span>
        </li>)}</ul>
      </section>}
    </div>
  </Modal>;
}

/** One showcase frame: the chosen template as an image-led card, a button that opens the gallery, and the frame's accessibility text. */
export function ShowcaseFrameField({ label, path, kind, templates }: { label: string; path: Path; kind: ScreenshotKind; templates: CatalogTemplate[] }) {
  const { content, update } = useEditor();
  const [open, setOpen] = useState(false);
  const altId = useId();
  const ref = getAt(content, path) as HomepageTemplateRef;
  const template = templates.find((item) => item.id === ref.templateId);
  const shot = templateScreenshot(ref.templateId, kind);
  const usable = Boolean(template && shot);
  const name = template?.displayName ?? ref.templateId;

  return <div className="flex flex-col gap-2.5">
    <p className="text-sm font-medium text-foreground">{label}</p>
    <button className="group flex items-center gap-3 rounded-card border border-border bg-card p-2 pr-3 text-left transition-colors hover:border-foreground/30 hover:bg-muted/50 focus-visible:outline-2 focus-visible:outline-ring" onClick={() => setOpen(true)} type="button">
      <ShotThumb kind={kind} shot={shot} size="field" />
      <span className="min-w-0 grow">
        <span className="block truncate text-sm font-semibold text-foreground">{name}</span>
        <span className="block truncate text-xs text-muted-foreground">{template ? TEMPLATE_CATEGORY_LABELS[template.category] ?? template.category : "Not visible"}</span>
        {!usable && <span className="mt-1 flex items-start gap-1 text-xs font-medium leading-4 text-warning"><EyeOff aria-hidden="true" className="mt-px shrink-0" size={12} />{template ? KIND_TEXT[kind].missing : "Hidden or archived. Visitors see the default template here instead."}</span>}
      </span>
      <span className="shrink-0 rounded-control border border-border bg-card px-2.5 py-1 text-xs font-semibold text-foreground group-hover:bg-background">Change</span>
    </button>
    <label className="flex items-center gap-2 text-xs text-foreground"><input checked={ref.decorative} className="size-4 accent-[var(--color-primary)]" onChange={(event) => update(path, { ...ref, decorative: event.target.checked })} type="checkbox" />Decorative (screen readers skip it)</label>
    {!ref.decorative && <div className="flex flex-col gap-1">
      <label className="text-xs font-medium text-foreground" htmlFor={altId}>Alt text</label>
      <input className={`${controlClassName} min-h-9`} id={altId} maxLength={200} onChange={(event) => update(path, { ...ref, alt: event.target.value })} placeholder={`For example: The ${name} template's home page`} value={ref.alt} />
    </div>}
    {open && <TemplatePickerDialog kind={kind} onChoose={(templateId) => { if (templateId !== ref.templateId) update(path, { ...ref, templateId }); setOpen(false); }} onClose={() => setOpen(false)} selectedId={ref.templateId} templates={templates} title={`${label} · choose a template`} />}
  </div>;
}
