/** Where "Templates" links lead: the homepage's Templates section (the old /templates page redirects here). */
export const TEMPLATES_SECTION_PATH = "/#templates";

export function handleMarketingAnchorClick(event: MouseEvent, documentRef: Document = document, windowRef: Window = window): void {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const target = event.target;
  if (!(target instanceof documentRef.defaultView!.Element)) return;
  const anchor = target.closest<HTMLAnchorElement>("a[href]");
  if (!anchor || anchor.hasAttribute("download") || (anchor.target && anchor.target !== "_self")) return;

  const destination = new URL(anchor.href, windowRef.location.href);
  if (destination.origin !== windowRef.location.origin || destination.pathname !== windowRef.location.pathname || destination.search !== windowRef.location.search || !destination.hash) return;
  const section = documentRef.getElementById(decodeURIComponent(destination.hash.slice(1)));
  if (!section) return;

  event.preventDefault();
  const reducedMotion = windowRef.matchMedia("(prefers-reduced-motion: reduce)").matches;
  section.scrollIntoView({ behavior: reducedMotion ? "auto" : "smooth", block: "start" });
}
