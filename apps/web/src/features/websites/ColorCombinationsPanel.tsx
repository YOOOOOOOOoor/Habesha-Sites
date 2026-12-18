import type { CSSProperties } from "react";

export type ColorCombination = {
  id: string;
  name: string;
  colors: Record<string, string>;
  original?: boolean;
};

function Swatches({ colors }: { colors: Record<string, string> }) {
  return <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
    {Object.entries(colors).map(([label, color]) => <div className="flex min-w-0 items-center gap-2" key={label}>
      <span aria-hidden="true" className="size-8 shrink-0 rounded-md border border-black/10 shadow-raised" style={{ backgroundColor: color }}/>
      <span className="min-w-0"><span className="block truncate text-xs font-medium capitalize">{label.replace(/[A-Z]/gu, (letter) => ` ${letter.toLowerCase()}`)}</span><span className="block font-mono text-xs uppercase text-muted-foreground">{color}</span></span>
    </div>)}
  </div>;
}

export function ColorCombinationsPanel({ currentName, currentColors, selectionColors = currentColors, original, selectedCombinationId, alternatives, onSelect }: {
  currentName: string;
  currentColors: Record<string, string>;
  selectionColors?: Record<string, string>;
  original: ColorCombination;
  selectedCombinationId?: string;
  alternatives: readonly ColorCombination[];
  onSelect(combination: ColorCombination): void;
}) {
  const card = (combo: ColorCombination) => { const selected = selectedCombinationId === combo.id || (!selectedCombinationId && Object.entries(combo.colors).every(([key, color]) => selectionColors[key]?.toUpperCase() === color.toUpperCase())); return <button aria-label={`${selected ? "Selected" : "Apply"} ${combo.name} color combination`} aria-pressed={selected} className={`w-full rounded-xl border bg-background p-4 text-left transition hover:border-primary/60 hover:shadow-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring ${selected ? "border-primary ring-2 ring-primary/30" : "border-border"}`} key={combo.id} onClick={() => onSelect(combo)} type="button">
    <span className="mb-3 flex items-center justify-between gap-2 text-sm font-semibold">{combo.name}<span aria-hidden={!selected} className={`rounded-full bg-primary/10 px-2 py-1 text-xs text-primary ${selected ? "" : "invisible"}`}>Selected</span></span><Swatches colors={combo.colors}/>
  </button>; };
  return <section aria-labelledby="color-combinations-heading" className="space-y-5 rounded-card border border-border bg-card p-4 sm:p-6">
    <header><h2 className="text-xl font-semibold" id="color-combinations-heading">Color Combinations</h2><p className="mt-1 text-sm text-muted-foreground">See the colors in your website and choose a new combination.</p></header>
    <section aria-labelledby="current-color-combo-heading" className="space-y-3 rounded-xl border border-primary/40 bg-primary/[0.03] p-4">
      <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold" id="current-color-combo-heading">Current Color Combo</h3><span className="rounded-full bg-primary/10 px-2.5 py-1 text-xs font-semibold text-primary">{currentName}</span></div>
      <Swatches colors={currentColors}/>
    </section>
    <section aria-label="Restore original template colors" className="space-y-3"><h3 className="font-semibold">Original Design</h3>{card(original)}</section>
    <section aria-labelledby="alternative-color-combos-heading" className="space-y-3">
      <h3 className="font-semibold" id="alternative-color-combos-heading">Four Alternative Color Combos</h3>
      <div className="grid gap-3 md:grid-cols-2">{alternatives.map(card)}</div>
    </section>
  </section>;
}

export function colorVariables(values: Record<string, string>, prefix: "--pp" | "--pb"): CSSProperties {
  const portfolio = prefix === "--pp";
  const background = values.background;
  const surface = values.surface;
  const text = values.text;
  const muted = values.mutedText;
  const accent = values.accent;
  const secondary = values.secondary ?? values.primary;
  const variables: Record<string, string> = portfolio ? {
    "--pp-bg": background, "--pp-card": surface, "--pp-card-raised": values.secondary ?? surface,
    "--pp-ink": text, "--pp-muted": muted, "--pp-line": values.border,
    "--pp-accent": values.primary ?? accent, "--pp-accent-soft": `color-mix(in srgb, ${accent} 12%, transparent)`,
  } : {
    "--pb-bg": background, "--pb-ink": text, "--pb-muted": muted,
    "--pb-line": values.border, "--pb-coral": accent, "--pb-violet": values.primary,
    "--pb-lemon": secondary,
  };
  return variables as CSSProperties;
}
