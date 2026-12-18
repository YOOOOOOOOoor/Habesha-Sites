import { resolvePreviewInternalPath } from "./cafe/previewNavigation";

/**
 * Where a link inside a public template preview leads.
 *
 * Renderers build their links from the site base they are given (`/site/<slug>`), which is right on a
 * published website. The gallery preview (`/templates/<category>/<template>`) renders the same template
 * inline with a virtual base (`/site/template-preview-<id>`), so its links must be kept inside the preview:
 * - `home`: the site's home page, optionally with a section hash; the preview only changes its own hash.
 * - `page`: another page of the previewed site (products, menu, a custom page); rendered in place.
 * Links elsewhere (other sites, other app routes, external, mail, phone) return undefined and are left alone.
 */
export type TemplatePreviewLink = { kind: "home"; hash: string } | { kind: "page"; path: string };

export function resolveTemplatePreviewLink(href: string, currentOrigin: string, siteBase: string): TemplatePreviewLink | undefined {
  const base = siteBase.replace(/\/+$/u, "");
  const internal = resolvePreviewInternalPath(href, currentOrigin, base);
  if (!internal) return undefined;
  const url = new URL(internal, currentOrigin);
  const pathname = url.pathname.replace(/\/+$/u, "");
  if (pathname === base && !url.search) return { kind: "home", hash: url.hash === "#" ? "" : url.hash };
  return { kind: "page", path: internal };
}

/** The element a preview hash points at, if it is rendered. */
export function templatePreviewHashTarget(root: ParentNode, hash: string): HTMLElement | null {
  if (!hash || hash === "#") return null;
  let id: string;
  try { id = decodeURIComponent(hash.slice(1)); }
  catch { id = hash.slice(1); }
  const escaped = typeof CSS !== "undefined" && typeof CSS.escape === "function" ? CSS.escape(id) : id.replace(/["\\]/gu, "\\$&");
  return root.querySelector<HTMLElement>(`[id="${escaped}"]`);
}
