import { Plus } from "lucide-react";
import { HomepageCategoryBandIconSchema, type CatalogTemplate } from "@habesha/contracts";
import { DestinationField, Grid2, Group, HeadingFields, ImageField, ListItem, SelectField, Switch, SwitchField, TextField, useEditor } from "./editorFields";
import { moveItem, type Path } from "./editorModel";
import { ShowcaseFrameField } from "./ShowcaseTemplatePicker";

const addButtonClass = "inline-flex items-center gap-1.5 self-start rounded-control border border-dashed border-border px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-muted disabled:pointer-events-none disabled:opacity-40";

function useList<T>(path: Path) {
  const { content, update } = useEditor();
  const list = (path.reduce<unknown>((value, key) => (value as Record<string | number, unknown>)?.[key], content) ?? []) as T[];
  return {
    list,
    set: (next: T[]) => update(path, next),
    move: (from: number, to: number) => update(path, moveItem(list, from, to)),
    remove: (index: number) => update(path, list.filter((_, i) => i !== index)),
  };
}
const uniqueId = (base: string, taken: readonly { id: string }[]) => {
  const slug = base.toLowerCase().replace(/[^a-z0-9]+/gu, "-").replace(/^-|-$/gu, "").slice(0, 40) || "item";
  let id = slug, n = 2;
  while (taken.some((item) => item.id === id)) id = `${slug}-${n++}`;
  return id;
};

/* ---------- Hero ---------- */

export function HeroForm({ templates }: { templates: CatalogTemplate[] }) {
  const facts = useList<string>(["hero", "facts"]);
  return <>
    <Group title="Text">
      <HeadingFields base={["hero"]} headingLabel="Headline" />
      <TextField area label="Supporting text" max={500} path={["hero", "description"]} rows={4} />
    </Group>
    <Group title="Buttons">
      <Grid2><TextField label="Primary button" max={80} path={["hero", "primaryLabel"]} /><DestinationField label="Goes to" path={["hero", "primaryDestination"]} /></Grid2>
      <Grid2><TextField label="Secondary button" max={80} path={["hero", "secondaryLabel"]} /><DestinationField label="Goes to" path={["hero", "secondaryDestination"]} /></Grid2>
    </Group>
    <Group description="Short reassurances under the buttons (up to 4)." title="Facts">
      <ul className="flex flex-col gap-2">{facts.list.map((_, index) => <ListItem count={facts.list.length} index={index} key={index} onMove={facts.move} onRemove={() => facts.remove(index)} removeLabel={`Remove fact ${index + 1}`} title={`Fact ${index + 1}`}><TextField label="Text" max={60} path={["hero", "facts", index]} /></ListItem>)}</ul>
      <button className={addButtonClass} disabled={facts.list.length >= 4} onClick={() => facts.set([...facts.list, "New fact"])} type="button"><Plus size={14} />Add fact</button>
    </Group>
    <Group description="Each frame scrolls through a template's full-page screenshot: desktop for the browsers, mobile for the phone. Hidden templates are never shown; the default template appears instead." title="Showcase">
      <ShowcaseFrameField kind="desktop" label="Back browser" path={["hero", "showcase", "back"]} templates={templates} />
      <ShowcaseFrameField kind="desktop" label="Front browser" path={["hero", "showcase", "front"]} templates={templates} />
      <ShowcaseFrameField kind="mobile" label="Phone" path={["hero", "showcase", "phone"]} templates={templates} />
    </Group>
    <Group title="Menu card">
      <SwitchField hint="The floating “Menu item added” card on the showcase." label="Show the menu card" path={["hero", "menuCard", "visible"]} />
      <Grid2><TextField label="Label" max={60} path={["hero", "menuCard", "label"]} /><TextField label="Title" max={80} path={["hero", "menuCard", "title"]} /></Grid2>
      <ImageField label="Photo" path={["hero", "menuCard", "image"]} />
    </Group>
  </>;
}

/* ---------- Category band ---------- */

