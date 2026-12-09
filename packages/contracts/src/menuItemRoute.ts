/** Stable path segments for a menu item within its category. */
export function createMenuItemRouteKey(categoryId: string, itemId: string): string {
  return `${encodeURIComponent(categoryId)}/${encodeURIComponent(itemId)}`;
}

export function parseMenuItemRouteKey(value: string): [string, string] | undefined {
  const pathParts = value.split("/");
  if (pathParts.length === 2) {
    try {
      const [categoryId, itemId] = pathParts.map(decodeURIComponent);
      return categoryId && itemId ? [categoryId, itemId] : undefined;
    } catch {
      return undefined;
    }
  }

  // Accept previously published tuple keys while generating only readable path segments.
  try {
    const parsed: unknown = JSON.parse(decodeURIComponent(value));
    if (!Array.isArray(parsed) || parsed.length !== 2 || parsed.some((part) => typeof part !== "string" || !part)) return undefined;
    return [parsed[0], parsed[1]];
  } catch {
    return undefined;
  }
}
