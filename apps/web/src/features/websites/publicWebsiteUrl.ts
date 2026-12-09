/** Build the public route URL using the configured public origin or the app's current origin. */
export function buildPublicWebsiteUrl(slug: string, origin: string): string {
  return new URL(`/site/${encodeURIComponent(slug)}`, origin).toString();
}

export function getPublicWebsiteUrl(slug: string): string {
  const configuredOrigin = import.meta.env?.PUBLIC_SITE_ORIGIN?.trim();
  return buildPublicWebsiteUrl(slug, configuredOrigin || window.location.origin);
}
