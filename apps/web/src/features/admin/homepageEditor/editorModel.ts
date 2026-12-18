import {
  DEFAULT_HOMEPAGE_CONTENT,
  HOMEPAGE_CONTENT_VERSION,
  HomepageContentSchema,
  resolveHomepageContent,
  sameJsonValue,
  type HomepageContent,
  type HomepageImage,
  type ResolvedHomepageContent,
} from "@habesha/contracts";

/** The editor's working copy: every v2 field present, so each control has a value to edit. */
export type WorkingContent = ResolvedHomepageContent;
export type Path = (string | number)[];

/** The panel's sections, in page order. `visibility` names the switch that shows or hides it. */
export const EDITOR_SECTIONS = [
  { id: "hero", label: "Hero", visibility: "hero", anchor: "top", description: "The first thing visitors see: headline, buttons and the floating showcase." },
  { id: "categories", label: "Category band", visibility: "categories", anchor: "band", description: "The scrolling band of business types under the hero." },
  { id: "templates", label: "Featured templates", visibility: "templates", anchor: "templates", description: "The templates in the homepage carousel, in order, and the section heading." },
  { id: "steps", label: "How it works", visibility: "steps", anchor: "how-it-works", description: "Four steps and the animated sample business that walks through them." },
  { id: "features", label: "Features", visibility: "features", anchor: "features", description: "The feature tiles and their photos." },
  { id: "pricing", label: "Pricing", visibility: "pricing", anchor: "pricing", description: "Section copy. Plans and prices come from the platform's plan configuration." },
  { id: "trust", label: "Trust", visibility: "trust", anchor: "trust", description: "The photo reveal with three reassurance cards." },
  { id: "faq", label: "FAQ", visibility: "faq", anchor: "faq", description: "Questions and answers. Switch a question off to hide it without deleting it." },
  { id: "contact", label: "Contact", visibility: "contact", anchor: "contact", description: "Contact details and links. The section appears only when at least one detail is filled in." },
  { id: "cta", label: "Call to action", visibility: "cta", anchor: "cta", description: "The closing invitation to create an account." },
  { id: "footer", label: "Footer", visibility: undefined, anchor: "footer", description: "Footer text, links and copyright line. The footer is always shown." },
  { id: "images", label: "Images", visibility: undefined, anchor: undefined, description: "Every image the homepage uses, and the uploaded image library." },
] as const satisfies readonly { id: string; label: string; visibility: keyof WorkingContent["sections"]["visibility"] | undefined; anchor: string | undefined; description: string }[];
export type EditorSectionId = typeof EDITOR_SECTIONS[number]["id"];
export const sectionMeta = (id: EditorSectionId) => EDITOR_SECTIONS.find((section) => section.id === id)!;

/** Content of any version, as the editor edits it. */
export function toWorking(content: HomepageContent): WorkingContent {
  return { ...resolveHomepageContent(content), version: HOMEPAGE_CONTENT_VERSION };
}
/** Two documents render the same page. */
export function samePage(a: HomepageContent, b: HomepageContent): boolean {
  return sameJsonValue(resolveHomepageContent(a), resolveHomepageContent(b));
}

export function getAt(root: unknown, path: Path): unknown {
  return path.reduce<unknown>((value, key) => (value as Record<string | number, unknown> | undefined)?.[key], root);
}
export function setAt<T>(root: T, path: Path, value: unknown): T {
  if (!path.length) return value as T;
  const [head, ...tail] = path;
  if (Array.isArray(root)) { const copy = [...root]; copy[head as number] = setAt(copy[head as number], tail, value); return copy as T; }
  const copy = { ...(root as Record<string, unknown>) };
  copy[head as string] = setAt(copy[head as string], tail, value);
  return copy as T;
}
export function moveItem<T>(list: readonly T[], from: number, to: number): T[] {
  if (to < 0 || to >= list.length || from === to) return [...list];
  const copy = [...list];
  const [item] = copy.splice(from, 1);
  copy.splice(to, 0, item!);
  return copy;
}

