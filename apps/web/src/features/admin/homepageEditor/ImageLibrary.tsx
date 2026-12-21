import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Check, ImageIcon, Loader2, Search, Trash2, Upload, X } from "lucide-react";
import type { AdminHomepageMedia, HomepageImage } from "@habesha/contracts";
import { Button } from "@/components/ui/button";
import { controlClassName } from "@/components/ui/field";
import { bundledHomepagePhotos } from "@/features/marketing/home/homeAssets";
import { HOMEPAGE_UPLOAD_TYPES } from "./homepageEditorApi";
import { fileNameOf, type EditorSectionId, type ImageSlot } from "./editorModel";
import { Group } from "./editorFields";
import { ApiError } from "@/lib/apiClient";
import { notify } from "@/lib/notify";

/** A failed upload: the browser-side checks (type, size, resizing) explain themselves; request failures get the shared words. */
const notifyUploadFailure = (cause: unknown) => notify.failure(cause, cause instanceof Error && !(cause instanceof ApiError) && cause.message ? cause.message : "The image could not be uploaded.");

export type LibraryImage = { src: string; name: string; width?: number; height?: number; uploaded: boolean };
const formatBytes = (bytes: number) => bytes < 1024 * 1024 ? `${Math.round(bytes / 1024)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;

export function libraryImages(media: AdminHomepageMedia[]): LibraryImage[] {
  return [
    ...media.map((item) => ({ src: item.src, name: item.fileName, width: item.width, height: item.height, uploaded: true })),
    ...bundledHomepagePhotos().map((photo) => ({ ...photo, uploaded: false })),
  ];
}

/** A dialog shell: Escape and the close button dismiss it; focus moves into it on open. */
export function Modal({ title, description, onClose, children, footer, wide = false }: { title: ReactNode; description?: ReactNode; onClose(): void; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    ref.current?.querySelector<HTMLElement>("input,button:not([data-close]),[tabindex]")?.focus();
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") { event.stopPropagation(); onClose(); } };
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("keydown", onKey); previous?.focus?.(); };
  }, [onClose]);
  return <div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/45 sm:items-center sm:p-4" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <div aria-label={typeof title === "string" ? title : undefined} aria-modal="true" className={`flex max-h-[calc(100dvh-1rem)] w-full flex-col overflow-hidden rounded-t-sheet border border-border bg-card text-card-foreground shadow-overlay sm:rounded-sheet ${wide ? "max-w-4xl" : "max-w-lg"}`} ref={ref} role="dialog">
      <div className="flex items-start justify-between gap-3 border-b border-border px-5 py-4">
        <div className="min-w-0"><h2 className="text-lg font-bold tracking-[-0.01em] text-foreground">{title}</h2>{description && <p className="mt-1 text-sm leading-6 text-muted-foreground">{description}</p>}</div>
        <button aria-label="Close" className="inline-flex size-9 shrink-0 items-center justify-center rounded-control text-muted-foreground hover:bg-muted hover:text-foreground" data-close onClick={onClose} type="button"><X size={18} /></button>
      </div>
      <div className="min-h-0 grow overflow-y-auto">{children}</div>
      {footer && <div className="flex flex-col-reverse gap-2 border-t border-border px-5 py-3.5 sm:flex-row sm:justify-end">{footer}</div>}
    </div>
  </div>;
}

/** Choose an image for one place on the homepage: from uploads or bundled photos, or upload a new one. */
export function ImagePickerDialog({ label, current, media, onUpload, onChoose, onClose }: {
  label: string;
  current: HomepageImage | undefined;
  media: AdminHomepageMedia[];
  onUpload(file: File): Promise<AdminHomepageMedia>;
  onChoose(src: string): void;
  onClose(): void;
}) {
  const [selected, setSelected] = useState(current?.src);
  const [query, setQuery] = useState("");
  const [tab, setTab] = useState<"all" | "uploaded" | "bundled">("all");
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const images = useMemo(() => libraryImages(media), [media]);
  const shown = images.filter((image) => (tab === "all" || (tab === "uploaded") === image.uploaded) && (!query.trim() || image.name.toLowerCase().includes(query.trim().toLowerCase())));
  const chosen = images.find((image) => image.src === selected) ?? (selected ? { src: selected, name: fileNameOf(selected), uploaded: selected.startsWith("/media/") } : undefined);
  const upload = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    try { const item = await onUpload(file); setSelected(item.src); setTab("all"); setQuery(""); }
    catch (cause) { notifyUploadFailure(cause); }
    finally { setUploading(false); if (fileRef.current) fileRef.current.value = ""; }
  };
  return <Modal description="Choose an uploaded or built-in image, or upload a new one. JPEG, PNG or WebP; large images are scaled down before upload." footer={<>
    <Button onClick={onClose} variant="secondary">Cancel</Button>
    <Button disabled={!selected || selected === current?.src} onClick={() => selected && onChoose(selected)}>Use image</Button>
  </>} onClose={onClose} title={`Choose an image · ${label}`} wide>
    <div className="grid gap-0 md:grid-cols-[minmax(0,1fr)_16rem]">
      <div className="flex min-w-0 flex-col gap-3 p-4 sm:p-5">
        <div className="flex flex-wrap items-center gap-2">
          <label className="relative min-w-40 grow"><span className="sr-only">Search images by file name</span><Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" size={15} /><input className={`${controlClassName} min-h-10 pl-9`} onChange={(event) => setQuery(event.target.value)} placeholder="Search by file name" type="search" value={query} /></label>
          <div className="inline-flex rounded-control border border-border p-0.5" role="group" aria-label="Image source">{(["all", "uploaded", "bundled"] as const).map((value) => <button aria-pressed={tab === value} className={`rounded-[6px] px-2.5 py-1.5 text-xs font-semibold ${tab === value ? "bg-foreground text-background" : "text-muted-foreground hover:text-foreground"}`} key={value} onClick={() => setTab(value)} type="button">{value === "all" ? "All" : value === "uploaded" ? "Uploaded" : "Built-in"}</button>)}</div>
          <input accept={HOMEPAGE_UPLOAD_TYPES.join(",")} className="sr-only" onChange={(event) => void upload(event.target.files?.[0])} ref={fileRef} tabIndex={-1} type="file" />
          <Button disabled={uploading} onClick={() => fileRef.current?.click()} variant="secondary">{uploading ? <Loader2 className="animate-spin" size={15} /> : <Upload size={15} />}{uploading ? "Uploading…" : "Upload"}</Button>
        </div>
        <div aria-label="Images" className="grid grid-cols-2 gap-2.5 sm:grid-cols-3" role="listbox">
          {shown.map((image) => <button aria-selected={selected === image.src} className={`group relative overflow-hidden rounded-control border-2 text-left focus-visible:outline-2 focus-visible:outline-ring ${selected === image.src ? "border-primary" : "border-transparent hover:border-border"}`} key={image.src} onClick={() => setSelected(image.src)} onDoubleClick={() => onChoose(image.src)} role="option" title={image.name} type="button">
            <span className="block aspect-[4/3] bg-muted"><img alt="" className="size-full object-cover" loading="lazy" src={image.src} /></span>
            <span className="flex items-center gap-1.5 px-1.5 py-1 text-xs text-foreground">{image.uploaded && <span className="rounded bg-info-soft px-1 text-[10px] font-semibold text-info">Uploaded</span>}<span className="truncate">{image.name}</span></span>
            {selected === image.src && <span className="absolute right-1.5 top-1.5 grid size-5 place-items-center rounded-full bg-primary text-primary-foreground"><Check size={12} /></span>}
          </button>)}
          {!shown.length && <p className="col-span-full py-6 text-center text-sm text-muted-foreground">{query ? `No images match “${query}”.` : "No uploaded images yet. Use Upload to add one."}</p>}
        </div>
      </div>
      <aside aria-label="Selected image" className="flex flex-col gap-3 border-t border-border bg-surface-secondary/50 p-4 md:border-l md:border-t-0">
        <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Preview</p>
        <div className="grid aspect-[4/3] place-items-center overflow-hidden rounded-control border border-border bg-muted">{chosen ? <img alt="" className="size-full object-contain" src={chosen.src} /> : <ImageIcon className="text-muted-foreground" size={22} />}</div>
        {chosen && <div className="text-xs leading-5 text-muted-foreground"><p className="truncate font-medium text-foreground">{chosen.name}</p>{chosen.width && <p>{chosen.width} × {chosen.height} px</p>}<p>{chosen.uploaded ? "Uploaded image" : "Built-in image"}</p></div>}
        {current && selected !== current.src && <p className="text-xs leading-5 text-muted-foreground">Replaces <span className="font-medium text-foreground">{fileNameOf(current.src)}</span>. The alt text stays; check it still describes the new image.</p>}
      </aside>
    </div>
  </Modal>;
}

/** The Images section: where every image is used, and the uploaded library. */
export function ImagesPanel({ slots, media, mediaError, savedDraftSources, publishedSources, onOpenSlot, onUpload, onDelete }: {
  slots: ImageSlot[];
  media: AdminHomepageMedia[];
  mediaError: string;
  savedDraftSources: ReadonlySet<string>;
  publishedSources: ReadonlySet<string>;
  onOpenSlot(slot: ImageSlot): void;
  onUpload(file: File): Promise<AdminHomepageMedia>;
  onDelete(item: AdminHomepageMedia): void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const filled = slots.filter((slot) => slot.image);
  const missingAlt = filled.filter((slot) => slot.image && !slot.image.decorative && !slot.image.alt.trim()).length;
  const sectionLabel: Record<EditorSectionId, string> = { hero: "Hero", categories: "Category band", templates: "Featured templates", steps: "How it works", features: "Features", pricing: "Pricing", trust: "Trust", faq: "FAQ", contact: "Contact", cta: "Call to action", footer: "Footer", images: "Images" };
  const usageOf = (src: string) => {
    const here = slots.filter((slot) => slot.image?.src === src);
    return { here, savedDraft: savedDraftSources.has(src), published: publishedSources.has(src) };
  };
  const upload = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    try { await onUpload(file); } catch (cause) { notifyUploadFailure(cause); }
    finally { setUploading(false); if (fileRef.current) fileRef.current.value = ""; }
  };
  return <>
    <Group description={missingAlt ? `${missingAlt} image${missingAlt === 1 ? " needs" : "s need"} alt text or the decorative mark.` : "Choose a row to replace that image."} title={<>Images on the homepage <span className="ml-1 rounded-md bg-muted px-1.5 py-0.5 text-xs tabular-nums text-muted-foreground">{filled.length}</span></>}>
      <ul className="flex flex-col divide-y divide-border rounded-control border border-border">{filled.map((slot) => {
        const needsAlt = slot.image && !slot.image.decorative && !slot.image.alt.trim();
        return <li key={slot.key}><button className="flex w-full items-center gap-3 px-2.5 py-2 text-left hover:bg-muted/60 focus-visible:outline-2 focus-visible:outline-ring" onClick={() => onOpenSlot(slot)} type="button">
          <span className="h-11 w-16 shrink-0 overflow-hidden rounded-[6px] border border-border bg-muted"><img alt="" className="size-full object-cover" loading="lazy" src={slot.image!.src} /></span>
          <span className="min-w-0 grow"><span className="block truncate text-sm font-semibold text-foreground">{sectionLabel[slot.section]} · {slot.label}</span><span className={`block truncate text-xs ${needsAlt ? "font-medium text-warning" : "text-muted-foreground"}`}>{needsAlt ? "Missing alt text" : slot.image!.decorative ? "Decorative" : slot.image!.alt}</span></span>
          <span className="shrink-0 text-xs font-semibold text-brass">Change</span>
        </button></li>;
      })}</ul>
    </Group>
    <Group actions={<><input accept={HOMEPAGE_UPLOAD_TYPES.join(",")} className="sr-only" onChange={(event) => void upload(event.target.files?.[0])} ref={fileRef} tabIndex={-1} type="file" /><Button disabled={uploading} onClick={() => fileRef.current?.click()} size="sm" variant="secondary">{uploading ? <Loader2 className="animate-spin" size={14} /> : <Upload size={14} />}{uploading ? "Uploading…" : "Upload"}</Button></>}
      description="An image used by the draft or the published homepage cannot be deleted. Replace it everywhere first." title={<>Uploaded images <span className="ml-1 rounded-md bg-muted px-1.5 py-0.5 text-xs tabular-nums text-muted-foreground">{media.length}</span></>}>
      {mediaError && <p className="rounded-control border border-danger/30 bg-danger-soft px-3 py-2 text-sm text-danger" role="alert">{mediaError}</p>}
      {media.length ? <ul className="flex flex-col gap-2">{media.map((item) => {
        const usage = usageOf(item.src);
        const places = [
          ...(usage.here.length ? [`This draft: ${usage.here.map((slot) => `${sectionLabel[slot.section]} · ${slot.label}`).join(", ")}`] : []),
          ...(usage.savedDraft && !usage.here.length ? ["Saved draft"] : []),
          ...(usage.published ? ["Published homepage"] : []),
        ];
        const inUse = places.length > 0;
        return <li className="flex items-center gap-3 rounded-control border border-border px-2.5 py-2" key={item.id}>
          <span className="h-11 w-16 shrink-0 overflow-hidden rounded-[6px] border border-border bg-muted"><img alt="" className="size-full object-cover" loading="lazy" src={item.src} /></span>
          <div className="min-w-0 grow">
            <p className="truncate text-sm font-semibold text-foreground">{item.fileName}</p>
            <p className="truncate text-xs text-muted-foreground">{item.width}×{item.height} · {formatBytes(item.sizeBytes)} · {inUse ? <span className="text-foreground">Used in {places.join(" · ")}</span> : "Not used"}</p>
          </div>
          <button aria-label={`Delete ${item.fileName}`} className="inline-flex size-8 shrink-0 items-center justify-center rounded-control text-muted-foreground hover:bg-muted hover:text-danger disabled:pointer-events-none disabled:opacity-35" disabled={inUse} onClick={() => onDelete(item)} title={inUse ? "In use: replace it first" : `Delete ${item.fileName}`} type="button"><Trash2 size={15} /></button>
        </li>;
      })}</ul> : <p className="text-sm text-muted-foreground">No uploads yet. Upload here or from any image's Change image button.</p>}
    </Group>
  </>;
}
