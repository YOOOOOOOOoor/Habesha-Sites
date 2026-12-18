import { createContext, useContext, useId, type ReactNode } from "react";
import { ArrowDown, ArrowUp, ImageIcon, Trash2 } from "lucide-react";
import { HomepageDestinationSchema, type HomepageImage } from "@habesha/contracts";
import { controlClassName } from "@/components/ui/field";
import { getAt, pathKey, type Issues, type Path, type WorkingContent } from "./editorModel";

export type EditorApi = {
  content: WorkingContent;
  issues: Issues;
  update(path: Path, value: unknown): void;
  /** Opens the image picker for the image at `path`. */
  pickImage(path: Path, label: string): void;
};
export const EditorContext = createContext<EditorApi | null>(null);
export function useEditor(): EditorApi {
  const api = useContext(EditorContext);
  if (!api) throw new Error("Home page editor fields need the editor context.");
  return api;
}

export const DESTINATION_LABELS: Readonly<Record<string, string>> = {
  "#home": "Top of the page", "#templates": "Templates section", "#examples": "Templates section (old link)", "#how-it-works": "How it works section",
  "#features": "Features section", "#pricing": "Pricing section", "#faq": "FAQ section", "#contact": "Contact section",
  "/customer/register": "Create an account", "/customer/login": "Sign in",
};

function FieldShell({ id, label, hint, error, count, children }: { id: string; label: ReactNode; hint?: ReactNode; error?: string; count?: ReactNode; children: ReactNode }) {
  return <div className="flex min-w-0 flex-col gap-1.5">
    <div className="flex items-baseline justify-between gap-2"><label className="text-sm font-medium text-foreground" htmlFor={id}>{label}</label>{count}</div>
    {children}
    {error ? <p className="text-xs font-medium text-danger" id={`${id}-error`}>{error}</p> : hint ? <p className="text-xs leading-5 text-muted-foreground" id={`${id}-hint`}>{hint}</p> : null}
  </div>;
}

export function TextField({ label, path, hint, max, area = false, rows = 3, placeholder }: { label: ReactNode; path: Path; hint?: ReactNode; max?: number; area?: boolean; rows?: number; placeholder?: string }) {
  const { content, issues, update } = useEditor();
  const id = useId();
  const value = String(getAt(content, path) ?? "");
  const error = issues.get(pathKey(path));
  const describedBy = error ? `${id}-error` : hint ? `${id}-hint` : undefined;
  const count = max && value.length > max * 0.8 ? <span className={`text-xs tabular-nums ${value.length > max ? "text-danger" : "text-muted-foreground"}`}>{value.length}/{max}</span> : undefined;
  return <FieldShell count={count} error={error} hint={hint} id={id} label={label}>
    {area
      ? <textarea aria-describedby={describedBy} aria-invalid={error ? true : undefined} className={`${controlClassName} min-h-20 resize-y py-2 leading-6`} id={id} onChange={(event) => update(path, event.target.value)} placeholder={placeholder} rows={rows} value={value} />
      : <input aria-describedby={describedBy} aria-invalid={error ? true : undefined} className={`${controlClassName} min-h-10`} id={id} onChange={(event) => update(path, event.target.value)} placeholder={placeholder} type="text" value={value} />}
  </FieldShell>;
}

export function DestinationField({ label, path }: { label: ReactNode; path: Path }) {
  const { content, update } = useEditor();
  const id = useId();
  return <FieldShell id={id} label={label}>
    <select className={`${controlClassName} min-h-10`} id={id} onChange={(event) => update(path, event.target.value)} value={String(getAt(content, path) ?? "")}>
      {HomepageDestinationSchema.options.map((destination) => <option key={destination} value={destination}>{DESTINATION_LABELS[destination] ?? destination}</option>)}
    </select>
  </FieldShell>;
}

