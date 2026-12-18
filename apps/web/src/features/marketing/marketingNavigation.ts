/** The homepage's Templates section, the only templates gallery (the old /templates page redirects there). */
export const TEMPLATES_SECTION_ID = "templates";
/**
 * Router state that asks the homepage to scroll to the Templates section. Links carry it with `to="/"`,
 * so the address bar never shows a #templates hash; the homepage clears the state once it has scrolled.
 */
export const TEMPLATES_SECTION_STATE: Readonly<{ scrollToHomepageSection: string }> = { scrollToHomepageSection: TEMPLATES_SECTION_ID };
/** Section hashes that lead to the Templates section (`#examples` is its pre-v2 id); the homepage removes them from the URL. */
export const TEMPLATES_SECTION_HASHES: readonly string[] = ["#templates", "#examples"];

/**
 * The homepage address to show once it has scrolled to a requested section, or undefined to leave the
 * address alone. Scroll state is dropped and a Templates hash is removed; the query string is kept.
 */
export function homepageLocationAfterSectionScroll({ search, hash, fromState }: { search: string; hash: string; fromState: boolean }): { pathname: "/"; search: string; hash: string } | undefined {
  const templatesHash = TEMPLATES_SECTION_HASHES.includes(hash);
  if (!fromState && !templatesHash) return undefined;
  return { pathname: "/", search, hash: templatesHash ? "" : hash };
}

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
