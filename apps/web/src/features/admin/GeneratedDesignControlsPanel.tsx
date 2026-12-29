import { useMemo, useState, type ReactNode } from "react";
import { Check } from "lucide-react";
import { GeneratedTemplateDesignControlsSchema, GeneratedTemplateDesignControlsShapeSchema, isGeneratedPaletteReadable, type GeneratedTemplateDesignControls } from "@habesha/contracts";
import { GENERATED_MENU_PRESENTATIONS, GENERATED_PALETTE_PRESETS, GENERATED_TYPOGRAPHY_OPTIONS, GENERATED_VISUAL_STYLES } from "./generatedDesignControls";

const paletteFields = [
  ["primary", "Primary"], ["secondary", "Secondary"], ["accent", "Accent"], ["background", "Page background"],
  ["surface", "Surface / card"], ["text", "Main text"], ["mutedText", "Secondary text"], ["border", "Borders"],
] as const;
type SettingSection = "typography" | "globalStyle" | "menu" | "cards";
type SettingOption = { value: string | number; label: string; preview?: ReactNode };
const labelForCard = (value: string) => value.replace(/^./u, (letter) => letter.toUpperCase());

function SelectedMark({ selected }: { selected: boolean }) {
  return <span aria-hidden="true" className={`grid size-4 shrink-0 place-items-center rounded-full border ${selected ? "border-transparent bg-primary text-primary-foreground" : "border-muted-foreground/40 text-transparent"}`}>
    {selected && <Check size={11} strokeWidth={3}/>}
  </span>;
}

function VisualStylePreview({ id }: { id: string }) {
  const style = id === "bold" ? "border-primary/30 bg-primary/10" : id === "cinematic" ? "border-amber-800/25 bg-stone-900 text-amber-50 dark:bg-stone-950" : id === "heritage" ? "border-amber-900/20 bg-amber-50 dark:bg-amber-950/30" : "border-border bg-card";
  const heading = id === "editorial" || id === "heritage" || id === "cinematic" ? "font-serif" : id === "bold" ? "font-semibold tracking-wide" : "font-medium";
  const headingColor = id === "cinematic" ? "text-amber-50" : "text-card-foreground";
  const detailColor = id === "cinematic" ? "bg-amber-100/50" : "bg-muted-foreground/30";
  return <div aria-hidden="true" className={`rounded-md border p-2 ${style}`}>
    <span className={`mb-1 block truncate text-[9px] ${headingColor} ${heading}`}>A welcoming table</span>
    <span className={`block h-1 w-full rounded ${detailColor}`}/><span className={`mt-1 block h-1 w-4/5 rounded ${id === "cinematic" ? "bg-amber-100/30" : "bg-muted-foreground/15"}`}/>
    {id === "editorial" && <span className="mt-1 block h-px w-1/2 bg-primary/50"/>}
  </div>;
}
function CardExample({ styleId = "soft", radiusId = "rounded" }: { styleId?: string; radiusId?: string }) {
  const style = styleId === "flat" ? "border-transparent bg-card shadow-none" : styleId === "elevated" ? "border-border bg-card shadow-raised" : styleId === "bordered" ? "border-2 border-border bg-card shadow-none" : "border-transparent bg-muted/70 shadow-raised";
  const radius = radiusId === "sharp" ? "0px" : radiusId === "subtle" ? "6px" : radiusId === "soft" ? "24px" : "14px";
  return <div className={`min-w-0 border p-2 ${style}`} style={{ borderRadius: radius }}>
    <span className="block truncate text-[9px] font-semibold text-card-foreground">House-made cardamom bun</span>
    <span className="mt-0.5 block truncate text-[8px] leading-3 text-muted-foreground">Warm spice, soft dough, local honey.</span>
    <span className="mt-1 inline-flex rounded border border-primary/30 px-1.5 py-0.5 text-[8px] font-medium text-primary">View details</span>
  </div>;
}

