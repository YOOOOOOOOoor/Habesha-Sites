import { useEffect, useRef, useState } from "react";
import { ImagePlus, LoaderCircle, X } from "lucide-react";
import { freeDraftLimitMessage, SeePlansLink } from "@/features/customer/freeDraftLimits";
import { guidance } from "@/content/guidance";

const MiB = 1024 * 1024;
const DEFAULT_MAX_UPLOAD_BYTES = 5 * MiB;

export type CatalogLibraryImage = { url: string; label: string; alt?: string };
export type CatalogImageChoice = { url: string; alt: string };

/**
 * One picker for every photo slot of the catalog studios: the current photo, this website's (or
 * template's) uploads, a fresh upload, the template's own photo library and the description that
 * screen readers announce. `uploadsOnly` hides the library for slots that must hold an uploaded file
 * (e-commerce product photos are stored as this website's media).
 */
export function CatalogImagePicker({ title, intro, current, currentAlt, uploads, library, resolve, onUpload, removable, onChoose, onRemove, onClose, uploadsOnly, skinClass, maxUploadBytes = DEFAULT_MAX_UPLOAD_BYTES }: {
  title: string;
  /** The largest image this account may upload: 5 MB, or less on the free plan. */
  maxUploadBytes?: number;
  intro?: string;
  current?: string;
  currentAlt?: string;
  uploads: CatalogLibraryImage[];
  library: CatalogLibraryImage[];
  resolve: (url: string) => string;
  onUpload?: (file: File) => Promise<CatalogLibraryImage>;
  removable?: boolean;
  onChoose: (choice: CatalogImageChoice) => void;
  onRemove?: () => void;
  onClose: () => void;
  uploadsOnly?: boolean;
  skinClass: string;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [selected, setSelected] = useState<string | undefined>(current);
  const [alt, setAlt] = useState(currentAlt ?? "");
  const [uploading, setUploading] = useState(false);
  // Upload errors stay inline: this is a modal <dialog> in the top layer, which would hide (and make inert) any toast.
  const [error, setError] = useState("");
  const [upgrade, setUpgrade] = useState(false);
  const [added, setAdded] = useState<CatalogLibraryImage[]>([]);
  useEffect(() => { const dialog = dialogRef.current; if (dialog && !dialog.open) dialog.showModal(); }, []);
  const all = [...added, ...uploads.filter((entry) => !added.some((item) => item.url === entry.url))];
  const known = [...all, ...library];
  const choose = (image: CatalogLibraryImage) => {
    const previousDefault = known.find((entry) => entry.url === selected);
    setSelected(image.url);
    if (!alt.trim() || alt === previousDefault?.alt || alt === previousDefault?.label) setAlt(image.alt ?? image.label);
  };
  const upload = async (file?: File) => {
    if (!file || !onUpload) return;
    if (!/^image\/(jpeg|png|webp)$/u.test(file.type)) { setError("Choose a JPEG, PNG or WebP image."); return; }
    if (file.size > maxUploadBytes) { setError(maxUploadBytes < DEFAULT_MAX_UPLOAD_BYTES ? guidance.freePlan.imageTooLarge(maxUploadBytes / MiB) : "Images can be up to 5 MB."); setUpgrade(maxUploadBytes < DEFAULT_MAX_UPLOAD_BYTES); return; }
    setUploading(true); setError(""); setUpgrade(false);
    try { const image = await onUpload(file); setAdded((list) => [image, ...list]); setSelected(image.url); setAlt((value) => value.trim() ? value : image.alt ?? ""); }
    catch (cause) { const limit = freeDraftLimitMessage(cause); setUpgrade(Boolean(limit)); setError(limit ?? (cause instanceof Error ? cause.message : "The image could not be uploaded.")); }
    finally { setUploading(false); }
  };
  const canUse = Boolean(selected && alt.trim());
  const tile = (image: CatalogLibraryImage) => <button type="button" key={image.url} className="ts-pick-tile" aria-pressed={selected === image.url} onClick={() => choose(image)} title={image.label}>
    <img src={resolve(image.url)} alt="" loading="lazy" /><span>{image.label}</span>
  </button>;
  return <dialog ref={dialogRef} className={`ts-pick cs-pick ${skinClass}`} aria-labelledby="cs-pick-title" onCancel={(event) => { event.preventDefault(); onClose(); }}>
    <header className="ts-pick-head">
      <div><h2 id="cs-pick-title">{title}</h2>{intro && <p>{intro}</p>}</div>
      <button type="button" className="ts-icon" onClick={onClose} aria-label="Close without changing the photo"><X size={18} aria-hidden="true" /></button>
    </header>
    <div className="ts-pick-body">
      <div className="ts-pick-current">{selected ? <img src={resolve(selected)} alt="" /> : <span>No photo chosen</span>}</div>
      <div className="ts-pick-side">
        {onUpload && <label className="ts-pick-upload">{uploading ? <LoaderCircle className="ts-spin" size={18} aria-hidden="true" /> : <ImagePlus size={18} aria-hidden="true" />}<span>{uploading ? "Uploading…" : "Upload a photo"}<small>JPEG, PNG or WebP, up to {maxUploadBytes / MiB} MB</small></span><input type="file" accept="image/jpeg,image/png,image/webp" className="ts-sr" disabled={uploading} onChange={(event) => { const file = event.currentTarget.files?.[0]; event.currentTarget.value = ""; void upload(file); }} /></label>}
        {error && <p className="ts-error" role="alert">{error}{upgrade && <> <SeePlansLink/></>}</p>}
        <label className="ts-field"><span>Describe the photo</span><input value={alt} maxLength={300} onChange={(event) => setAlt(event.target.value)} placeholder="What is in the picture?" /><small>Read aloud to visitors who use screen readers. Required.</small></label>
        {uploadsOnly && <p className="cs-pick-note">Product photos must be uploaded files, so they travel with the store.</p>}
      </div>
    </div>
    {all.length > 0 && <section className="ts-pick-section"><h3>Your uploads</h3><div className="ts-pick-grid">{all.map(tile)}</div></section>}
    {!uploadsOnly && library.length > 0 && <section className="ts-pick-section"><h3>Template photo library</h3><div className="ts-pick-grid">{library.map(tile)}</div></section>}
    {uploadsOnly && all.length === 0 && <p className="ts-pick-section cs-pick-empty">No uploads yet. Upload a JPEG, PNG or WebP above.</p>}
    <footer className="ts-pick-foot">
      {removable && current && onRemove && <button type="button" className="ts-btn ts-btn--danger" onClick={onRemove}>Remove photo</button>}
      <span className="ts-gap" />
      <button type="button" className="ts-btn" onClick={onClose}>Cancel</button>
      <button type="button" className="ts-btn ts-btn--primary" disabled={!canUse} onClick={() => selected && onChoose({ url: selected, alt: alt.trim() })}>Use this photo</button>
    </footer>
  </dialog>;
}
