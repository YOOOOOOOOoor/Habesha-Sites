import { Component, useEffect, useMemo, useRef, useState, type ComponentType, type ErrorInfo, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { PublicRendererContext } from "../rendererRegistry";
import { collectCafePreviewStylesheets, createCafePreviewDocument } from "../cafe/previewDocument";

class PreviewErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(_error: Error, _info: ErrorInfo) { /* Keep the editor usable if preview content fails. */ }
  render() { return this.state.failed ? <div role="alert" style={{ padding: 24, color: "#7f1d1d", font: "14px system-ui" }}>This page could not be previewed.</div> : this.props.children; }
}

export function TemplatePreviewFrame({ renderer: Renderer, context, width, height, label }: {
  renderer: ComponentType<{ context: PublicRendererContext }>;
  context: PublicRendererContext;
  width: number;
  height: number;
  label: string;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [availableWidth, setAvailableWidth] = useState(0);
  const [frameBody, setFrameBody] = useState<HTMLElement | null>(null);
  const [stylesheets, setStylesheets] = useState("");
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const observer = new ResizeObserver(([entry]) => setAvailableWidth(entry?.contentRect.width ?? container.clientWidth));
    observer.observe(container);
    setAvailableWidth(container.clientWidth);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    setStylesheets(collectCafePreviewStylesheets(document));
  }, []);
  const documentMarkup = useMemo(() => createCafePreviewDocument(stylesheets), [stylesheets]);
  const scale = availableWidth > 0 ? Math.min(1, availableWidth / width) : 1;

  return <div ref={containerRef} className="min-w-0 w-full overflow-hidden" data-preview-viewport-width={width} data-preview-viewport-height={height}>
    <div className="relative mx-auto overflow-hidden border border-[#e4e8df] bg-white shadow-sm" style={{ width: width * scale, height: height * scale }}>
      <iframe aria-label={label} className="absolute left-0 top-0 block origin-top-left border-0 bg-white" onLoad={(event) => setFrameBody(event.currentTarget.contentDocument?.body ?? null)} sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox" srcDoc={documentMarkup} style={{ width, height, transform: `scale(${scale})` }} title={label} />
      {frameBody && createPortal(<PreviewErrorBoundary><Renderer context={context}/></PreviewErrorBoundary>, frameBody)}
    </div>
  </div>;
}

/** Backwards-compatible name for existing restaurant preview callers. */
export const RestaurantPreviewFrame = TemplatePreviewFrame;
