import { Component, useCallback, useEffect, useLayoutEffect, useRef, useState, type ErrorInfo, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { collectCafePreviewStylesheets, createCafePreviewDocument } from "@/templates/cafe/previewDocument";
import type { PublicRendererComponent, PublicRendererContext } from "@/templates/rendererRegistry";

/** Real viewport widths: the site lays itself out at each one, so every breakpoint shows as published. */
export const catalogDevices = {
  desktop: { width: 1280, label: "Desktop" },
  tablet: { width: 820, label: "Tablet" },
  mobile: { width: 390, label: "Phone" },
} as const;
export type CatalogDevice = keyof typeof catalogDevices;

class PreviewBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(_error: Error, _info: ErrorInfo) { /* The editor stays usable when one preview render fails. */ }
  render() { return this.state.failed ? <div role="alert" style={{ padding: 24, font: "14px system-ui", color: "#7f1d1d" }}>This page could not be previewed. Keep editing or reload to try again.</div> : this.props.children; }
}

/**
 * The real public renderer inside an isolated same-origin document, laid out at the chosen device width
 * and scaled to the panel. Links inside the site stay inside the preview; switching editor sections
 * moves the preview to that section's page and scrolls to its anchor.
 */
export function CatalogPreview({ renderer: Renderer, buildContext, basePath, device, focusPath, focusAnchor, focusVersion, onScale, label }: {
  renderer: PublicRendererComponent;
  /** Builds the renderer context for a full preview path such as `/site/<slug>/menu`. */
  buildContext: (path: string, navigate: (path: string) => void) => PublicRendererContext;
  basePath: string;
  device: CatalogDevice;
  /** Site-relative page for the current editor section ("/" is home). */
  focusPath: string;
  focusAnchor?: string;
  focusVersion: number;
  onScale?: (scale: number) => void;
  label: string;
}) {
  const stageRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [body, setBody] = useState<HTMLElement | null>(null);
  const [documentHtml, setDocumentHtml] = useState("");
  const target = `${basePath}${focusPath === "/" ? "" : focusPath}`;
  const [routePath, setRoutePath] = useState(target);
  const pendingHash = useRef<string | undefined>(focusAnchor);
  useEffect(() => setDocumentHtml(createCafePreviewDocument(collectCafePreviewStylesheets(document), `${window.location.origin}/`)), []);
  useLayoutEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const measure = () => setSize({ width: stage.clientWidth, height: stage.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(stage);
    return () => observer.disconnect();
  }, []);
  const width = catalogDevices[device].width;
  const scale = size.width ? Math.min(1, size.width / width) : 1;
  useEffect(() => { onScale?.(scale); }, [onScale, scale]);

  const scrollTo = useCallback((id?: string) => {
    if (!body) return;
    const doc = body.ownerDocument;
    const scroller = doc.scrollingElement ?? doc.documentElement;
    const element = id ? doc.getElementById(id) : null;
    const top = element ? element.getBoundingClientRect().top + scroller.scrollTop - 12 : 0;
    scroller.scrollTo({ top: Math.max(0, top), behavior: element ? "smooth" : "auto" });
  }, [body]);

  // An editor section switch moves the preview to that section's page and anchor.
  useEffect(() => {
    pendingHash.current = focusAnchor;
    if (routePath !== target) { setRoutePath(target); return; }
    const timer = window.setTimeout(() => scrollTo(focusAnchor), 160);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusVersion, target, focusAnchor, body, device]);
  // After any page change, scroll to the requested anchor (or the top).
  useEffect(() => {
    const timer = window.setTimeout(() => { scrollTo(pendingHash.current); pendingHash.current = undefined; }, 160);
    return () => window.clearTimeout(timer);
  }, [routePath, scrollTo]);

  const navigate = useCallback((next: string) => {
    const url = new URL(next, window.location.origin);
    pendingHash.current = url.hash ? decodeURIComponent(url.hash.slice(1)) : undefined;
    setRoutePath(url.pathname.replace(/\/$/u, "") || basePath);
  }, [basePath]);

  // Links inside the preview stay inside the preview; links that leave the site do nothing here.
  useEffect(() => {
    if (!body) return;
    const doc = body.ownerDocument;
    const onClick = (event: MouseEvent) => {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const ElementType = doc.defaultView?.Element;
      if (!ElementType || !(event.target instanceof ElementType)) return;
      const anchor = event.target.closest<HTMLAnchorElement>("a[href]");
      if (!anchor) return;
      const raw = anchor.getAttribute("href") ?? "";
      event.preventDefault();
      if (raw.startsWith("#")) { scrollTo(decodeURIComponent(raw.slice(1))); return; }
      let url: URL;
      try { url = new URL(raw, `${window.location.origin}${routePath}`); } catch { return; }
      if (url.origin !== window.location.origin || (url.pathname !== basePath && !url.pathname.startsWith(`${basePath}/`))) return;
      const nextPath = url.pathname.replace(/\/$/u, "") || basePath;
      if (nextPath === routePath) { scrollTo(url.hash ? decodeURIComponent(url.hash.slice(1)) : undefined); return; }
      pendingHash.current = url.hash ? decodeURIComponent(url.hash.slice(1)) : undefined;
      setRoutePath(nextPath);
    };
    doc.addEventListener("click", onClick, true);
    return () => doc.removeEventListener("click", onClick, true);
  }, [body, basePath, routePath, scrollTo]);

  const frameHeight = size.height ? size.height / scale : 800;
  return <div ref={stageRef} className="ts-stage">
    <div className="ts-frame-wrap" style={{ width: width * scale, height: size.height || undefined }}>
      {documentHtml && <iframe
        key={documentHtml.length}
        title={label}
        aria-label={label}
        sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"
        srcDoc={documentHtml}
        onLoad={(event) => setBody(event.currentTarget.contentDocument?.body ?? null)}
        style={{ width, height: frameHeight, transform: `scale(${scale})`, transformOrigin: "0 0", border: 0, display: "block", background: "#fff" }}
      />}
      {!body && <p className="ts-stage-loading" role="status">Loading preview…</p>}
    </div>
    {body && createPortal(<PreviewBoundary key={routePath}><Renderer context={buildContext(routePath, navigate)} /></PreviewBoundary>, body)}
  </div>;
}