/** What a section's Reset puts back: the designed default for that part of the page. */
export function resetSection(content: WorkingContent, id: EditorSectionId): WorkingContent {
  const d = DEFAULT_HOMEPAGE_CONTENT;
  switch (id) {
    case "hero": {
      const { ctaEyebrow, ctaHeading, ctaDescription, ctaButtonLabel, ctaDestination } = content.hero;
      return { ...content, hero: { ...d.hero, ctaEyebrow, ctaHeading, ctaDescription, ctaButtonLabel, ctaDestination } };
    }
    case "categories": return { ...content, categoryBand: d.categoryBand };
    case "templates": return { ...content, examples: d.examples };
    case "steps": return { ...content, steps: d.steps };
    case "features": return { ...content, features: d.features };
    case "pricing": return { ...content, pricing: d.pricing };
    case "trust": return { ...content, trust: d.trust };
    case "faq": return { ...content, faq: d.faq };
    case "contact": return { ...content, contact: d.contact };
    case "cta": {
      const { ctaEyebrow, ctaHeading, ctaDescription, ctaButtonLabel, ctaDestination } = d.hero;
      return { ...content, hero: { ...content.hero, ctaEyebrow, ctaHeading, ctaDescription, ctaButtonLabel, ctaDestination }, cta: d.cta };
    }
    case "footer": return { ...content, footer: d.footer };
    default: return content;
  }
}

/* ---------- Validation ---------- */

export type Issues = ReadonlyMap<string, string>;
export const pathKey = (path: Path) => path.join(".");
export function validate(content: WorkingContent): { ok: boolean; issues: Issues } {
  const result = HomepageContentSchema.safeParse(content);
  const issues = new Map<string, string>();
  if (!result.success) for (const issue of result.error.issues) {
    const key = pathKey(issue.path as Path);
    if (!issues.has(key)) issues.set(key, issue.message === "Required" ? "Required." : friendlyMessage(issue.message));
  }
  return { ok: result.success, issues };
}
function friendlyMessage(message: string) {
  if (/at least 1 character/u.test(message) || /Too small: expected string/u.test(message)) return "Required.";
  const tooBig = /expected string to have <=(\d+) characters/u.exec(message);
  if (tooBig) return `Use ${tooBig[1]} characters or fewer.`;
  return message;
}
/** The section an issue belongs to, so the panel can mark it. */
export function sectionOfIssue(key: string): EditorSectionId {
  if (/^hero\.cta/u.test(key) || key.startsWith("cta.")) return "cta";
  const head = key.split(".")[0];
  const map: Record<string, EditorSectionId> = { hero: "hero", categoryBand: "categories", featuredTemplates: "templates", examples: "templates", steps: "steps", features: "features", pricing: "pricing", trust: "trust", faq: "faq", contact: "contact", footer: "footer" };
  return map[head ?? ""] ?? "hero";
}

/* ---------- Images ---------- */

export type ImageSlot = { key: string; section: EditorSectionId; label: string; path: Path; image: HomepageImage | undefined; optional?: boolean };
/** Every place the homepage shows an image, in page order. */
export function imageSlots(content: WorkingContent, templateName: (id: string) => string = (id) => id): ImageSlot[] {
  const slot = (section: EditorSectionId, label: string, path: Path, optional = false): ImageSlot => ({ key: pathKey(path), section, label, path, image: getAt(content, path) as HomepageImage | undefined, optional });
  return [
    slot("hero", "Menu card photo", ["hero", "menuCard", "image"]),
    ...(content.featuredTemplates ?? []).map((item, index) => slot("templates", `Card image · ${item.label || templateName(item.templateId)}`, ["featuredTemplates", index, "cardImage"], true)),
    slot("steps", "Step 1 · business photo", ["steps", "demo", "step1", "photo"]),
    ...content.steps.demo.step3.dishes.map((dish, index) => slot("steps", `Step 3 · ${dish.name || `dish ${index + 1}`}`, ["steps", "demo", "step3", "dishes", index, "image"])),
    slot("features", "Content tile · first photo", ["features", "images", "contentRow1"]),
    slot("features", "Content tile · second photo", ["features", "images", "contentRow2"]),
    slot("features", "Arch photo", ["features", "images", "arch"]),
    slot("trust", "Background photo", ["trust", "image"]),
    slot("cta", "Large photo", ["cta", "images", "large"]),
    slot("cta", "Top photo", ["cta", "images", "top"]),
    slot("cta", "Bottom photo", ["cta", "images", "bottom"]),
  ];
}
export const fileNameOf = (src: string) => src.split("/").pop() ?? src;
