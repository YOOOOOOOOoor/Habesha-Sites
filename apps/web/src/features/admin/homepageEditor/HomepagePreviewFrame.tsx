import { useEffect, useState } from "react";
import type { HomepageContent } from "@habesha/contracts";
import { HomePage } from "@/routes/HomePage";
import { MarketingAccountStatusOverride } from "@/features/marketing/home/MarketingSiteHeader";

/** Messages between the Home page editor and its preview frame (same origin only). */
export type PreviewMessage =
  | { type: "homepage-preview:content"; content: HomepageContent }
  | { type: "homepage-preview:scroll"; anchor: string }
  | { type: "homepage-preview:ready" };

/**
 * The editor's live preview, loaded in an iframe so the page's responsive layout follows the frame's
 * width (desktop, tablet, mobile). It renders the real public homepage with the editor's unsaved
 * content, as a signed-out visitor sees it. Links do not navigate away from the preview.
 */
export function HomepagePreviewFrame() {
  const [content, setContent] = useState<HomepageContent>();
  useEffect(() => {
    const onMessage = (event: MessageEvent<PreviewMessage>) => {
      if (event.origin !== window.location.origin || event.source !== window.parent) return;
      const message = event.data;
      if (message?.type === "homepage-preview:content") setContent(message.content);
      if (message?.type === "homepage-preview:scroll") {
        const target = message.anchor === "footer" ? document.querySelector("footer") : document.getElementById(message.anchor);
        target?.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    };
    // Keep visitors' clicks inside the preview: in-page anchors scroll, everything else is ignored.
    const onClick = (event: MouseEvent) => {
      const link = (event.target as Element | null)?.closest?.("a[href]");
      if (!link) return;
      const href = link.getAttribute("href") ?? "";
      event.preventDefault();
      event.stopPropagation();
      const hash = /^\/?#(.+)$/u.exec(href)?.[1];
      if (hash) document.getElementById(decodeURIComponent(hash))?.scrollIntoView({ behavior: "smooth", block: "start" });
    };
    window.addEventListener("message", onMessage);
    document.addEventListener("click", onClick, true);
    window.parent.postMessage({ type: "homepage-preview:ready" } satisfies PreviewMessage, window.location.origin);
    return () => { window.removeEventListener("message", onMessage); document.removeEventListener("click", onClick, true); };
  }, []);
  useEffect(() => { document.title = "Home page preview"; }, []);
  if (!content) return <div aria-busy="true" className="grid min-h-screen place-items-center text-sm text-muted-foreground" role="status">Loading preview…</div>;
  return <MarketingAccountStatusOverride.Provider value="unauthenticated"><HomePage previewContent={content} /></MarketingAccountStatusOverride.Provider>;
}
