import { Component, useCallback, useEffect, useLayoutEffect, useRef, useState, type ErrorInfo, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { CafeWebsiteContentV3 } from "@habesha/contracts";
import { BuiltInCafeRendererAdapter } from "@/templates/cafe/BuiltInCafeRendererAdapter";
import { collectCafePreviewStylesheets, createCafePreviewDocument } from "@/templates/cafe/previewDocument";
import { resolvePreviewInternalPath } from "@/templates/cafe/previewNavigation";

/** Real viewport widths: the site lays itself out at each one, so every breakpoint shows as published. */
export const studioDevices = {
  desktop: { width: 1280, label: "Desktop" },
  tablet: { width: 820, label: "Tablet" },
  mobile: { width: 390, label: "Phone" },
} as const;
export type StudioDevice = keyof typeof studioDevices;

class PreviewBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(_error: Error, _info: ErrorInfo) { /* The editor stays usable when one preview render fails. */ }
  render() { return this.state.failed ? <div role="alert" style={{ padding: 24, font: "14px system-ui", color: "#7f1d1d" }}>This page could not be previewed. Keep editing or reload to try again.</div> : this.props.children; }
}

/**
 * The live site inside an isolated same-origin document, rendered at the chosen device width and
 * scaled to fill the panel's width. The page scrolls inside the frame, so the preview has exactly one
 * scroll area and never clips.
 */
export function StudioPreview({ content, device, mediaBasePath, focusSection, focusVersion, onScale, label }: {
  content: CafeWebsiteContentV3;
  device: StudioDevice;
  mediaBasePath?: string;
  /** Section id (anchor) to bring into view; re-applied whenever focusVersion changes. */
  focusSection?: string;
  focusVersion: number;
  onScale?: (scale: number) => void;
  label: string;
}) {
  const stageRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [body, setBody] = useState<HTMLElement | null>(null);
  const [documentHtml, setDocumentHtml] = useState("");
  const basePath = `/site/${content.slug}`;
  const [routePath, setRoutePath] = useState(basePath);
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
  const width = studioDevices[device].width;
  const scale = size.width ? Math.min(1, size.width / width) : 1;
  useEffect(() => { onScale?.(scale); }, [onScale, scale]);

  const scrollToSection = useCallback((id?: string) => {
    if (!body || !id) return;
    const doc = body.ownerDocument;
    const scroller = doc.scrollingElement ?? doc.documentElement;
    const target = id === "home" ? null : doc.getElementById(id);
    const top = target ? target.getBoundingClientRect().top + scroller.scrollTop - 12 : 0;
    scroller.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
  }, [body]);

  // A section switch in the editor returns the preview to the home page and that section.
  useEffect(() => {
    if (routePath !== basePath) { setRoutePath(basePath); return; }
    const timer = window.setTimeout(() => scrollToSection(focusSection), 120);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusVersion, focusSection, body, device]);
  useEffect(() => {
    if (routePath !== basePath) return;
    const timer = window.setTimeout(() => scrollToSection(focusSection), 120);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routePath]);

  // Links inside the preview stay inside the preview.
  useEffect(() => {
    if (!body) return;
    const doc = body.ownerDocument;
    const onClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const ElementType = doc.defaultView?.Element;
      if (!ElementType || !(event.target instanceof ElementType)) return;
      const anchor = event.target.closest<HTMLAnchorElement>("a[href]");
      if (!anchor || anchor.target === "_blank" || anchor.hasAttribute("download")) return;
      const origin = doc.defaultView?.location.origin ?? window.location.origin;
      const next = resolvePreviewInternalPath(anchor.getAttribute("href") ?? anchor.href, origin, basePath);
      event.preventDefault();
      if (!next) return;
      const url = new URL(next, origin);
      if (url.pathname === new URL(routePath, origin).pathname && url.hash) { scrollToSection(decodeURIComponent(url.hash.slice(1))); return; }
      setRoutePath(next);
      doc.defaultView?.scrollTo(0, 0);
    };
    doc.addEventListener("click", onClick, true);
    return () => doc.removeEventListener("click", onClick, true);
  }, [body, basePath, routePath, scrollToSection]);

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
    {body && createPortal(<PreviewBoundary key={routePath}><BuiltInCafeRendererAdapter content={content} mediaBasePath={mediaBasePath} routePath={routePath} onNavigate={(path) => setRoutePath(path)} viewportWidth={width} previewWindow={body.ownerDocument.defaultView ?? undefined} fetchRatings={false} /></PreviewBoundary>, body)}
  </div>;
}
