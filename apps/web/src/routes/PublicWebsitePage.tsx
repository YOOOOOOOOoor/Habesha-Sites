import { NotFoundPage } from "@/routes/NotFoundPage";
import type { PublicWebsiteData } from "@/templates/cafe/publicWebsiteData";
import { parseTemplateContent } from "@/templates/registry";
import { PersonalWebsiteContentV1Schema, SharedWebsiteContentV1Schema, createMenuItemRouteKey, parseMenuItemRouteKey, type PersonalWebsiteContentV1 } from "@habesha/contracts";
import { useLocation, useNavigate } from "react-router";
import { PublicEngagement } from "@/features/customer/PublicEngagement";
import { resolvePublicItemMetadata } from "./publicItemMetadata.js";
import { resolveWebsiteTemplateIdentity } from "@/templates/catalog";
import { resolvePublicRenderer, type PublicRendererContext } from "@/templates/rendererRegistry";
import { PORTFOLIO_RENDERER_KEY, findPortfolioProject } from "@/templates/personal/portfolioProjectRoutes";

interface PublicWebsitePageProps { websiteData?: PublicWebsiteData; }

type RuntimeCatalogWebsiteData = Record<string, unknown> & {
  catalogTemplateId?: string;
  slug?: string;
  content?: unknown;
  designConfiguration?: unknown;
  generatedDesignConfig?: unknown;
  mediaBasePath?: string;
  platformBrandingEnabled?: boolean;
};

function decodePathSegment(value: string): string | undefined {
  try { return decodeURIComponent(value); } catch { return undefined; }
}

function normalizePersonalPagePath(value: string): string | undefined {
  const decodedPath = decodePathSegment(value);
  if (decodedPath === undefined) return undefined;
  const parts = decodedPath.split("/").filter(Boolean);
  if (parts.some((part) => part === "." || part === "..")) return undefined;
  return parts.length ? `/${parts.join("/")}` : "/";
}

