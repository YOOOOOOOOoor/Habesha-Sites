import type { CafeWebsiteContentV2, CafeWebsiteContentV3 } from "@habesha/contracts";

export type BuilderSectionType = CafeWebsiteContentV2["presentation"]["sections"][number]["type"];
type BuilderContent = Omit<CafeWebsiteContentV2, "templateVersion"> & { templateVersion: string };

export function toggleExpandedPage(expandedPageIds: ReadonlySet<string>, pageId: string): Set<string> {
  const next = new Set(expandedPageIds);
  if (next.has(pageId)) next.delete(pageId);
  else next.add(pageId);
  return next;
}

export function getAvailableBuilderSectionTypes(sections: CafeWebsiteContentV2["presentation"]["sections"]): BuilderSectionType[] {
  const available: BuilderSectionType[] = ["menu", "about", "gallery", "contact", "faq", "custom"];
  const existingTypes = new Set(sections.map((section) => section.type));
  return available.filter((type) => type === "custom" || !existingTypes.has(type));
}

export function addPageContentSection(source: CafeWebsiteContentV3, pageId: string, id: string): CafeWebsiteContentV3 | undefined {
  const page = source.pages.find((entry) => entry.id === pageId);
  if (!page || page.id === "home" || page.sections.some((section) => section.id === id)) return undefined;
  const content = structuredClone(source);
  const target = content.pages.find((entry) => entry.id === pageId)!;
  target.sections.push({ id, title: "New section", body: "", visible: true });
  content.navigation.push({ id: `nav-${id}`, label: "New section", destinationType: "section", pageId, sectionId: id, visible: true, order: content.navigation.length });
  return content;
}

export function getEditorPreviewPath(publicUrl: string, toolPage?: "pages" | "products" | "menu", pageSlug?: string): string {
  const basePath = publicUrl ? new URL(publicUrl).pathname.replace(/\/$/u, "") : "";
  if (toolPage === "menu") return `${basePath}/menu` || "/menu";
  if (toolPage === "products") return `${basePath}/products` || "/products";
  if (toolPage === "pages" && pageSlug) return `${basePath}/${pageSlug}`;
  return basePath || "/";
}

export function moveArrayItem<T>(items: T[], from: number, to: number): T[] {
  if (to < 0 || to >= items.length || from < 0 || from >= items.length) return items;
  const reordered = [...items];
  const [item] = reordered.splice(from, 1);
  if (item !== undefined) reordered.splice(to, 0, item);
  return reordered;
}

export function addBuilderSection(source: BuilderContent, type: BuilderSectionType, id: string): BuilderContent {
  const content = structuredClone(source);
  if (["menu", "about", "gallery", "contact", "faq"].includes(type) && content.presentation.sections.some((section) => section.type === type)) return content;
  const definitions: Partial<Record<BuilderSectionType, { title: string; navLabel: string }>> = {
    menu: { title: "Menu", navLabel: "Menu" }, about: { title: "About", navLabel: "About" }, gallery: { title: "Gallery", navLabel: "Gallery" },
    contact: { title: "Contact", navLabel: "Contact" }, faq: { title: content.faq?.title ?? "Frequently asked questions", navLabel: "FAQ" },
    custom: { title: "New section", navLabel: "New section" },
  };
  const definition = definitions[type];
  if (!definition) return content;
  if (type === "menu") { content.menu ??= { title: "Our menu", categories: [] }; content.presentation.visibleSections.menu = true; }
  if (type === "about") { content.about ??= { title: "Our story", story: "" }; content.presentation.visibleSections.about = true; }
  if (type === "gallery") { content.gallery ??= { title: "A taste of the cafe", images: [] }; content.presentation.visibleSections.gallery = true; }
  if (type === "contact") { content.contact ??= {}; content.presentation.visibleSections.contact = true; }
  if (type === "faq") content.faq ??= { title: "Frequently asked questions", questions: [] };
  let title = definition.title;
  let navLabel = definition.navLabel;
  if (type === "custom") {
    content.customSections ??= [];
    const existing = content.customSections.find((section) => section.id === id);
    if (existing) { title = existing.title; navLabel = existing.navLabel; }
    else content.customSections.push({ id, title, navLabel, body: "" });
  }
  content.presentation.sections.push({ id, type, title, navLabel, visible: true });
  return content;
}

export function removeBuilderSection(source: BuilderContent, id: string): BuilderContent {
  const content = structuredClone(source);
  const removed = content.presentation.sections.find((section) => section.id === id);
  content.presentation.sections = content.presentation.sections.filter((section) => section.id !== id);
  if (removed?.type === "menu") content.presentation.visibleSections.menu = false;
  if (removed?.type === "about") content.presentation.visibleSections.about = false;
  if (removed?.type === "gallery") content.presentation.visibleSections.gallery = false;
  if (removed?.type === "contact") content.presentation.visibleSections.contact = false;
  return content;
}

export function addMenuCategory(content: BuilderContent, id: string, name = "Untitled category"): void {
  content.menu ??= { title: "Our menu", categories: [] };
  content.menu.categories.push({ id, name, items: [] });
}

export function addMenuItem(content: BuilderContent, categoryId: string, itemId: string, name = "New item"): boolean {
  const category = content.menu?.categories.find((entry) => entry.id === categoryId);
  if (!category) return false;
  category.items.push({ id: itemId, name, price: { amount: 0, currency: "ETB" }, featured: false });
  return true;
}

export function addFaqQuestion(content: BuilderContent, id: string): void {
  content.faq ??= { title: "Frequently asked questions", questions: [] };
  content.faq.questions.push({ id, question: "", answer: "" });
}
