import type { CafeWebsiteContentV3 } from "@habesha/contracts";
import { ArrowDown, ArrowUp, Eye, EyeOff, Trash2 } from "lucide-react";
import type { ReactNode } from "react";
import { moveArrayItem } from "./websiteBuilderModel";

const field = "mt-1 w-full editor-field-control rounded-lg border border-input bg-background px-3 py-2.5 text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring";
function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) { return <label className="block text-sm font-medium">{label}{children}{hint && <span className="mt-1 block text-xs font-normal text-muted-foreground">{hint}</span>}</label>; }

export function PageEditorPanel({ content, selectedId, focusedSectionId, onChange, onDelete, onSectionRemoved }: { content: CafeWebsiteContentV3; selectedId: string; focusedSectionId?: string; onChange: (change: (draft: CafeWebsiteContentV3) => void) => void; onDelete: (id: string) => void; onSectionRemoved: (id: string) => void }) {
  const page = content.pages.find((entry) => entry.id === selectedId) ?? content.pages[0]!;
  const editableSections = page.id === "home" ? [] : page.sections.filter((section) => !focusedSectionId || section.id === focusedSectionId);
  const moveHomeSection = (sectionId: string, direction: -1 | 1) => {
    const index = content.presentation.sections.findIndex((section) => section.id === sectionId);
    if (index < 0) return;
    onChange((draft) => { draft.presentation.sections = moveArrayItem(draft.presentation.sections, index, index + direction); });
  };
  const setHomeSectionVisibility = (sectionId: string, visible: boolean) => onChange((draft) => {
    const section = draft.presentation.sections.find((entry) => entry.id === sectionId);
    if (!section) return;
    section.visible = visible;
    const legacyField = ({ home: "hero", menu: "menu", about: "about", gallery: "gallery", contact: "contact" } as const)[section.type as "home" | "menu" | "about" | "gallery" | "contact"];
    if (legacyField) draft.presentation.visibleSections[legacyField] = visible;
  });
  const removeHomeSection = (sectionId: string) => {
    const section = content.presentation.sections.find((entry) => entry.id === sectionId);
    if (!section || section.type === "home" || !window.confirm("Remove " + section.title + " from Home? Its saved content is retained in the draft.")) return;
    onChange((draft) => {
      draft.presentation.sections = draft.presentation.sections.filter((entry) => entry.id !== sectionId);
      if (section.type === "menu") draft.presentation.visibleSections.menu = false;
      if (section.type === "about") draft.presentation.visibleSections.about = false;
      if (section.type === "gallery") draft.presentation.visibleSections.gallery = false;
      if (section.type === "contact") draft.presentation.visibleSections.contact = false;
    });
    if (focusedSectionId === sectionId) onSectionRemoved(sectionId);
  };
  return <section className="space-y-5">
    <p className="text-sm text-muted-foreground">Pages have their own URL. Sections remain anchored inside their parent page.</p>
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label="Page title"><input className={field} maxLength={120} value={page.title} onChange={(event) => onChange((draft) => { const target = draft.pages.find((entry) => entry.id === page.id); if (target) target.title = event.target.value; })} /></Field>
      <Field label="Navigation label"><input className={field} maxLength={50} value={page.navLabel} onChange={(event) => onChange((draft) => { const target = draft.pages.find((entry) => entry.id === page.id); if (target) target.navLabel = event.target.value; for (const nav of draft.navigation.filter((entry) => entry.pageId === page.id && entry.destinationType === "page")) nav.label = event.target.value; })} /></Field>
      {page.id !== "home" && <Field label="URL slug" hint="Changing a slug changes the public URL. Links to the old path will stop working."><input className={field} value={page.slug} onChange={(event) => onChange((draft) => { const target = draft.pages.find((entry) => entry.id === page.id); if (target) target.slug = event.target.value.toLowerCase().replace(/[^a-z0-9-]/gu, ""); })} /></Field>}
      <div className="flex flex-wrap gap-4 pt-6 text-sm"><label className="flex items-center gap-2"><input type="checkbox" checked={page.visibleInNavigation} onChange={(event) => onChange((draft) => { const target = draft.pages.find((entry) => entry.id === page.id); if (target) target.visibleInNavigation = event.target.checked; for (const nav of draft.navigation.filter((entry) => entry.pageId === page.id && entry.destinationType === "page")) nav.visible = event.target.checked; })} />Show in navigation</label><label className="flex items-center gap-2"><input type="checkbox" checked={page.publiclyAccessible} onChange={(event) => onChange((draft) => { const target = draft.pages.find((entry) => entry.id === page.id); if (target) target.publiclyAccessible = event.target.checked; })} />Accessible by URL</label></div>
    </div>
    {page.id === "home" && <section className="space-y-3 border-t pt-4">
      <div><h3 className="font-semibold">Sections on Home</h3><p className="text-xs text-muted-foreground">Choose a section in Content to edit it. Reorder sections or control which ones visitors can see here.</p></div>
      {content.presentation.sections.map((section, index) => <div className="flex min-h-11 items-center gap-2 rounded-lg border px-3 py-2" key={section.id}>
        <span className="min-w-0 flex-1 truncate text-sm font-medium">{section.type === "home" ? "Hero" : section.type === "menu" ? "Menu" : section.navLabel || section.title}</span>
        <button aria-label={"Move " + section.navLabel + " up"} className="rounded p-1.5 hover:bg-muted disabled:opacity-40" disabled={index === 0} onClick={() => moveHomeSection(section.id, -1)} type="button"><ArrowUp size={14} /></button>
        <button aria-label={"Move " + section.navLabel + " down"} className="rounded p-1.5 hover:bg-muted disabled:opacity-40" disabled={index === content.presentation.sections.length - 1} onClick={() => moveHomeSection(section.id, 1)} type="button"><ArrowDown size={14} /></button>
        <button aria-label={(section.visible ? "Hide " : "Show ") + section.navLabel} className="rounded p-1.5 hover:bg-muted" onClick={() => setHomeSectionVisibility(section.id, !section.visible)} title={section.visible ? "Hide on public website" : "Show on public website"} type="button">{section.visible ? <Eye size={14} /> : <EyeOff size={14} />}</button>
        {section.type !== "home" && <button aria-label={"Remove " + section.navLabel + " section"} className="rounded p-1.5 text-destructive hover:bg-muted" onClick={() => removeHomeSection(section.id)} type="button"><Trash2 size={14} /></button>}
      </div>)}
    </section>}
    {page.id !== "home" && <div className="flex items-center justify-between border-t pt-4"><div><h3 className="font-semibold">{focusedSectionId ? `Section on ${page.title}` : `Sections on ${page.title}`}</h3><p className="text-xs text-muted-foreground">Section anchors stay stable when headings change.</p></div></div>}
    {editableSections.map((section, index) => <article className="space-y-3 rounded-lg border p-3" key={section.id}><div className="flex items-center gap-2"><span className="text-xs text-muted-foreground">{section.title}</span><button aria-label="Move section up" disabled={index === 0} className="ml-auto rounded border p-1" onClick={() => onChange((draft) => { const target = draft.pages.find((entry) => entry.id === page.id); if (target) target.sections = moveArrayItem(target.sections, page.sections.findIndex((entry) => entry.id === section.id), page.sections.findIndex((entry) => entry.id === section.id) - 1); })} type="button"><ArrowUp size={14} /></button><button aria-label="Move section down" disabled={index === editableSections.length - 1} className="rounded border p-1" onClick={() => onChange((draft) => { const target = draft.pages.find((entry) => entry.id === page.id); if (target) { const from = target.sections.findIndex((entry) => entry.id === section.id); target.sections = moveArrayItem(target.sections, from, from + 1); } })} type="button"><ArrowDown size={14} /></button><button aria-label={`Remove section ${section.title}`} className="text-destructive" onClick={() => { if (window.confirm(`Remove section “${section.title}”?`)) { onChange((draft) => { const target = draft.pages.find((entry) => entry.id === page.id); if (target) target.sections = target.sections.filter((entry) => entry.id !== section.id); draft.navigation = draft.navigation.filter((entry) => entry.pageId !== page.id || entry.sectionId !== section.id); }); onSectionRemoved(section.id); } }} type="button"><Trash2 size={14} /></button></div>
      <Field label="Section heading"><input className={field} value={section.title} onChange={(event) => onChange((draft) => { const target = draft.pages.find((entry) => entry.id === page.id)?.sections.find((entry) => entry.id === section.id); if (target) target.title = event.target.value; })} /></Field>
      <Field label="Navigation label"><input className={field} value={content.navigation.find((item) => item.sectionId === section.id)?.label ?? section.title} onChange={(event) => onChange((draft) => { for (const nav of draft.navigation.filter((item) => item.pageId === page.id && item.sectionId === section.id)) nav.label = event.target.value; })} /></Field>
      <Field label="Section content"><textarea className={field} rows={5} maxLength={8000} value={section.body} onChange={(event) => onChange((draft) => { const target = draft.pages.find((entry) => entry.id === page.id)?.sections.find((entry) => entry.id === section.id); if (target) target.body = event.target.value; })} /></Field>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={section.visible} onChange={(event) => onChange((draft) => { const target = draft.pages.find((entry) => entry.id === page.id)?.sections.find((entry) => entry.id === section.id); if (target) target.visible = event.target.checked; for (const nav of draft.navigation.filter((item) => item.pageId === page.id && item.sectionId === section.id)) nav.visible = event.target.checked; })} />Show this section publicly</label>
    </article>)}
    {page.id !== "home" && <button className="text-sm text-destructive underline" onClick={() => onDelete(page.id)} type="button">Delete this page</button>}
  </section>;
}
