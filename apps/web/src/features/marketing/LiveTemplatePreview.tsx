import { useEffect, useMemo, useRef, useState } from "react";
import type { CatalogTemplate } from "@habesha/contracts";
import { publicRendererRegistry, type PublicRendererContext } from "@/templates/rendererRegistry";
import { publicPreviewTemplate, templateRendererPreviewPath } from "@/templates/templatePreviewCatalog";
import { TemplatePreviewFrame } from "@/templates/restaurant/RestaurantPreviewFrame";
import "@/styles/liveTemplatePreview.css";

const VIRTUAL_VIEWPORT_WIDTH = 1200;

function buildPreviewContext(template: CatalogTemplate): PublicRendererContext {
  return {
    template,
    content: template.defaultContent,
    designConfiguration: template.defaultDesign,
    mode: "preview",
    media: { resolve: (source) => typeof source === "string" ? source : source.url },
    navigation: { path: templateRendererPreviewPath(template), navigate() {} },
    actions: {},
  };
}

/** Render each live design at the same virtual desktop width and scale it uniformly. */
export function LiveTemplatePreview({ template, className = "", isolateRestaurant = false, isolateViewportOnMobile = false }: { template: CatalogTemplate; className?: string; isolateRestaurant?: boolean; isolateViewportOnMobile?: boolean }) {
  const frameRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.3);
  const [virtualHeight, setVirtualHeight] = useState(VIRTUAL_VIEWPORT_WIDTH);
  const [mobileViewport, setMobileViewport] = useState(false);
  const previewTemplate = useMemo(() => publicPreviewTemplate(template), [template]);
  const Renderer = publicRendererRegistry[previewTemplate.rendererKey];
  const context = useMemo(() => buildPreviewContext(previewTemplate), [previewTemplate]);
  const isolatedPreview = (isolateRestaurant && previewTemplate.category === "restaurant") || (isolateViewportOnMobile && mobileViewport);

  useEffect(() => {
    if (!isolateViewportOnMobile) return;
    const query = window.matchMedia("(max-width: 700px)");
    const update = () => setMobileViewport(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, [isolateViewportOnMobile]);

  useEffect(() => {
    const frame = frameRef.current;
    if (!frame) return;
    const update = () => {
      const width = frame.clientWidth;
      setScale(width / VIRTUAL_VIEWPORT_WIDTH);
      if (isolatedPreview && width > 0) setVirtualHeight(Math.max(1, Math.round(VIRTUAL_VIEWPORT_WIDTH * frame.clientHeight / width)));
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(frame);
    return () => observer.disconnect();
  }, [isolatedPreview]);

  return <div aria-hidden="true" className={`template-live-preview-frame ${className}`} ref={frameRef}>
    {Renderer && isolatedPreview
      ? <TemplatePreviewFrame height={virtualHeight} label={`${previewTemplate.displayName} template card preview`} renderer={Renderer} context={context} width={VIRTUAL_VIEWPORT_WIDTH} />
      : <div className="template-live-preview-stage" style={{ transform: `scale(${scale})` }}>{Renderer && <Renderer context={context} />}</div>}
  </div>;
}