const ICON_LABELS: Record<string, string> = { coffee: "Coffee", utensils: "Utensils", user: "Person", "shopping-bag": "Shopping bag", "monitor-smartphone": "Devices", banknote: "Banknote", store: "Store", sparkles: "Sparkles", camera: "Camera", briefcase: "Briefcase", sofa: "Sofa", "map-pin": "Map pin" };
export function CategoriesForm() {
  const items = useList<{ id: string; label: string; icon: string; visible: boolean }>(["categoryBand", "items"]);
  const { update } = useEditor();
  return <Group description="Between 1 and 12 items. Switch an item off to hide it." title={`Items (${items.list.length})`}>
    <ul className="flex flex-col gap-2">{items.list.map((item, index) => <ListItem aside={<Switch checked={item.visible} label={`Show ${item.label}`} onChange={(next) => update(["categoryBand", "items", index, "visible"], next)} size="sm" />} count={items.list.length} index={index} key={item.id} onMove={items.move} onRemove={items.list.length > 1 ? () => items.remove(index) : undefined} removeLabel={`Remove ${item.label}`} title={item.label || "Untitled"}>
      <Grid2><TextField label="Label" max={60} path={["categoryBand", "items", index, "label"]} /><SelectField label="Icon" options={HomepageCategoryBandIconSchema.options.map((icon) => ({ value: icon, label: ICON_LABELS[icon] ?? icon }))} path={["categoryBand", "items", index, "icon"]} /></Grid2>
    </ListItem>)}</ul>
    <button className={addButtonClass} disabled={items.list.length >= 12} onClick={() => items.set([...items.list, { id: uniqueId("new item", items.list), label: "New item", icon: "store", visible: true }])} type="button"><Plus size={14} />Add item</button>
  </Group>;
}

/* ---------- How it works ---------- */

export function StepsForm({ templates }: { templates: CatalogTemplate[] }) {
  const { content } = useEditor();
  return <>
    <Group title="Text">
      <HeadingFields base={["steps"]} />
      <TextField area label="Description" max={500} path={["steps", "description"]} />
    </Group>
    <Group title="Steps">
      <ul className="flex flex-col gap-2">{content.steps.items.map((item, index) => <ListItem count={4} index={index} key={index} title={`Step ${item.number || index + 1} · ${item.title}`}>
        <Grid2><TextField label="Number" max={8} path={["steps", "items", index, "number"]} /><TextField label="Availability" max={80} path={["steps", "items", index, "availability"]} /></Grid2>
        <TextField label="Title" max={100} path={["steps", "items", index, "title"]} />
        <TextField area label="Description" max={400} path={["steps", "items", index, "description"]} rows={2} />
      </ListItem>)}</ul>
    </Group>
    <Group description="The sample business the animation walks through." title="Sample business">
      <Grid2><TextField label="Name" max={60} path={["steps", "demo", "business", "name"]} /><TextField hint="Shown as /site/…" label="Address slug" max={60} path={["steps", "demo", "business", "slug"]} /></Grid2>
      <Grid2><TextField label="Category" max={60} path={["steps", "demo", "business", "category"]} /><TextField label="Location" max={80} path={["steps", "demo", "business", "location"]} /></Grid2>
      <Grid2><TextField label="Phone" max={40} path={["steps", "demo", "business", "phone"]} /><TextField label="Hours" max={80} path={["steps", "demo", "business", "hours"]} /></Grid2>
    </Group>
    <Group title="Step 1 · the draft">
      <Grid2><TextField label="Draft label" max={80} path={["steps", "demo", "step1", "draftUrl"]} /><TextField label="Missing hours note" max={80} path={["steps", "demo", "step1", "hoursMissing"]} /></Grid2>
      <TextField label="Photo placeholder" max={40} path={["steps", "demo", "step1", "photoPlaceholder"]} />
      <SwitchField hint="Show the photo as missing at first, then added." label="Photo starts missing" path={["steps", "demo", "step1", "photoMissing"]} />
      <ImageField label="Business photo" path={["steps", "demo", "step1", "photo"]} />
    </Group>
    <Group title="Step 3 · the website">
      <TextField area hint="Use a new line to break the title." label="Hero title" max={80} path={["steps", "demo", "step3", "heroTitle"]} rows={2} />
      <TextField label="Hero text" max={160} path={["steps", "demo", "step3", "heroText"]} />
      <TextField label="Button" max={40} path={["steps", "demo", "step3", "button"]} />
      <ul className="flex flex-col gap-2">{content.steps.demo.step3.dishes.map((dish, index) => <ListItem count={3} index={index} key={index} title={`Dish ${index + 1} · ${dish.name}`}>
        <Grid2><TextField label="Name" max={60} path={["steps", "demo", "step3", "dishes", index, "name"]} /><TextField label="Price" max={30} path={["steps", "demo", "step3", "dishes", index, "price"]} /></Grid2>
        <ImageField label="Photo" path={["steps", "demo", "step3", "dishes", index, "image"]} />
      </ListItem>)}</ul>
    </Group>
    <Group title="Step 4 · published">
      <ShowcaseFrameField kind="mobile" label="Phone template" path={["steps", "demo", "step4", "phone"]} templates={templates} />
      <TextField label="Badge" max={40} path={["steps", "demo", "step4", "badge"]} />
    </Group>
  </>;
}

