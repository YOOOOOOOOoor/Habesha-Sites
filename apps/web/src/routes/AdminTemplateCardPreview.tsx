import { useEffect, useState, type ReactNode } from "react";
import type { CatalogTemplate } from "@habesha/contracts";
import { LiveTemplatePreview } from "@/features/marketing/LiveTemplatePreview";
import { GeneratedTemplateThumbnail } from "@/features/admin/GeneratedTemplateThumbnail";
import { TemplateCardImage, templateCardImage } from "@/templates/templateCardImages";

/**
 * Live template previews are full website renders, so the library mounts them only while a card is
 * on (or near) the screen, and never more than MAX_MOUNTED_PREVIEWS at once. Cards beyond the limit
 * wait in a queue and take the next free slot when another card scrolls away.
 */
const MAX_MOUNTED_PREVIEWS = 6;
type PreviewSlot = { grant(): void };
const mountedSlots = new Set<PreviewSlot>();
const waitingSlots: PreviewSlot[] = [];

function requestSlot(slot: PreviewSlot) {
  if (mountedSlots.has(slot) || waitingSlots.includes(slot)) return;
  if (mountedSlots.size < MAX_MOUNTED_PREVIEWS) {
    mountedSlots.add(slot);
    slot.grant();
  } else waitingSlots.push(slot);
}

function releaseSlot(slot: PreviewSlot) {
  const waitingIndex = waitingSlots.indexOf(slot);
  if (waitingIndex >= 0) waitingSlots.splice(waitingIndex, 1);
  if (!mountedSlots.delete(slot)) return;
  const next = waitingSlots.shift();
  if (next) {
    mountedSlots.add(next);
    next.grant();
  }
}

/** True while the element is near the viewport and holds one of the shared preview slots. */
function useVisiblePreviewSlot(element: HTMLElement | null) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    if (!element || typeof IntersectionObserver === "undefined") return;
    const slot: PreviewSlot = { grant: () => setMounted(true) };
    const observer = new IntersectionObserver(([entry]) => {
      if (entry?.isIntersecting) requestSlot(slot);
      else {
        releaseSlot(slot);
        setMounted(false);
      }
    }, { rootMargin: "160px 0px" });
    observer.observe(element);
    return () => {
      observer.disconnect();
      releaseSlot(slot);
    };
  }, [element]);
  return mounted;
}

function useElementWidth(element: HTMLElement | null) {
  const [width, setWidth] = useState(0);
  useEffect(() => {
    if (!element || typeof ResizeObserver === "undefined") return;
    const update = () => setWidth(element.clientWidth);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, [element]);
  return width;
}

function PreviewFrame({ name, background, children }: { name: string; background?: string; children: (state: { mounted: boolean; width: number }) => ReactNode }) {
  const [element, setElement] = useState<HTMLDivElement | null>(null);
  const mounted = useVisiblePreviewSlot(element);
  const width = useElementWidth(element);
  return <div aria-label={`${name} visual thumbnail`} className="relative aspect-[16/10] w-full overflow-hidden border-b border-border bg-muted" ref={setElement} role="img">
    {!mounted && <div aria-hidden="true" className="absolute inset-0 animate-pulse motion-reduce:animate-none" style={background ? { background } : undefined}/>}
    {mounted && <div aria-hidden="true" className="pointer-events-none absolute inset-0 select-none" inert>{children({ mounted, width })}</div>}
  </div>;
}

/** Real built-in template, rendered at desktop width and scaled to the card, like the homepage gallery. */
export function CatalogTemplateCardPreview({ template, background }: { template: CatalogTemplate; background?: string }) {
  const cardImage = templateCardImage(template);
  // The four built-in Café & Bakery templates show a static capture of their real hero; the rest stay live.
  // The library names every thumbnail "<name> visual thumbnail", so the image sits inside the same labelled frame.
  if (cardImage) return <div aria-label={`${template.displayName} visual thumbnail`} className="relative aspect-[16/10] w-full overflow-hidden border-b border-border bg-muted" role="img"><TemplateCardImage image={cardImage}/></div>;
  return <PreviewFrame background={background} name={template.displayName}>
    {() => <LiveTemplatePreview isolateRestaurant={template.category === "restaurant"} template={template}/>}
  </PreviewFrame>;
}

/** Real generated design, rendered through the same shared renderer the generated thumbnail uses. */
export function GeneratedTemplateCardPreview({ templateId, name, designConfig, visible, background }: { templateId: string; name: string; designConfig: unknown; visible: boolean; background?: string }) {
  return <PreviewFrame background={background} name={name}>
    {({ width }) => width > 0 && <GeneratedTemplateThumbnail designConfig={designConfig} displayName={name} heightClass="h-full" isVisible={visible} scale={width / 1200} templateId={templateId}/>}
  </PreviewFrame>;
}