function MenuLayoutPreview({ id }: { id: string }) {
  if (id === "image-card") return <div aria-hidden="true" className="grid grid-cols-2 gap-1 text-[8px]">
    {["Buna bowl", "Honey toast"].map((item, index) => <div key={item} className="min-w-0 overflow-hidden rounded border border-border bg-card"><span className={`block h-7 ${index ? "bg-gradient-to-br from-amber-200 to-orange-500" : "bg-gradient-to-br from-emerald-200 to-amber-600"}`}/><span className="flex justify-between gap-1 px-1 py-1"><i className="truncate not-italic text-muted-foreground">{item}</i><i className="shrink-0 not-italic font-medium text-card-foreground">$8</i></span></div>)}
  </div>;
  if (id === "categorized") return <div aria-hidden="true" className="space-y-1 text-[8px]">
    <span className="flex gap-1 text-muted-foreground"><i className="not-italic font-semibold text-primary">Coffee</i><i className="not-italic">Breakfast</i><i className="not-italic">Desserts</i></span>
    {["Coffee", "Breakfast"].map((group) => <div key={group}><span className="block font-semibold text-card-foreground">{group}</span><span className="block truncate text-muted-foreground">{group === "Coffee" ? "Buna · house blend" : "Honey toast · fresh fruit"}</span></div>)}
  </div>;
  if (id === "editorial") return <div aria-hidden="true" className="space-y-1 text-[8px]">
    {["Buna · house blend", "Spiced lentil toast"].map((item, index) => <div key={item} className="border-b border-border/80 pb-1"><div className="flex items-baseline justify-between gap-2"><span className="font-serif text-card-foreground">{item}</span><span className="shrink-0 font-medium text-primary">${index ? "12" : "8"}</span></div><span className="block text-muted-foreground">{index ? "Savory, bright, satisfying" : "Slow brewed, gently spiced"}</span></div>)}
  </div>;
  return <div aria-hidden="true" className="space-y-1 text-[8px]">
    {["Buna · house blend", "Spiced lentil toast", "Honey cake"].map((item) => <div key={item} className="border-b border-border/70 pb-1"><span className="block font-medium text-card-foreground">{item}</span><span className="block text-muted-foreground">Fresh, thoughtful, and made here.</span></div>)}
  </div>;
}

function MenuItemPlacementPreview({ placement }: { placement: "top" | "left" }) {
  return <div aria-hidden="true" className={`overflow-hidden rounded border border-border bg-card ${placement === "left" ? "flex items-center gap-1" : "block"}`}>
    <span className={`block shrink-0 bg-gradient-to-br from-emerald-200 to-amber-600 ${placement === "left" ? "h-8 w-8" : "h-6 w-full"}`}/><span className="block min-w-0 flex-1 p-1"><i className="block h-1 w-4/5 rounded bg-muted-foreground/40"/><i className="mt-1 block h-1 w-1/2 rounded bg-muted-foreground/20"/></span>
  </div>;
}

function CategoryNavigationPreview({ navigation }: { navigation: "tabs" | "headings" }) {
  return <div aria-hidden="true" className="space-y-1 text-[8px]">
    {navigation === "tabs" ? <><span className="flex gap-1"><i className="rounded bg-primary/15 px-1 not-italic text-primary">Coffee</i><i className="px-1 not-italic text-muted-foreground">Breakfast</i></span><span className="block truncate text-card-foreground">Buna · house blend</span><span className="block text-muted-foreground">Slow brewed, gently spiced</span></> : <><span className="block font-semibold text-card-foreground">Coffee</span><span className="block truncate text-muted-foreground">Buna · house blend</span><span className="mt-1 block font-semibold text-card-foreground">Breakfast</span><span className="block text-muted-foreground">Honey toast · fresh fruit</span></>}
  </div>;
}

function PriceAlignmentPreview({ alignment }: { alignment: "inline" | "trailing" }) {
  if (alignment === "inline") return <div aria-hidden="true" className="text-[8px]"><span className="font-medium text-card-foreground">Buna · house blend</span><span className="ml-1 font-semibold text-primary">$8</span><span className="mt-0.5 block text-muted-foreground">Slow brewed, gently spiced</span></div>;
  return <div aria-hidden="true" className="flex items-center justify-between gap-1 text-[8px]"><span className="min-w-0"><span className="block truncate font-medium text-card-foreground">Buna · house blend</span><span className="block text-muted-foreground">Slow brewed, gently spiced</span></span><span className="shrink-0 font-semibold text-primary">$8</span></div>;
}
function ContentPreview({ density }: { density: "compact" | "balanced" | "spacious" }) {
  const rows = density === "spacious" ? 1 : density === "balanced" ? 2 : 3;
  return <div aria-hidden="true" className={`rounded border border-border bg-card ${density === "compact" ? "space-y-0.5 p-1" : density === "balanced" ? "space-y-1 p-1.5" : "space-y-2 p-2"}`}>
    {Array.from({ length: rows }, (_, index) => <span key={index} className="block rounded bg-muted/70 px-1 py-0.5"><i className="block h-1 w-3/4 rounded bg-muted-foreground/30"/><i className="mt-0.5 block h-1 w-1/2 rounded bg-muted-foreground/15"/></span>)}
  </div>;
}