/* ---------- Features ---------- */

export function FeaturesForm() {
  const { content } = useEditor();
  return <>
    <Group title="Text">
      <HeadingFields base={["features"]} />
      <TextField area label="Description" max={500} path={["features", "description"]} />
    </Group>
    <Group title="Feature tiles">
      <ul className="flex flex-col gap-2">{content.features.items.map((item, index) => <ListItem count={4} index={index} key={index} title={`${item.number || index + 1} · ${item.title}`}>
        <Grid2><TextField label="Number" max={8} path={["features", "items", index, "number"]} /><TextField label="Label" max={100} path={["features", "items", index, "title"]} /></Grid2>
        <TextField label="Heading" max={140} path={["features", "items", index, "heading"]} />
        <TextField area label="Description" max={400} path={["features", "items", index, "description"]} rows={2} />
      </ListItem>)}</ul>
    </Group>
    <Group title="Team tile">
      <SwitchField label="Show the team tile" path={["features", "extraItem", "visible"]} />
      <TextField label="Label" max={100} path={["features", "extraItem", "title"]} />
      <TextField label="Heading" max={140} path={["features", "extraItem", "heading"]} />
      <TextField area label="Description" max={400} path={["features", "extraItem", "description"]} rows={2} />
    </Group>
    <Group title="Photos">
      <ImageField label="Content tile · first photo" path={["features", "images", "contentRow1"]} />
      <ImageField label="Content tile · second photo" path={["features", "images", "contentRow2"]} />
      <ImageField label="Arch photo" path={["features", "images", "arch"]} />
    </Group>
  </>;
}

/* ---------- Pricing ---------- */

export function PricingForm() {
  return <Group description="Plans, prices and billing periods come from Subscriptions › Plans and are not edited here." title="Text">
    <HeadingFields base={["pricing"]} />
    <TextField area label="Description" max={500} path={["pricing", "description"]} />
    <TextField area label="Note under the plans" max={500} path={["pricing", "explanatoryText"]} />
  </Group>;
}

/* ---------- Trust ---------- */

export function TrustForm() {
  const { content } = useEditor();
  return <>
    <Group title="Text"><HeadingFields base={["trust"]} /></Group>
    <Group title="Photo"><ImageField label="Background photo" path={["trust", "image"]} /></Group>
    <Group title="Cards">
      <ul className="flex flex-col gap-2">{content.trust.cards.map((card, index) => <ListItem count={3} index={index} key={index} title={`Card ${index + 1} · ${card.title}`}>
        <TextField label="Title" max={100} path={["trust", "cards", index, "title"]} />
        <TextField area label="Text" max={300} path={["trust", "cards", index, "text"]} rows={2} />
      </ListItem>)}</ul>
    </Group>
  </>;
}

/* ---------- FAQ ---------- */

export function FaqForm() {
  const items = useList<{ id: string; question: string; answer: string; enabled: boolean }>(["faq", "items"]);
  const { update } = useEditor();
  return <>
    <Group title="Text">
      <HeadingFields base={["faq"]} />
      <TextField area label="Introduction" max={300} path={["faq", "intro"]} rows={2} />
    </Group>
    <Group description="Up to 30. Switch a question off to hide it without deleting it." title={`Questions (${items.list.length})`}>
      <ul className="flex flex-col gap-2">{items.list.map((item, index) => <ListItem aside={<Switch checked={item.enabled} label={`Show “${item.question}”`} onChange={(next) => update(["faq", "items", index, "enabled"], next)} size="sm" />} count={items.list.length} index={index} key={item.id} onMove={items.move} onRemove={() => items.remove(index)} removeLabel={`Delete “${item.question}”`} title={<span className={item.enabled ? "" : "text-muted-foreground line-through"}>{item.question || "Untitled question"}</span>}>
        <TextField label="Question" max={200} path={["faq", "items", index, "question"]} />
        <TextField area label="Answer" max={1000} path={["faq", "items", index, "answer"]} rows={3} />
      </ListItem>)}</ul>
      <button className={addButtonClass} disabled={items.list.length >= 30} onClick={() => items.set([...items.list, { id: uniqueId("question", items.list), question: "New question?", answer: "The answer.", enabled: true }])} type="button"><Plus size={14} />Add question</button>
    </Group>
  </>;
}