export function SelectField({ label, path, options, hint }: { label: ReactNode; path: Path; options: readonly { value: string; label: string }[]; hint?: ReactNode }) {
  const { content, update } = useEditor();
  const id = useId();
  const value = String(getAt(content, path) ?? "");
  return <FieldShell hint={hint} id={id} label={label}>
    <select className={`${controlClassName} min-h-10`} id={id} onChange={(event) => update(path, event.target.value)} value={value}>
      {!options.some((option) => option.value === value) && <option value={value}>{value}</option>}
      {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
    </select>
  </FieldShell>;
}

/** An on/off switch. `checked`/`onChange` override the content path for switches that are not one field. */
export function Switch({ label, checked, onChange, disabled, size = "md" }: { label: string; checked: boolean; onChange(next: boolean): void; disabled?: boolean; size?: "sm" | "md" }) {
  return <button aria-checked={checked} aria-label={label} className={`relative inline-flex shrink-0 items-center rounded-full border transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-50 ${size === "sm" ? "h-5 w-9" : "h-6 w-11"} ${checked ? "border-primary bg-primary" : "border-border bg-muted"}`} disabled={disabled} onClick={(event) => { event.stopPropagation(); onChange(!checked); }} role="switch" title={label} type="button">
    <span aria-hidden="true" className={`absolute rounded-full bg-white shadow-raised transition-transform ${size === "sm" ? "left-0.5 size-3.5" : "left-0.5 size-4.5"} ${checked ? (size === "sm" ? "translate-x-4" : "translate-x-5") : ""}`} />
  </button>;
}
export function SwitchField({ label, path, hint }: { label: string; path: Path; hint?: ReactNode }) {
  const { content, update } = useEditor();
  return <div className="flex items-start justify-between gap-3 rounded-control border border-border bg-surface-secondary/50 px-3 py-2.5">
    <div className="min-w-0"><p className="text-sm font-medium text-foreground">{label}</p>{hint && <p className="mt-0.5 text-xs leading-5 text-muted-foreground">{hint}</p>}</div>
    <Switch checked={Boolean(getAt(content, path))} label={label} onChange={(next) => update(path, next)} />
  </div>;
}

export function Group({ title, description, children, actions }: { title: ReactNode; description?: ReactNode; children: ReactNode; actions?: ReactNode }) {
  return <section className="border-t border-border px-4 py-5 first:border-t-0 sm:px-5">
    <div className="mb-3.5 flex items-start justify-between gap-3"><div className="min-w-0"><h3 className="text-sm font-semibold text-foreground">{title}</h3>{description && <p className="mt-0.5 text-xs leading-5 text-muted-foreground">{description}</p>}</div>{actions}</div>
    <div className="flex flex-col gap-4">{children}</div>
  </section>;
}

export function Grid2({ children }: { children: ReactNode }) {
  return <div className="grid gap-4 sm:grid-cols-2">{children}</div>;
}

/** A card for one item of a list, with reorder and remove buttons. */
export function ListItem({ title, index, count, onMove, onRemove, removeLabel, children, aside }: { title: ReactNode; index: number; count: number; onMove?(from: number, to: number): void; onRemove?(): void; removeLabel?: string; children?: ReactNode; aside?: ReactNode }) {
  return <li className="rounded-control border border-border bg-card">
    <div className="flex items-center gap-2 border-b border-border px-3 py-2">
      <span className="min-w-0 grow truncate text-sm font-semibold text-foreground">{title}</span>
      {aside}
      {onMove && <>
        <IconButton disabled={index === 0} icon={<ArrowUp size={15} />} label="Move up" onClick={() => onMove(index, index - 1)} />
        <IconButton disabled={index === count - 1} icon={<ArrowDown size={15} />} label="Move down" onClick={() => onMove(index, index + 1)} />
      </>}
      {onRemove && <IconButton icon={<Trash2 size={15} />} label={removeLabel ?? "Remove"} onClick={onRemove} tone="danger" />}
    </div>
    {children && <div className="flex flex-col gap-3.5 p-3">{children}</div>}
  </li>;
}

export function IconButton({ icon, label, onClick, disabled, tone }: { icon: ReactNode; label: string; onClick(): void; disabled?: boolean; tone?: "danger" }) {
  return <button aria-label={label} className={`inline-flex size-8 shrink-0 items-center justify-center rounded-control border border-transparent text-muted-foreground transition-colors hover:border-border hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-35 ${tone === "danger" ? "hover:text-danger" : ""}`} disabled={disabled} onClick={onClick} title={label} type="button">{icon}</button>;
}

/** An image in the content: thumbnail, Change button, alt text and the decorative switch. */
export function ImageField({ label, path, optional = false, hint }: { label: string; path: Path; optional?: boolean; hint?: ReactNode }) {
  const { content, issues, update, pickImage } = useEditor();
  const image = getAt(content, path) as HomepageImage | undefined;
  const altId = useId();
  const altError = issues.get(pathKey([...path, "alt"])) ?? issues.get(pathKey([...path, "src"]));
  return <div className="flex flex-col gap-2.5">
    <p className="text-sm font-medium text-foreground">{label}</p>
    <div className="flex items-center gap-3">
      <button className="group relative grid h-16 w-24 shrink-0 place-items-center overflow-hidden rounded-control border border-border bg-muted focus-visible:outline-2 focus-visible:outline-ring" onClick={() => pickImage(path, label)} title={`Change ${label}`} type="button">
        {image ? <img alt="" className="size-full object-cover" src={image.src} /> : <ImageIcon aria-hidden="true" className="text-muted-foreground" size={20} />}
        <span className="sr-only">Change {label}</span>
      </button>
      <div className="flex min-w-0 flex-col gap-1.5">
        <p className="truncate text-xs text-muted-foreground">{image ? image.src.split("/").pop() : optional ? "Uses the template's own screenshot" : "No image"}</p>
        <div className="flex flex-wrap gap-2">
          <button className="rounded-control border border-border bg-card px-2.5 py-1 text-xs font-semibold text-foreground hover:bg-muted" onClick={() => pickImage(path, label)} type="button">{image ? "Change image" : "Choose image"}</button>
          {optional && image && <button className="rounded-control px-2.5 py-1 text-xs font-semibold text-muted-foreground hover:bg-muted hover:text-foreground" onClick={() => update(path, undefined)} type="button">Use screenshot</button>}
        </div>
      </div>
    </div>
    {image && <div className="flex flex-col gap-2">
      <label className="flex items-center gap-2 text-xs text-foreground"><input checked={image.decorative} className="size-4 accent-[var(--color-primary)]" onChange={(event) => update(path, { ...image, decorative: event.target.checked })} type="checkbox" />Decorative (screen readers skip it)</label>
      {!image.decorative && <div className="flex flex-col gap-1">
        <label className="text-xs font-medium text-foreground" htmlFor={altId}>Alt text</label>
        <input aria-invalid={altError ? true : undefined} className={`${controlClassName} min-h-9`} id={altId} maxLength={200} onChange={(event) => update(path, { ...image, alt: event.target.value })} placeholder="Describe what the image shows" value={image.alt} />
        {altError && <p className="text-xs font-medium text-danger">{altError}</p>}
      </div>}
    </div>}
    {hint && <p className="text-xs leading-5 text-muted-foreground">{hint}</p>}
  </div>;
}

/** Heading with its serif-italic accent: the accent must be the heading's ending words. */
export function HeadingFields({ base, headingKey = "heading", accentPath, kicker = true, headingLabel = "Heading" }: { base: Path; headingKey?: string; accentPath?: Path; kicker?: boolean; headingLabel?: string }) {
  const { content } = useEditor();
  const heading = String(getAt(content, [...base, headingKey]) ?? "");
  const accentAt = accentPath ?? [...base, "headingAccent"];
  const accent = String(getAt(content, accentAt) ?? "");
  const accentOk = accent === "" || heading.endsWith(accent);
  return <>
    {kicker && <TextField label="Kicker" max={80} path={[...base, "kicker"]} hint="The small label above the heading." />}
    <TextField label={headingLabel} max={160} path={[...base, headingKey]} />
    <TextField label={<>Accent <span className="font-normal text-muted-foreground">(serif italic)</span></>} max={120} path={accentAt}
      hint={accentOk ? "The ending words of the heading shown in serif italic. Leave empty for no accent." : `“${accent}” is not the end of the heading, so the last word is accented instead.`} />
  </>;
}
