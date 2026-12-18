/**
 * Editor-owned presentation settings for the shared-family templates (Sable & Stone, Good Company,
 * The Portfolio, The Personal Brand). They live in `content.modules.studio`, which the content
 * contracts keep as opaque JSON, so no schema or database change is needed and older content
 * (without the module) renders exactly as before.
 *
 * - `hidden`: homepage section keys the owner switched off. Hiding never deletes the section's content.
 * - `featured`: ordered keys of the items featured on the homepage (menu dishes as
 *   "<categoryId>/<itemId>", portfolio projects by id). An empty list keeps the template's default pick.
 */
export type StudioSettings = { version: 1; hidden: string[]; featured: string[] };

type WithModules = { modules: Record<string, unknown> };

const strings = (value: unknown): string[] => Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : [];

export function readStudioSettings(content: WithModules | undefined): StudioSettings {
  const raw = content?.modules?.studio;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { version: 1, hidden: [], featured: [] };
  const record = raw as Record<string, unknown>;
  return { version: 1, hidden: strings(record.hidden), featured: strings(record.featured) };
}

export function isStudioSectionHidden(content: WithModules | undefined, key: string): boolean {
  return readStudioSettings(content).hidden.includes(key);
}

/** Mutates a draft's studio settings; callers pass a structured clone. */
export function writeStudioSettings(draft: WithModules, mutate: (settings: StudioSettings) => void): void {
  const settings = readStudioSettings(draft);
  mutate(settings);
  draft.modules.studio = { version: 1, hidden: [...new Set(settings.hidden)], featured: [...new Set(settings.featured)] };
}

export function setStudioSectionHidden(draft: WithModules, key: string, hidden: boolean): void {
  writeStudioSettings(draft, (settings) => {
    settings.hidden = hidden ? [...settings.hidden, key] : settings.hidden.filter((entry) => entry !== key);
  });
}

/**
 * Orders `items` by the featured keys. With no featured keys it returns the fallback selection, so
 * content saved before the studio existed keeps the template's original behaviour.
 */
export function pickFeatured<T>(content: WithModules | undefined, items: T[], key: (item: T) => string, fallback: (items: T[]) => T[]): T[] {
  const featured = readStudioSettings(content).featured;
  if (!featured.length) return fallback(items);
  const byKey = new Map(items.map((item) => [key(item), item]));
  return featured.map((entry) => byKey.get(entry)).filter((item): item is T => item !== undefined);
}