/* ---------- Contact ---------- */

export function ContactForm() {
  const links = useList<{ label: string; url: string }>(["contact", "otherLinks"]);
  return <>
    <Group title="Text">
      <TextField label="Heading" max={120} path={["contact", "heading"]} />
      <TextField area label="Description" max={400} path={["contact", "description"]} rows={2} />
    </Group>
    <Group description="Leave a field empty to leave it out. With every field empty, the section is not shown." title="Details">
      <Grid2><TextField label="Email" max={254} path={["contact", "email"]} placeholder="hello@example.com" /><TextField label="Phone" max={32} path={["contact", "phone"]} placeholder="+251 …" /></Grid2>
      <Grid2><TextField label="WhatsApp" max={32} path={["contact", "whatsapp"]} placeholder="+251 …" /><TextField label="Address" max={300} path={["contact", "address"]} /></Grid2>
    </Group>
    <Group description="Full HTTPS addresses." title="Social links">
      <Grid2><TextField label="Facebook" max={500} path={["contact", "facebook"]} placeholder="https://" /><TextField label="Instagram" max={500} path={["contact", "instagram"]} placeholder="https://" /></Grid2>
      <Grid2><TextField label="Telegram" max={500} path={["contact", "telegram"]} placeholder="https://" /><TextField label="LinkedIn" max={500} path={["contact", "linkedin"]} placeholder="https://" /></Grid2>
      <ul className="flex flex-col gap-2">{links.list.map((link, index) => <ListItem count={links.list.length} index={index} key={index} onMove={links.move} onRemove={() => links.remove(index)} removeLabel={`Remove ${link.label}`} title={link.label || "Link"}>
        <Grid2><TextField label="Label" max={60} path={["contact", "otherLinks", index, "label"]} /><TextField label="Address" max={500} path={["contact", "otherLinks", index, "url"]} placeholder="https://" /></Grid2>
      </ListItem>)}</ul>
      <button className={addButtonClass} disabled={links.list.length >= 10} onClick={() => links.set([...links.list, { label: "Website", url: "https://" }])} type="button"><Plus size={14} />Add link</button>
    </Group>
  </>;
}

/* ---------- Call to action ---------- */

export function CtaForm() {
  return <>
    <Group title="Text">
      <TextField label="Eyebrow" max={100} path={["hero", "ctaEyebrow"]} />
      <HeadingFields accentPath={["cta", "headingAccent"]} base={["hero"]} headingKey="ctaHeading" kicker={false} />
      <TextField area label="Description" max={500} path={["hero", "ctaDescription"]} rows={2} />
    </Group>
    <Group title="Buttons">
      <Grid2><TextField label="Main button" max={80} path={["hero", "ctaButtonLabel"]} /><DestinationField label="Goes to" path={["hero", "ctaDestination"]} /></Grid2>
      <Grid2><TextField label="Second button" max={80} path={["cta", "secondaryLabel"]} /><DestinationField label="Goes to" path={["cta", "secondaryDestination"]} /></Grid2>
    </Group>
    <Group title="Photos">
      <ImageField label="Large photo" path={["cta", "images", "large"]} />
      <ImageField label="Top photo" path={["cta", "images", "top"]} />
      <ImageField label="Bottom photo" path={["cta", "images", "bottom"]} />
    </Group>
  </>;
}

/* ---------- Footer ---------- */

export function FooterForm() {
  const links = useList<{ label: string; destination: string }>(["footer", "links"]);
  return <>
    <Group title="Text">
      <TextField area label="Description" max={300} path={["footer", "description"]} rows={2} />
      <TextField hint="{year} is replaced with the current year." label="Copyright line" max={100} path={["footer", "copyrightText"]} />
    </Group>
    <Group description="Links to a hidden section are left out automatically." title={`Links (${links.list.length})`}>
      <ul className="flex flex-col gap-2">{links.list.map((link, index) => <ListItem count={links.list.length} index={index} key={index} onMove={links.move} onRemove={() => links.remove(index)} removeLabel={`Remove ${link.label}`} title={link.label || "Link"}>
        <Grid2><TextField label="Label" max={60} path={["footer", "links", index, "label"]} /><DestinationField label="Goes to" path={["footer", "links", index, "destination"]} /></Grid2>
      </ListItem>)}</ul>
      <button className={addButtonClass} disabled={links.list.length >= 10} onClick={() => links.set([...links.list, { label: "FAQ", destination: "#faq" }])} type="button"><Plus size={14} />Add link</button>
    </Group>
  </>;
}