export function PublicWebsitePage({ websiteData }: PublicWebsitePageProps) {
  const location = useLocation();
  const navigate = useNavigate();
  if (!websiteData) return <NotFoundPage />;
  const runtimeData = websiteData as unknown as RuntimeCatalogWebsiteData;
  const suppliedCatalogId = typeof runtimeData.catalogTemplateId === "string" ? runtimeData.catalogTemplateId : undefined;
  let templateIdentity: ReturnType<typeof resolveWebsiteTemplateIdentity>;
  try {
    templateIdentity = resolveWebsiteTemplateIdentity({
      catalogTemplateId: suppliedCatalogId,
      content: websiteData,
      generatedDesignConfig: runtimeData.generatedDesignConfig,
    });
  } catch {
    return <NotFoundPage />;
  }

  if (templateIdentity.kind === "catalog" && (templateIdentity.catalogTemplate.contentCompatibility.family === "shared" || templateIdentity.catalogTemplate.contentCompatibility.family === "personal")) {
    const rawContent = runtimeData.content && typeof runtimeData.content === "object"
      ? runtimeData.content
      : Object.fromEntries(Object.entries(runtimeData).filter(([key]) => !["catalogTemplateId", "slug", "designConfiguration", "designConfig", "generatedDesignConfig", "platformBrandingEnabled", "mediaBasePath"].includes(key)));
    const parsedContent = templateIdentity.catalogTemplate.contentCompatibility.family === "personal"
      ? PersonalWebsiteContentV1Schema.safeParse(rawContent)
      : SharedWebsiteContentV1Schema.safeParse(rawContent);
    const slug = typeof runtimeData.slug === "string" ? runtimeData.slug : undefined;
    if (!parsedContent.success || !slug) return <NotFoundPage />;
    const basePath = `/site/${slug}`;
    const rawRelativePath = location.pathname === basePath ? "/" : location.pathname.startsWith(`${basePath}/`) ? location.pathname.slice(basePath.length) : undefined;
    const relativePath = rawRelativePath === undefined ? undefined : normalizePersonalPagePath(rawRelativePath);
    if (!relativePath) return <NotFoundPage />;
    const personalPage = parsedContent.data.schema.family === "personal" && relativePath !== "/"
      ? parsedContent.data.pages.find((page) => normalizePersonalPagePath(page.path) === relativePath)
      : undefined;
    // A custom page always wins; otherwise The Portfolio also serves project detail pages at /projects/<id>.
    const siteContent = parsedContent.data;
    const personalProject = siteContent.schema.family === "personal" && relativePath !== "/" && !personalPage && templateIdentity.catalogTemplate.rendererKey === PORTFOLIO_RENDERER_KEY
      ? findPortfolioProject(siteContent as PersonalWebsiteContentV1, relativePath)
      : undefined;
    if (parsedContent.data.schema.family === "personal" && relativePath !== "/" && !personalPage && !personalProject) return <NotFoundPage />;
    const routePath = `${location.pathname}${location.search}${location.hash}`;
    const rendererContext: PublicRendererContext = {
      template: templateIdentity.catalogTemplate,
      content: parsedContent.data,
      ...(personalPage ? { personalPage } : {}),
      ...(personalProject ? { personalProject } : {}),
      designConfiguration: runtimeData.designConfiguration ?? templateIdentity.catalogTemplate.defaultDesign,
      mode: "published",
      media: {
        basePath: runtimeData.mediaBasePath,
        resolve(source) {
          const url = typeof source === "string" ? source : source.url;
          return url.startsWith("/media/") && runtimeData.mediaBasePath
            ? `${runtimeData.mediaBasePath}${url.slice("/media".length)}`
            : url;
        },
      },
      navigation: { path: routePath, state: location.state, navigate: (path, state) => navigate(path, state === undefined ? undefined : { state }) },
      actions: { platformBrandingEnabled: runtimeData.platformBrandingEnabled },
    };
    const Renderer = resolvePublicRenderer(templateIdentity.catalogTemplate.rendererKey);
    const projectTitle = personalProject ? `${personalProject.project.title} · ${parsedContent.data.identity.name}` : undefined;
    const title = personalPage?.title || projectTitle || parsedContent.data.seo.title || parsedContent.data.identity.name;
    const description = personalPage?.content?.slice(0, 500) || personalProject?.project.description?.slice(0, 500) || parsedContent.data.seo.description || parsedContent.data.identity.tagline || "";
    const configuredOrigin = import.meta.env?.PUBLIC_SITE_ORIGIN?.trim();
    const publicOrigin = configuredOrigin && /^https?:\/\//iu.test(configuredOrigin) ? new URL(configuredOrigin).origin : undefined;
    const canonicalPath = location.pathname.startsWith(`${basePath}/`) || location.pathname === basePath ? location.pathname : basePath;
    const canonicalUrl = publicOrigin ? new URL(canonicalPath, publicOrigin).toString() : undefined;
    const socialImage = personalPage?.image?.url ?? personalProject?.project.image?.url ?? parsedContent.data.seo.openGraphImageUrl ?? parsedContent.data.seo.socialImage?.url;
    return <>
      <title>{title}</title>
      {description && <meta name="description" content={description} />}
      {canonicalUrl && <link rel="canonical" href={canonicalUrl} />}
      <meta property="og:type" content="website" />
      <meta property="og:title" content={title} />
      {description && <meta property="og:description" content={description} />}
      {socialImage && <meta property="og:image" content={rendererContext.media.resolve(socialImage)} />}
      <Renderer context={rendererContext} />
    </>;
  }

  const { content } = parseTemplateContent(websiteData);
  const Renderer = resolvePublicRenderer(templateIdentity.catalogTemplate.rendererKey);
  const basePath = `/site/${content.slug}`;
  const relativePath = location.pathname.startsWith(basePath) ? location.pathname.slice(basePath.length) || "/" : location.pathname;
  const routeKey = relativePath.startsWith("/menu/") ? parseMenuItemRouteKey(relativePath.slice("/menu/".length)) : undefined;
  const menuItem = content.menu?.categories.find((category) => category.id === routeKey?.[0])?.items.find((item) => item.id === routeKey?.[1]);
  const rawProductSlug = content.templateVersion === "3" && /^\/products\/[^/]+\/?$/u.test(relativePath) ? relativePath.split("/").filter(Boolean).at(-1) : undefined;
  const productSlug = rawProductSlug ? decodePathSegment(rawProductSlug) : undefined;
  const selectedProduct = content.templateVersion === "3" ? content.productCatalog.products.find((product) => product.slug === productSlug && product.publicationStatus === "published") : undefined;
  const selectedMenuItem = menuItem && routeKey ? { categoryId: routeKey[0], itemId: routeKey[1], name: menuItem.name } : undefined;
  const detailReviews = Boolean(selectedProduct || selectedMenuItem);
  const menuCategory = routeKey ? content.menu?.categories.find((category) => category.id === routeKey[0]) : undefined;
  const currentPage = content.templateVersion === "3" ? content.pages.find((page) => page.slug === (relativePath === "/" ? "" : relativePath.slice(1)) && page.publiclyAccessible) : undefined;
  const itemMetadata = selectedProduct
    ? resolvePublicItemMetadata({ businessName: content.businessName, websiteDescription: content.seo.description, item: { name: selectedProduct.name, description: selectedProduct.description, fallbackDescription: selectedProduct.shortDescription, imageUrl: selectedProduct.images?.[0]?.imageUrl, imageAlt: selectedProduct.images?.[0]?.alt } })
    : menuItem
      ? resolvePublicItemMetadata({ businessName: content.businessName, websiteDescription: content.seo.description, item: { name: menuItem.name, description: menuItem.description, fallbackDescription: menuCategory?.description, categoryName: menuCategory?.name, imageUrl: menuItem.imageUrl, imageAlt: menuItem.imageAlt } })
      : undefined;
  const pageTitle = currentPage?.seo?.title || (itemMetadata ? itemMetadata.title : relativePath === "/menu" ? `${content.menu?.title ?? "Menu"} · ${content.businessName}` : content.templateVersion === "3" && location.pathname !== basePath ? `${currentPage?.title ?? content.productCatalog.title} · ${content.businessName}` : content.seo.title);
  const pageDescription = currentPage?.seo?.description || itemMetadata?.description || content.seo.description;
  const socialTitle = currentPage?.seo?.socialTitle || pageTitle;
  const socialDescription = currentPage?.seo?.socialDescription || pageDescription;
  const imageUrl = currentPage?.seo?.openGraphImageUrl ?? itemMetadata?.imageUrl ?? content.seo.openGraphImageUrl;
  const imageAlt = itemMetadata?.imageAlt;
  const publicPath = `${basePath}${relativePath === "/" ? "" : relativePath}`;
  const publicPaths = new Set([basePath, `${basePath}/menu`]);
  for (const category of content.menu?.categories ?? []) for (const item of category.items) publicPaths.add(`${basePath}/menu/${createMenuItemRouteKey(category.id, item.id)}`);
  if (content.templateVersion === "3") {
    publicPaths.add(`${basePath}/products`);
    for (const page of content.pages) if (page.publiclyAccessible) publicPaths.add(page.slug ? `${basePath}/${page.slug}` : basePath);
    for (const product of content.productCatalog.products) if (product.publicationStatus === "published") publicPaths.add(`${basePath}/products/${product.slug}`);
  }
  const configuredOrigin = import.meta.env?.PUBLIC_SITE_ORIGIN?.trim();
  const publicOrigin = configuredOrigin && /^https?:\/\//iu.test(configuredOrigin) ? new URL(configuredOrigin).origin : undefined;
  const canonicalPath = selectedProduct
    ? `${basePath}/products/${encodeURIComponent(selectedProduct.slug)}`
    : selectedMenuItem
      ? `${basePath}/menu/${createMenuItemRouteKey(selectedMenuItem.categoryId, selectedMenuItem.itemId)}`
      : publicPath;
  const canonicalCandidate = currentPage?.seo?.canonicalUrl ?? (relativePath === "/" ? content.seo.canonicalUrl : undefined);
  let canonicalUrl = publicOrigin ? new URL(canonicalPath, publicOrigin).toString() : undefined;
  if (canonicalCandidate && publicOrigin) {
    try {
      const candidate = new URL(canonicalCandidate);
      const candidatePath = candidate.pathname.replace(/\/+$/u, "") || "/";
      if (candidate.origin === publicOrigin && !candidate.username && !candidate.password && publicPaths.has(candidatePath) && !candidate.search && !candidate.hash) canonicalUrl = candidate.toString();
    } catch { /* Invalid legacy canonicals fall back to this public page. */ }
  }
  const socialImage = imageUrl?.startsWith("/") && publicOrigin ? new URL(imageUrl, publicOrigin).toString() : imageUrl;
  const homeCanonicalUrl = publicOrigin ? new URL(basePath, publicOrigin).toString() : undefined;
  const localBusiness: Record<string, unknown> = { "@context": "https://schema.org", "@type": "Restaurant", name: content.businessName, description: content.seo.description, ...(homeCanonicalUrl ? { url: homeCanonicalUrl } : {}), ...(content.contact?.phone ? { telephone: content.contact.phone } : {}), ...(content.contact?.email ? { email: content.contact.email } : {}), ...(content.contact?.address ? { address: { "@type": "PostalAddress", ...(content.contact.address.street ? { streetAddress: content.contact.address.street } : {}), ...(content.contact.address.locality ? { addressLocality: content.contact.address.locality } : {}), ...(content.contact.address.region ? { addressRegion: content.contact.address.region } : {}), ...(content.contact.address.country ? { addressCountry: content.contact.address.country } : {}) } } : {}), ...(content.contact?.openingHours ? { openingHoursSpecification: content.contact.openingHours.map((hours) => ({ "@type": "OpeningHoursSpecification", dayOfWeek: hours.day, ...(hours.closed ? {} : { opens: hours.opensAt, closes: hours.closesAt }) })) } : {}) };
  return <>
    <title>{pageTitle}</title>
    <meta name="description" content={pageDescription} />
    {canonicalUrl && <link rel="canonical" href={canonicalUrl} />}
    {canonicalUrl && <meta property="og:url" content={canonicalUrl} />}
    <meta property="og:type" content="website" />
    <meta property="og:title" content={socialTitle} />
    <meta property="og:description" content={socialDescription} />
    {imageAlt && <meta property="og:image:alt" content={imageAlt} />}
    {socialImage && <meta property="og:image" content={socialImage} />}
    <meta name="twitter:card" content={socialImage ? "summary_large_image" : "summary"} />
    <meta name="twitter:title" content={socialTitle} />
    <meta name="twitter:description" content={socialDescription} />
    {imageAlt && <meta name="twitter:image:alt" content={imageAlt} />}
    {socialImage && <meta name="twitter:image" content={socialImage} />}
    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(localBusiness).replaceAll("<", "\\u003c") }} />
    <Renderer context={{
      template: templateIdentity.catalogTemplate,
      content,
      designConfiguration: templateIdentity.generatedDesignConfig ?? content.presentation,
      mode: "published",
      media: { resolve: (source) => typeof source === "string" ? source : source.url },
      navigation: { path: `${location.pathname}${location.search}${location.hash}`, state: location.state, navigate: (path, state) => navigate(path, state === undefined ? undefined : { state }) },
      actions: {
        platformBrandingEnabled: websiteData.platformBrandingEnabled,
        publicReviews: selectedProduct
          ? <PublicEngagement key={selectedProduct.id} slug={content.slug} path={relativePath} productId={selectedProduct.id} productName={selectedProduct.name} />
          : selectedMenuItem
            ? <PublicEngagement key={`${selectedMenuItem.categoryId}/${selectedMenuItem.itemId}`} slug={content.slug} path={relativePath} menuCategoryId={selectedMenuItem.categoryId} menuItemId={selectedMenuItem.itemId} itemName={selectedMenuItem.name} />
            : undefined,
      },
    }} />
    {!detailReviews && <PublicEngagement slug={content.slug} path={relativePath} showReviews={false} />}
  </>;
}
