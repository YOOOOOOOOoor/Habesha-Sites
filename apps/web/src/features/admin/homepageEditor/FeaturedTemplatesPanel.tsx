import { useMemo, useState } from "react";
import { AlertTriangle, ArrowDown, ArrowUp, ChevronDown, ChevronUp, EyeOff, Plus, Search, Trash2 } from "lucide-react";
import { HOMEPAGE_FEATURED_TEMPLATE_LIMIT, HOMEPAGE_FEATURED_TEMPLATE_WARNING, type CatalogTemplate, type HomepageFeaturedTemplate } from "@habesha/contracts";
import { controlClassName } from "@/components/ui/field";
import { templateScreenshot } from "@/features/marketing/home/homeAssets";
import { TEMPLATE_CATEGORY_LABELS } from "@/features/marketing/home/homeUi";
import { templateCardImage } from "@/templates/templateCardImages";
import { Group, HeadingFields, IconButton, ImageField, TextField, useEditor } from "./editorFields";
import { moveItem } from "./editorModel";

/** The picture a featured card shows: its own card image, else the template's screenshot or card image. */
function cardThumb(item: HomepageFeaturedTemplate | undefined, template: CatalogTemplate | undefined) {
  if (item?.cardImage) return item.cardImage.src;
  if (!template) return undefined;
  return templateScreenshot(template.id, "desktop")?.src ?? templateCardImage(template)?.src;
}
function Thumb({ src, label }: { src: string | undefined; label: string }) {
  return <span className="relative block h-12 w-18 shrink-0 overflow-hidden rounded-[6px] border border-border bg-muted">
    {src ? <img alt="" className="size-full object-cover object-top" loading="lazy" src={src} /> : <span aria-hidden="true" className="grid size-full place-items-center text-xs font-bold text-muted-foreground">{label.slice(0, 2)}</span>}
  </span>;
}

/** A small copy of the homepage carousel card, so a change can be checked before looking at the preview. */
function CardPreview({ item, template }: { item: HomepageFeaturedTemplate; template: CatalogTemplate }) {
  const label = item.label || template.displayName;
  const category = TEMPLATE_CATEGORY_LABELS[template.category];
  const src = cardThumb(item, template);
  return <figure className="w-full max-w-72 self-center overflow-hidden rounded-control border border-border bg-[#141414] text-white" aria-label={`Card preview: ${label}`}>
    <div className="flex items-center gap-1 border-b border-white/10 px-2 py-1.5"><i className="size-1.5 rounded-full bg-white/30" /><i className="size-1.5 rounded-full bg-white/30" /><i className="size-1.5 rounded-full bg-white/30" /><span className="ml-2 truncate text-[10px] text-white/60">{label} · preview</span></div>
    <div className="aspect-[16/10] overflow-hidden bg-black/40">{src ? <img alt="" className="size-full object-cover object-top" src={src} /> : <span className="grid size-full place-items-center text-xs text-white/50">Live preview</span>}</div>
    <figcaption className="px-3 py-2"><p className="truncate text-sm font-semibold">{label}</p><p className="truncate text-xs text-white/60">{item.description ? `${category} · ${item.description}` : category}</p></figcaption>
  </figure>;
}

