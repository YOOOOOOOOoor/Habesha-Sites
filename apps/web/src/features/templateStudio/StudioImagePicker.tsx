import { useEffect, useRef, useState } from "react";
import { ImagePlus, LoaderCircle, X } from "lucide-react";
import { freeDraftLimitMessage, SeePlansLink } from "@/features/customer/freeDraftLimits";
import { guidance } from "@/content/guidance";

const MiB = 1024 * 1024;
const DEFAULT_MAX_UPLOAD_BYTES = 5 * MiB;

export type StudioLibraryImage = { url: string; label: string; alt?: string };

/** Bundled photography every café template may use, in admin defaults and customer websites alike. */
export const studioCuratedImages: StudioLibraryImage[] = [
  ["hero-bakery", "Bakery window", "A bakery window full of fresh pastries."],
  ["bakery-counter", "Pastry counter", "Pastries arranged in a bright café display counter."],
  ["coffee-and-pastry", "Coffee & pastry", "A cup of coffee served beside a pastry."],
  ["croissant", "Croissant", "A golden butter croissant."],
  ["almond-croissants", "Almond croissants", "Almond croissants dusted with sugar."],
  ["cinnamon-rolls", "Cinnamon rolls", "Freshly baked cinnamon rolls."],
  ["artisan-bread", "Artisan bread", "Freshly sliced bread arranged in a basket."],
  ["chocolate-cake", "Chocolate cake", "A slice of layered chocolate cake."],
  ["fruit-tart", "Fruit tart", "A fruit tart topped with fresh berries."],
  ["pastry-shelves", "Pastry shelves", "Shelves lined with breads and pastries."],
  ["baker-workspace", "Baker at work", "A baker working at a floured counter."],
  ["bakery-preparation", "Preparation", "Dough being prepared on a work table."],
].map(([file, label, alt]) => ({ url: `/assets/templates/butter-crumb/${file}.webp`, label: label!, alt }))
  .concat([{ url: "/assets/ethiopian-coffee-ceremony.webp", label: "Coffee ceremony", alt: "Traditional Ethiopian coffee ceremony with a jebena and coffee beans." }]);

export type StudioImageChoice = { url: string; alt: string };

/**
 * One picker for every photo slot: current photo, the shared library, this site's (or template's)
 * uploads, a fresh upload and the description visitors' screen readers hear.
 */
export function StudioImagePicker({ title, intro, current, currentAlt, uploads, resolve, onUpload, removable, onChoose, onRemove, onClose, round, maxUploadBytes = DEFAULT_MAX_UPLOAD_BYTES }: {
  title: string;
  /** The largest image this account may upload: 5 MB, or less on the free plan. */
  maxUploadBytes?: number;
  intro?: string;
  current?: string;
  currentAlt?: string;
  uploads: StudioLibraryImage[];
  resolve: (url: string) => string;
  onUpload?: (file: File) => Promise<StudioLibraryImage>;
  removable?: boolean;
  onChoose: (choice: StudioImageChoice) => void;
  onRemove?: () => void;
  onClose: () => void;
  round?: boolean;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [selected, setSelected] = useState<string | undefined>(current);
  const [alt, setAlt] = useState(currentAlt ?? "");
  const [uploading, setUploading] = useState(false);
  // Upload errors stay inline: this is a modal <dialog> in the top layer, which would hide (and make inert) any toast.
  const [error, setError] = useState("");
  const [upgrade, setUpgrade] = useState(false);
  const [added, setAdded] = useState<StudioLibraryImage[]>([]);
  useEffect(() => { const dialog = dialogRef.current; if (dialog && !dialog.open) dialog.showModal(); }, []);
  const all = [...added, ...uploads.filter((entry) => !added.some((item) => item.url === entry.url))];
  const choose = (image: StudioLibraryImage) => { setSelected(image.url); if (!alt.trim() || alt === all.concat(studioCuratedImages).find((entry) => entry.url === selected)?.alt) setAlt(image.alt ?? image.label); };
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
  const tile = (image: StudioLibraryImage) => <button type="button" key={image.url} className="ts-pick-tile" aria-pressed={selected === image.url} onClick={() => choose(image)} title={image.label}>
    <img src={resolve(image.url)} alt="" loading="lazy" /><span>{image.label}</span>
  </button>;
  return <dialog ref={dialogRef} className={`ts-pick${round ? " ts-pick--round" : ""}`} aria-labelledby="ts-pick-title" onCancel={(event) => { event.preventDefault(); onClose(); }}>
    <header className="ts-pick-head">
      <div><h2 id="ts-pick-title">{title}</h2>{intro && <p>{intro}</p>}</div>
      <button type="button" className="ts-icon" onClick={onClose} aria-label="Close without changing the photo"><X size={18} /></button>
    </header>
    <div className="ts-pick-body">
      <div className="ts-pick-current">{selected ? <img src={resolve(selected)} alt="" /> : <span>No photo chosen</span>}</div>
      <div className="ts-pick-side">
        {onUpload && <label className="ts-pick-upload">{uploading ? <LoaderCircle className="ts-spin" size={18} /> : <ImagePlus size={18} />}<span>{uploading ? "Uploading…" : "Upload a photo"}<small>JPEG, PNG or WebP, up to {maxUploadBytes / MiB} MB</small></span><input type="file" accept="image/jpeg,image/png,image/webp" className="ts-sr" disabled={uploading} onChange={(event) => { const file = event.currentTarget.files?.[0]; event.currentTarget.value = ""; void upload(file); }} /></label>}
        {error && <p className="ts-error" role="alert">{error}{upgrade && <> <SeePlansLink/></>}</p>}
        <label className="ts-field"><span>Describe the photo</span><input value={alt} maxLength={300} onChange={(event) => setAlt(event.target.value)} placeholder="What is in the picture?" /><small>Read aloud to visitors who use screen readers. Required.</small></label>
      </div>
    </div>
    {all.length > 0 && <section className="ts-pick-section"><h3>Your uploads</h3><div className="ts-pick-grid">{all.map(tile)}</div></section>}
    <section className="ts-pick-section"><h3>Photo library</h3><div className="ts-pick-grid">{studioCuratedImages.map(tile)}</div></section>
    <footer className="ts-pick-foot">
      {removable && current && onRemove && <button type="button" className="ts-btn ts-btn--danger" onClick={onRemove}>Remove photo</button>}
      <span className="ts-gap" />
      <button type="button" className="ts-btn" onClick={onClose}>Cancel</button>
      <button type="button" className="ts-btn ts-btn--primary" disabled={!canUse} onClick={() => selected && onChoose({ url: selected, alt: alt.trim() })}>Use this photo</button>
    </footer>
  </dialog>;
}
