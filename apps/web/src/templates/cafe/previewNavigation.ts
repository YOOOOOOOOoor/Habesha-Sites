export function resolvePreviewInternalPath(href: string, currentOrigin: string, basePath: string): string | undefined {
  let target: URL;
  try { target = new URL(href, new URL(`${basePath.replace(/\/$/u, "")}/`, currentOrigin)); }
  catch { return undefined; }
  if (target.origin !== currentOrigin || (target.pathname !== basePath && !target.pathname.startsWith(`${basePath}/`))) return undefined;
  return `${target.pathname}${target.search}${target.hash}`;
}