function SectionSpacingPreview({ spacing }: { spacing: "compact" | "comfortable" | "spacious" }) {
  return <div aria-hidden="true" className={`rounded border border-border bg-card px-2 py-1 ${spacing === "compact" ? "space-y-1" : spacing === "comfortable" ? "space-y-2" : "space-y-3"}`}>
    {[0, 1, 2].map((item) => <span key={item} className="block rounded bg-muted/70 p-1"><i className="block h-1 w-2/3 rounded bg-muted-foreground/30"/></span>)}
  </div>;
}

function ContentWidthPreview({ width }: { width: "narrow" | "standard" | "wide" }) {
  return <div aria-hidden="true" className="flex justify-center rounded border border-border bg-muted/50 p-2"><span className={`block space-y-1 rounded bg-card p-1 ${width === "narrow" ? "w-[62.5%]" : width === "standard" ? "w-[83.333%]" : "w-full"}`}><i className="block h-1 w-full rounded bg-muted-foreground/30"/><i className="block h-1 w-4/5 rounded bg-muted-foreground/15"/></span></div>;
}
export function GeneratedDesignControlsPanel({ value, onChange, disabled = false, compact = false }: { value: GeneratedTemplateDesignControls; onChange(value: GeneratedTemplateDesignControls): void; disabled?: boolean; compact?: boolean }) {
  const [colorError, setColorError] = useState("");
  const matchingPreset = useMemo(() => GENERATED_PALETTE_PRESETS.find((preset) => JSON.stringify(preset.palette) === JSON.stringify(value.palette))?.id ?? "custom", [value.palette]);
  const selectedFontPair = GENERATED_TYPOGRAPHY_OPTIONS.find((option) => option.id === value.typography.preset) ?? GENERATED_TYPOGRAPHY_OPTIONS[0];
  const update = (section: "typography" | "globalStyle" | "menu" | "cards", key: string, nextValue: string | number) => {
    const next = GeneratedTemplateDesignControlsShapeSchema.parse({ ...value, [section]: { ...value[section], [key]: nextValue } });
    setColorError(""); onChange(next);
  };
  const updateColor = (key: keyof GeneratedTemplateDesignControls["palette"], color: string) => {
    if (!/^#[0-9a-f]{6}$/iu.test(color)) { setColorError("Choose a six-digit hex color."); return; }
    const palette = { ...value.palette, [key]: color };
    if (!isGeneratedPaletteReadable(palette)) { setColorError("That color combination would make text or buttons difficult to read. Choose a color with stronger contrast."); return; }
    setColorError(""); onChange(GeneratedTemplateDesignControlsShapeSchema.parse({ ...value, palette }));
  };
  const choices = (section: SettingSection, key: string, title: string, options: readonly SettingOption[], grid = "grid-cols-2 sm:grid-cols-3") => <fieldset className="min-w-0 space-y-2">
    <legend className="text-sm font-medium text-foreground">{title}</legend>
    <div className={`grid ${grid} gap-2`}>
      {options.map((option) => {
        const selected = String(value[section][key as keyof typeof value[typeof section]]) === String(option.value);
        return <button key={String(option.value)} type="button" aria-pressed={selected} disabled={disabled} onClick={() => update(section, key, option.value)} className={`min-w-0 rounded-lg border p-2 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-60 ${selected ? "border-transparent bg-primary/5 ring-1 ring-primary/20" : "border-border bg-card hover:bg-muted"}`}>
          <span className="flex min-w-0 items-center justify-between gap-2"><span className="min-w-0 break-words font-medium">{option.label}</span><SelectedMark selected={selected}/></span>
          {option.preview && <span className="mt-2 block min-w-0">{option.preview}</span>}
        </button>;
      })}
    </div>
  </fieldset>;
  return <section aria-label="Design controls" className={compact ? "space-y-6" : "space-y-5 rounded-card border border-border bg-card p-5 shadow-raised sm:p-6"}>
    {!compact && <div><h2 className="text-lg font-semibold text-foreground">Visual design controls</h2><p className="mt-1 text-sm text-muted-foreground">Changes preview immediately and are included in generation and refinement. Your cafe content stays the same.</p></div>}
    <fieldset className="space-y-3"><legend className="text-sm font-semibold text-foreground">Color palette</legend>
      <label className="grid max-w-md gap-1 text-sm font-medium text-foreground">Palette preset<select aria-label="Color palette preset" className="min-h-10 rounded-lg border border-border bg-card px-3 text-sm" disabled={disabled} onChange={(event) => { const preset = GENERATED_PALETTE_PRESETS.find((item) => item.id === event.target.value); if (preset) { setColorError(""); onChange(GeneratedTemplateDesignControlsSchema.parse({ ...value, palette: preset.palette })); } }} value={matchingPreset}>{GENERATED_PALETTE_PRESETS.map((preset) => <option key={preset.id} value={preset.id}>{preset.name}</option>)}<option value="custom">Custom colors</option></select></label>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{paletteFields.map(([key, name]) => <label className="flex min-h-12 items-center gap-3 rounded-lg border border-border px-3 py-2 text-sm" key={key}><input aria-label={`${name} color`} className="size-8 cursor-pointer rounded border-0 p-0" disabled={disabled} onChange={(event) => updateColor(key, event.target.value)} type="color" value={value.palette[key]}/><span className="min-w-0"><span className="block font-medium">{name}</span><span className="text-xs text-muted-foreground">{value.palette[key]}</span></span></label>)}</div>
      {colorError && <p className="text-sm text-danger" role="alert">{colorError}</p>}
      {!isGeneratedPaletteReadable(value.palette) && <p className="text-sm text-warning" role="status">These saved colors have limited contrast. Choose a readable preset or adjust the colors before using them for a new generation.</p>}
      <p className="text-xs text-muted-foreground">Custom colors are checked for readable text and button contrast.</p>
    </fieldset>
    <fieldset className="space-y-3"><legend className="text-sm font-semibold text-foreground">Typography</legend>
      {choices("typography", "preset", "Font pairing", GENERATED_TYPOGRAPHY_OPTIONS.map((option) => ({ value: option.id, label: option.name, preview: <div className="rounded-md bg-muted/50 p-2.5"><span className="block truncate text-base leading-tight text-foreground" style={{ fontFamily: `"${option.display}", Georgia, serif` }}>A table worth gathering around</span><span className="mt-1 block text-xs leading-4 text-muted-foreground" style={{ fontFamily: `"${option.body}", sans-serif` }}>Seasonal plates, thoughtfully prepared and shared.</span><span className="mt-2 block truncate text-xs text-muted-foreground">{option.display} + {option.body}</span></div> })), "grid-cols-2") }
      <div className="grid gap-3">
        {choices("typography", "headingWeight", "Heading weight", [
          { value: "regular", label: "Regular", preview: <span className="block truncate text-xs text-foreground" style={{ fontFamily: `"${selectedFontPair.display}", Georgia, serif`, fontWeight: 400 }}>Gather around the table</span> },
          { value: "medium", label: "Medium", preview: <span className="block truncate text-xs text-foreground" style={{ fontFamily: `"${selectedFontPair.display}", Georgia, serif`, fontWeight: 500 }}>Gather around the table</span> },
          { value: "bold", label: "Bold", preview: <span className="block truncate text-xs text-foreground" style={{ fontFamily: `"${selectedFontPair.display}", Georgia, serif`, fontWeight: 700 }}>Gather around the table</span> },
        ])}
        {choices("typography", "scale", "Text scale", [
          { value: "compact", label: "Compact", preview: <span className="block"><i className="block truncate not-italic text-foreground" style={{ fontFamily: `"${selectedFontPair.display}", Georgia, serif`, fontSize: "12.6px" }}>A welcoming table</i><i className="mt-0.5 block not-italic text-muted-foreground" style={{ fontFamily: `"${selectedFontPair.body}", sans-serif`, fontSize: "9px" }}>Seasonal plates, thoughtfully made.</i></span> },
          { value: "balanced", label: "Balanced", preview: <span className="block"><i className="block truncate not-italic text-foreground" style={{ fontFamily: `"${selectedFontPair.display}", Georgia, serif`, fontSize: "14px" }}>A welcoming table</i><i className="mt-0.5 block not-italic text-muted-foreground" style={{ fontFamily: `"${selectedFontPair.body}", sans-serif`, fontSize: "10px" }}>Seasonal plates, thoughtfully made.</i></span> },
          { value: "expressive", label: "Expressive", preview: <span className="block"><i className="block truncate not-italic text-foreground" style={{ fontFamily: `"${selectedFontPair.display}", Georgia, serif`, fontSize: "15.68px" }}>A welcoming table</i><i className="mt-0.5 block not-italic text-muted-foreground" style={{ fontFamily: `"${selectedFontPair.body}", sans-serif`, fontSize: "11.2px" }}>Seasonal plates, thoughtfully made.</i></span> },
        ])}
      </div>
    </fieldset>
    <fieldset className="space-y-3"><legend className="text-sm font-semibold text-foreground">Overall style and layout</legend>
      {choices("globalStyle", "tone", "Visual style", GENERATED_VISUAL_STYLES.map((option) => ({ value: option.id, label: option.name, preview: <VisualStylePreview id={option.id}/> })), "grid-cols-2 sm:grid-cols-3 lg:grid-cols-5")}
      {choices("globalStyle", "mode", "Color mode", [
        { value: "light", label: "Light", preview: <span aria-hidden="true" className="flex h-8 overflow-hidden rounded border border-border"><i className="w-2/3 bg-background"/><i className="w-1/3 bg-muted"/></span> },
        { value: "dark", label: "Dark", preview: <span aria-hidden="true" className="flex h-8 overflow-hidden rounded border border-border"><i className="w-2/3 bg-[#20231f]"/><i className="w-1/3 bg-[#383d36]"/></span> },
      ], "grid-cols-2")}
      {choices("globalStyle", "density", "Content density", [
        { value: "compact", label: "Compact", preview: <ContentPreview density="compact"/> },
        { value: "balanced", label: "Balanced", preview: <ContentPreview density="balanced"/> },
        { value: "spacious", label: "Spacious", preview: <ContentPreview density="spacious"/> },
      ], "grid-cols-2 sm:grid-cols-3")}
      {choices("globalStyle", "sectionSpacing", "Section spacing", [
        { value: "compact", label: "Compact", preview: <SectionSpacingPreview spacing="compact"/> },
        { value: "comfortable", label: "Comfortable", preview: <SectionSpacingPreview spacing="comfortable"/> },
        { value: "spacious", label: "Spacious", preview: <SectionSpacingPreview spacing="spacious"/> },
      ], "grid-cols-2 sm:grid-cols-3")}
      {choices("globalStyle", "contentWidth", "Content width", [
        { value: "narrow", label: "Narrow", preview: <ContentWidthPreview width="narrow"/> },
        { value: "standard", label: "Standard", preview: <ContentWidthPreview width="standard"/> },
        { value: "wide", label: "Wide", preview: <ContentWidthPreview width="wide"/> },
      ], "grid-cols-2 sm:grid-cols-3")}
      <div className="grid gap-3 sm:grid-cols-2">
        {choices("cards", "style", "Card style", ["flat", "soft", "elevated", "bordered"].map((id) => ({ value: id, label: labelForCard(id), preview: <CardExample styleId={id}/> })), "grid-cols-2")}
        {choices("cards", "radius", "Card corners", ["sharp", "subtle", "rounded", "soft"].map((id) => ({ value: id, label: labelForCard(id), preview: <CardExample radiusId={id}/> })), "grid-cols-2")}
      </div>
    </fieldset>
    <fieldset className="space-y-3"><legend className="text-sm font-semibold text-foreground">Menu design system</legend>
      {choices("menu", "presentation", "Menu layout", GENERATED_MENU_PRESENTATIONS.map((option) => ({ value: option.id, label: option.name, preview: <MenuLayoutPreview id={option.id}/> })), "grid-cols-2") }
      <div className="grid gap-3 sm:grid-cols-2">
        {choices("menu", "imagePlacement", "Image placement", [
          { value: "top", label: "Top", preview: <MenuItemPlacementPreview placement="top"/> },
          { value: "left", label: "Left", preview: <MenuItemPlacementPreview placement="left"/> },
        ], "grid-cols-2")}
        {choices("menu", "categoryNavigation", "Category navigation", [
          { value: "tabs", label: "Tabs", preview: <CategoryNavigationPreview navigation="tabs"/> },
          { value: "headings", label: "Headings", preview: <CategoryNavigationPreview navigation="headings"/> },
        ], "grid-cols-2")}
        {choices("menu", "priceAlignment", "Price alignment", [
          { value: "inline", label: "Inline", preview: <PriceAlignmentPreview alignment="inline"/> },
          { value: "trailing", label: "Trailing", preview: <PriceAlignmentPreview alignment="trailing"/> },
        ], "grid-cols-2")}
        {choices("menu", "columns", "Desktop columns", [1, 2, 3].map((count) => ({ value: count, label: String(count), preview: <span aria-hidden="true" className="grid gap-1" style={{ gridTemplateColumns: `repeat(${count}, minmax(0, 1fr))` }}>{Array.from({ length: count }, (_, index) => <i key={index} className="flex min-w-0 items-center justify-center rounded border border-border bg-muted/60 py-1 text-[8px] not-italic text-muted-foreground">Item {index + 1}</i>)}</span> })), "grid-cols-3")}
      </div>
    </fieldset>
  </section>;
}