export function FeaturedTemplatesPanel({ publicTemplates, libraryFeatured, loading, error }: { publicTemplates: CatalogTemplate[]; libraryFeatured: CatalogTemplate[] | undefined; loading: boolean; error: string }) {
  const { content, update } = useEditor();
  const [open, setOpen] = useState<string>();
  const [query, setQuery] = useState("");
  const byId = useMemo(() => new Map(publicTemplates.map((template) => [template.id, template])), [publicTemplates]);
  /** Content saved before the editor names no templates; it shows the Template Library's Featured marks until edited here. */
  const inherited = content.featuredTemplates === undefined;
  const list: HomepageFeaturedTemplate[] = content.featuredTemplates ?? (libraryFeatured ?? []).map((template) => ({ templateId: template.id }));
  const set = (next: HomepageFeaturedTemplate[]) => update(["featuredTemplates"], next);
  const featuredIds = new Set(list.map((item) => item.templateId));
  const others = publicTemplates.filter((template) => !featuredIds.has(template.id))
    .filter((template) => !query.trim() || `${template.displayName} ${TEMPLATE_CATEGORY_LABELS[template.category]}`.toLowerCase().includes(query.trim().toLowerCase()));
  const hiddenCount = list.filter((item) => !byId.has(item.templateId)).length;

  return <>
    <Group title="Section text"><HeadingFields base={["examples"]} /></Group>
    <Group description="The carousel shows these templates in this order. Featuring a template never changes its visibility, and removing it here does not hide or delete it." title={<>On the homepage <span className="ml-1 rounded-md bg-muted px-1.5 py-0.5 text-xs tabular-nums text-muted-foreground">{list.length}</span></>}>
      {inherited && list.length > 0 && <p className="rounded-control border border-info/30 bg-info-soft px-3 py-2 text-xs leading-5 text-foreground">These are the templates the homepage features today. Changes made here are saved with the homepage draft.</p>}
      {loading && <p className="text-sm text-muted-foreground" role="status">Loading templates…</p>}
      {error && <p className="rounded-control border border-danger/30 bg-danger-soft px-3 py-2 text-xs text-danger" role="alert">{error}</p>}
      {list.length > HOMEPAGE_FEATURED_TEMPLATE_WARNING && <p className="flex gap-2 rounded-control border border-warning/30 bg-warning-soft px-3 py-2 text-xs leading-5 text-foreground"><AlertTriangle aria-hidden="true" className="mt-0.5 shrink-0 text-warning" size={14} />{list.length} templates make a long carousel. Consider featuring {HOMEPAGE_FEATURED_TEMPLATE_WARNING} or fewer.</p>}
      {hiddenCount > 0 && <p className="flex gap-2 rounded-control border border-warning/30 bg-warning-soft px-3 py-2 text-xs leading-5 text-foreground"><EyeOff aria-hidden="true" className="mt-0.5 shrink-0 text-warning" size={14} />{hiddenCount === 1 ? "One featured template is" : `${hiddenCount} featured templates are`} hidden or archived. Visitors never see {hiddenCount === 1 ? "it" : "them"}; show {hiddenCount === 1 ? "it" : "them"} on the Templates page or remove {hiddenCount === 1 ? "it" : "them"} here.</p>}
      {!loading && list.length === 0 && <p className="rounded-control border border-dashed border-border px-3 py-4 text-center text-sm text-muted-foreground">No templates featured. Add at least one below, or hide this section.</p>}
      <ol className="flex flex-col gap-2">{list.map((item, index) => {
        const template = byId.get(item.templateId);
        const name = item.label || template?.displayName || item.templateId;
        const expanded = open === item.templateId;
        return <li className="rounded-control border border-border bg-card" key={item.templateId}>
          <div className="flex items-center gap-2.5 px-2.5 py-2">
            <span className="w-5 shrink-0 text-center text-xs font-semibold tabular-nums text-muted-foreground">{index + 1}</span>
            <Thumb label={name} src={cardThumb(item, template)} />
            <div className="min-w-0 grow">
              <p className="truncate text-sm font-semibold text-foreground">{name}</p>
              <p className="truncate text-xs text-muted-foreground">{template ? TEMPLATE_CATEGORY_LABELS[template.category] : <span className="inline-flex items-center gap-1 font-medium text-warning"><EyeOff size={12} />Hidden · not shown publicly</span>}</p>
            </div>
            <IconButton disabled={index === 0} icon={<ArrowUp size={15} />} label={`Move ${name} up`} onClick={() => set(moveItem(list, index, index - 1))} />
            <IconButton disabled={index === list.length - 1} icon={<ArrowDown size={15} />} label={`Move ${name} down`} onClick={() => set(moveItem(list, index, index + 1))} />
            {template && <IconButton icon={expanded ? <ChevronUp size={15} /> : <ChevronDown size={15} />} label={expanded ? `Close ${name}` : `Edit ${name}`} onClick={() => { if (inherited) set(list); setOpen(expanded ? undefined : item.templateId); }} />}
            <IconButton icon={<Trash2 size={15} />} label={`Remove ${name} from the homepage`} onClick={() => set(list.filter((_, i) => i !== index))} tone="danger" />
          </div>
          {expanded && template && content.featuredTemplates && <div className="flex flex-col gap-4 border-t border-border p-3">
            <div className="flex min-w-0 flex-col gap-3.5">
              <TextField hint={`Empty uses “${template.displayName}”.`} label="Display name" max={60} path={["featuredTemplates", index, "label"]} placeholder={template.displayName} />
              <TextField hint={`Shown after “${TEMPLATE_CATEGORY_LABELS[template.category]} ·”. Optional.`} label="Short description" max={120} path={["featuredTemplates", index, "description"]} />
              <ImageField hint="Optional. Without one, the card scrolls through the template's screenshot." label="Card image" optional path={["featuredTemplates", index, "cardImage"]} />
            </div>
            <CardPreview item={item} template={template} />
          </div>}
        </li>;
      })}</ol>
    </Group>
    <Group description="Visible templates from the Template Library. Hidden and archived templates are not listed." title="Add templates">
      <label className="relative block"><span className="sr-only">Search templates</span><Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" size={15} /><input className={`${controlClassName} min-h-10 pl-9`} onChange={(event) => setQuery(event.target.value)} placeholder="Search by name or category" type="search" value={query} /></label>
      {others.length ? <ul className="flex flex-col gap-1.5">{others.map((template) => <li className="flex items-center gap-2.5 rounded-control border border-border px-2.5 py-2" key={template.id}>
        <Thumb label={template.displayName} src={cardThumb(undefined, template)} />
        <div className="min-w-0 grow"><p className="truncate text-sm font-semibold text-foreground">{template.displayName}</p><p className="truncate text-xs text-muted-foreground">{TEMPLATE_CATEGORY_LABELS[template.category]}</p></div>
        <button className="inline-flex shrink-0 items-center gap-1 rounded-control border border-border px-2.5 py-1.5 text-xs font-semibold text-foreground hover:bg-muted disabled:opacity-40" disabled={list.length >= HOMEPAGE_FEATURED_TEMPLATE_LIMIT} onClick={() => set([...list, { templateId: template.id }])} type="button"><Plus size={13} />Feature</button>
      </li>)}</ul> : <p className="text-sm text-muted-foreground">{query ? `No templates match “${query}”.` : loading ? "" : "Every visible template is featured."}</p>}
    </Group>
  </>;
}
