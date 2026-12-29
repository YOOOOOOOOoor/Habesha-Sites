import { Component, useEffect, useRef, useState, type ComponentType, type ErrorInfo, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { CafeWebsiteAnyContent } from "@habesha/contracts";
import type { GeneratedTemplateDesignConfig } from "@habesha/contracts";
import { calculatePreviewScale, previewFrame } from "./previewScale";
import { resolvePreviewInternalPath } from "./previewNavigation";
import { collectCafePreviewStylesheets, createCafePreviewDocument } from "./previewDocument";
import { PublicReviewsPreview } from "@/features/customer/PublicEngagement";

class PreviewErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(_error: Error, _info: ErrorInfo) { /* The fallback keeps the editor usable if preview content fails. */ }
  render() {
    return this.state.failed ? <div role="alert" style={{ padding: 24, color: "#7f1d1d", font: "14px system-ui" }}>This page could not be previewed. Refresh to try again.</div> : this.props.children;
  }
}

/** Where an editor wants the preview to go: ids on the home page, the most exact first ("home" is the top). A new version repeats the jump. */
export type PreviewFocus = { ids: readonly string[]; version: number };

export function CafePreviewFrame({
  renderer: Renderer,
  content,
  routePath,
  basePath,
  mediaBasePath,
  width,
  label,
  viewportHeight,
  onNavigate,
  animated = false,
  platformBrandingEnabled,
  generatedDesignConfig,
  focus,
}: {
  renderer: ComponentType<{ content: CafeWebsiteAnyContent; mediaBasePath?: string; routePath?: string; onNavigate?: (path: string) => void; viewportWidth?: number; previewWindow?: Window; fetchRatings?: boolean; platformBrandingEnabled?: boolean; generatedDesignConfig?: GeneratedTemplateDesignConfig; previewReviews?: ReactNode }>;
  content: CafeWebsiteAnyContent;
  routePath?: string;
  basePath: string;
  mediaBasePath?: string;
  width: number;
  label: string;
  viewportHeight: number;
  onNavigate: (path: string) => void;
  animated?: boolean;
  platformBrandingEnabled?: boolean;
  generatedDesignConfig?: GeneratedTemplateDesignConfig;
  focus?: PreviewFocus;
}) {
  const [frameBody, setFrameBody] = useState<HTMLElement | null>(null);
  const [availableWidth, setAvailableWidth] = useState(0);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(false);
  const [previewDocument, setPreviewDocument] = useState(() => createCafePreviewDocument(""));
  const containerRef = useRef<HTMLDivElement>(null);
  useEffect(() => setPreviewDocument(createCafePreviewDocument(collectCafePreviewStylesheets(document), `${window.location.origin}/`)), []);
  useEffect(() => {
    if (!animated) return;
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    const updatePreference = () => setPrefersReducedMotion(preference.matches);
    updatePreference();
    preference.addEventListener("change", updatePreference);
    return () => preference.removeEventListener("change", updatePreference);
  }, [animated]);
  const transition = animated && !prefersReducedMotion ? "width 380ms cubic-bezier(.22,1,.36,1), height 380ms cubic-bezier(.22,1,.36,1), transform 380ms cubic-bezier(.22,1,.36,1), margin-left 380ms cubic-bezier(.22,1,.36,1)" : undefined;
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const observer = new ResizeObserver(([entry]) => setAvailableWidth(entry?.contentRect.width ?? container.clientWidth));
    observer.observe(container);
    setAvailableWidth(container.clientWidth);
    return () => observer.disconnect();
  }, []);
  const navigatePreview = (path: string, addHistory = true) => {
    const previewWindow = frameBody?.ownerDocument.defaultView;
    const currentOrigin = previewWindow?.location.origin;
    if (!previewWindow || !currentOrigin) { onNavigate(path); return; }
    const nextPath = resolvePreviewInternalPath(new URL(path, currentOrigin).href, currentOrigin, basePath);
    if (!nextPath) return;
    if (addHistory && `${previewWindow.location.pathname}${previewWindow.location.search}${previewWindow.location.hash}` !== nextPath) {
      try { previewWindow.history.pushState({ previewRoute: true }, "", nextPath); }
      catch { /* The in-frame renderer still updates if this browser disallows srcdoc history entries. */ }
    }
    onNavigate(nextPath);
    const hash = new URL(nextPath, currentOrigin).hash;
    if (hash) requestAnimationFrame(() => {
      const target = frameBody.ownerDocument.getElementById(decodeURIComponent(hash.slice(1)));
      if (!target) return;
      // Scroll only the iframe's document scroller. scrollIntoView can also move
      // the parent editor in Chromium when the iframe is itself inside a scroller.
      const targetDocument = frameBody.ownerDocument;
      const scrollContainer = targetDocument.scrollingElement ?? targetDocument.documentElement;
      const marginTop = Number.parseFloat(targetDocument.defaultView?.getComputedStyle(target).scrollMarginTop ?? "0") || 0;
      const top = target.getBoundingClientRect().top + scrollContainer.scrollTop - marginTop;
      scrollContainer.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
    });
    else previewWindow.scrollTo(0, 0);
  };
  useEffect(() => {
    if (!frameBody) return;
    const document = frameBody.ownerDocument;
    const handleNavigation = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const ElementConstructor = document.defaultView?.Element;
      if (!ElementConstructor || !(event.target instanceof ElementConstructor)) return;
      const anchor = event.target.closest<HTMLAnchorElement>("a[href]");
      if (!anchor || anchor.hasAttribute("download") || (anchor.target && anchor.target !== "_self")) return;
      const currentOrigin = document.defaultView?.location.origin;
      if (!currentOrigin) return;
      const nextPath = resolvePreviewInternalPath(anchor.getAttribute("href") ?? anchor.href, currentOrigin, basePath);
      if (!nextPath) return;
      event.preventDefault();
      navigatePreview(nextPath);
    };
    const handleHistoryNavigation = () => {
      const previewWindow = document.defaultView;
      const currentOrigin = previewWindow?.location.origin;
      if (!previewWindow || !currentOrigin) return;
      const nextPath = resolvePreviewInternalPath(previewWindow.location.href, currentOrigin, basePath) ?? basePath;
      navigatePreview(nextPath, false);
    };
    document.addEventListener("click", handleNavigation, true);
    document.defaultView?.addEventListener("popstate", handleHistoryNavigation);
    return () => {
      document.removeEventListener("click", handleNavigation, true);
      document.defaultView?.removeEventListener("popstate", handleHistoryNavigation);
    };
  }, [basePath, frameBody, onNavigate]);
  useEffect(() => {
    if (!focus || !frameBody) return;
    const previewDocumentRef = frameBody.ownerDocument;
    onNavigate(basePath);
    // The home page may have to render first when the preview was on another page.
    const timer = window.setTimeout(() => {
      const scroller = previewDocumentRef.scrollingElement ?? previewDocumentRef.documentElement;
      const target = focus.ids.map((id) => previewDocumentRef.getElementById(id)).find(Boolean);
      // A section that is switched off is not on the page: stay where we are.
      if (!target && !focus.ids.includes("home")) return;
      const top = target && !focus.ids.includes("home") ? target.getBoundingClientRect().top + scroller.scrollTop - 12 : 0;
      scroller.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
    }, 140);
    return () => window.clearTimeout(timer);
    // Only a new request moves the preview, not every edit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus?.version, frameBody]);
  const scale = calculatePreviewScale(availableWidth, previewFrame.width);
  const viewportScale = Math.min(1, previewFrame.width / width);

  return <div ref={containerRef} className="relative min-w-0 w-full overflow-hidden" data-preview-scale={scale} data-preview-frame-width={previewFrame.width} data-preview-frame-height={previewFrame.height} data-preview-viewport-width={width} data-preview-viewport-height={viewportHeight}>
    <div className="relative mx-auto overflow-hidden bg-white" style={{ width: previewFrame.width * scale, height: previewFrame.height * scale, transition: animated ? transition : undefined }}>
    {status !== "ready" && <div className="absolute inset-0 z-10 grid place-items-center bg-white text-sm text-muted-foreground" role={status === "error" ? "alert" : "status"}>{status === "error" ? "Preview could not be loaded." : "Loading preview…"}</div>}
    <div style={{ position: "absolute", inset: 0, overflow: "hidden", display: "flex", justifyContent: "center", alignItems: "flex-start" }}>
      <iframe
        aria-label={label}
        className="block origin-top-left shrink-0 border-0 bg-white"
        onError={() => setStatus("error")}
        onLoad={(event) => {
          const body = event.currentTarget.contentDocument?.body ?? null;
          try { body?.ownerDocument.defaultView?.history.replaceState({ previewRoute: true }, "", routePath ?? basePath); }
          catch { /* srcdoc remains interactive even when a browser disallows its URL from being replaced. */ }
          setFrameBody(body);
          setStatus(body ? "ready" : "error");
        }}
        sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"
        srcDoc={previewDocument}
        style={{ width, height: viewportHeight, transform: `scale(${viewportScale * scale})`, transformOrigin: "top center", position: "absolute", left: "50%", marginLeft: `${-width / 2}px`, transition }}
        title={label}
      />
      {frameBody && createPortal(<PreviewErrorBoundary><Renderer content={content} fetchRatings={false} platformBrandingEnabled={platformBrandingEnabled} generatedDesignConfig={generatedDesignConfig} mediaBasePath={mediaBasePath} routePath={routePath} onNavigate={navigatePreview} viewportWidth={width} previewWindow={frameBody.ownerDocument.defaultView ?? undefined} previewReviews={<PublicReviewsPreview businessName={content.businessName} />} /></PreviewErrorBoundary>, frameBody)}
    </div>
    </div>
  </div>;
}
