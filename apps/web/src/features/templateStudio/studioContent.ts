import type { CafeWebsiteContentV3 } from "@habesha/contracts";

/**
 * Pure edits on café v3 content shared by the admin (template defaults) and customer (own website)
 * studios. Every helper mutates the draft it is given; callers pass a structured clone.
 */
export type StudioContent = CafeWebsiteContentV3;
export type StudioMenu = NonNullable<StudioContent["menu"]>;
export type StudioCategory = StudioMenu["categories"][number];
export type StudioItem = StudioCategory["items"][number];
export type StudioSectionType = StudioContent["presentation"]["sections"][number]["type"];

export const studioId = (prefix: string) => `${prefix}-${crypto.randomUUID().slice(0, 8)}`;

export function moveInArray<T>(items: T[], from: number, to: number): boolean {
  if (from === to || from < 0 || to < 0 || from >= items.length || to >= items.length) return false;
  const [entry] = items.splice(from, 1);
  items.splice(to, 0, entry!);
  return true;
}

const defaultSectionCopy: Record<Exclude<StudioSectionType, "custom">, { title: string; navLabel: string }> = {
  home: { title: "Home", navLabel: "Home" },
  menu: { title: "Menu", navLabel: "Menu" },
  about: { title: "Our story", navLabel: "Our story" },
  gallery: { title: "Gallery", navLabel: "Gallery" },
  contact: { title: "Visit", navLabel: "Visit" },
  faq: { title: "Questions", navLabel: "Questions" },
};

export function sectionVisible(content: StudioContent, type: StudioSectionType): boolean {
  return content.presentation.sections.some((section) => section.type === type && section.visible);
}

/**
 * Keeps the home page's sections and the generated home navigation in step with
 * `presentation.sections`, exactly as the customer editor has always done, so a hidden section
 * also leaves the header, sticky bar and footer navigation. Links to other pages are kept.
 */
export function syncHomeNavigation(draft: StudioContent): void {
  const home = draft.pages.find((page) => page.id === "home");
  if (!home) return;
  const previous = new Map(home.sections.map((section) => [section.id, section]));
  home.sections = draft.presentation.sections.map((section) => ({ id: section.id, title: section.title, body: previous.get(section.id)?.body ?? "", visible: section.visible }));
  const otherPages = draft.navigation.filter((item) => item.pageId !== "home");
  draft.navigation = [
    ...draft.presentation.sections.map((section, order) => ({
      id: `home-${section.id}`,
      label: section.navLabel,
      destinationType: (section.type === "home" ? "page" : "section") as "page" | "section",
      pageId: "home",
      ...(section.type === "home" ? {} : { sectionId: section.id }),
      visible: section.visible,
      order,
    })),
    ...otherPages,
  ];
}

/** Shows or hides a standard homepage section. Its content is never touched. */
export function setSectionVisible(draft: StudioContent, type: Exclude<StudioSectionType, "custom" | "home">, visible: boolean): void {
  const existing = draft.presentation.sections.find((section) => section.type === type);
  if (existing) existing.visible = visible;
  else if (visible) draft.presentation.sections.push({ id: type, type, ...defaultSectionCopy[type], visible: true });
  if (type in draft.presentation.visibleSections) (draft.presentation.visibleSections as Record<string, boolean>)[type] = visible;
}

export function menuOf(draft: StudioContent): StudioMenu {
  draft.menu ??= { title: "Our menu", categories: [] };
  return draft.menu;
}

export function defaultCurrency(content: StudioContent): string {
  return content.menu?.categories.flatMap((category) => category.items)[0]?.price.currency ?? "ETB";
}

export function addCategory(draft: StudioContent, name = "New category"): string {
  const id = studioId("category");
  menuOf(draft).categories.push({ id, name, description: "", type: "food", items: [] });
  return id;
}

export function addItem(draft: StudioContent, categoryIndex: number, name = "New item", id = studioId("item")): StudioItem | undefined {
  const category = menuOf(draft).categories[categoryIndex];
  if (!category) return undefined;
  const item: StudioItem = { id, name, description: "", price: { amount: 0, currency: defaultCurrency(draft) }, featured: false };
  category.items.push(item);
  return item;
}

/** Moves an item to the end of another category; returns its new index there. */
export function moveItemToCategory(draft: StudioContent, from: [number, number], toCategory: number): number | undefined {
  const categories = menuOf(draft).categories;
  const source = categories[from[0]]; const target = categories[toCategory];
  if (!source || !target || from[0] === toCategory) return undefined;
  const [item] = source.items.splice(from[1], 1);
  if (!item) return undefined;
  if (target.items.some((entry) => entry.id === item.id)) item.id = studioId("item");
  target.items.push(item);
  return target.items.length - 1;
}

export type FeaturedEntry = { item: StudioItem; category: StudioCategory; categoryIndex: number; itemIndex: number };

/** Featured items in the order the three templates show them: counter (menu) order. */
export function featuredEntries(content: StudioContent): FeaturedEntry[] {
  return (content.menu?.categories ?? []).flatMap((category, categoryIndex) => category.items.map((item, itemIndex) => ({ item, category, categoryIndex, itemIndex }))).filter((entry) => entry.item.featured);
}

export function allEntries(content: StudioContent): FeaturedEntry[] {
  return (content.menu?.categories ?? []).flatMap((category, categoryIndex) => category.items.map((item, itemIndex) => ({ item, category, categoryIndex, itemIndex })));
}

/**
 * Templates show featured items in menu order. Moving a highlight earlier or later swaps it with the
 * neighbouring highlight's position on the menu: within one category the two items swap places; across
 * categories the item moves to the start (moving earlier) or end (moving later) of its category so it
 * passes its neighbour. No separate ordering field is stored.
 */
export function moveFeatured(draft: StudioContent, featuredIndex: number, direction: -1 | 1): boolean {
  const list = featuredEntries(draft);
  const current = list[featuredIndex]; const neighbour = list[featuredIndex + direction];
  if (!current || !neighbour) return false;
  const categories = menuOf(draft).categories;
  if (current.categoryIndex === neighbour.categoryIndex) return moveInArray(categories[current.categoryIndex]!.items, current.itemIndex, neighbour.itemIndex);
  // Across categories: move the item's whole category past the neighbour's category.
  return moveInArray(categories, current.categoryIndex, neighbour.categoryIndex);
}

export function setOpeningHours(draft: StudioContent, day: string, change: { closed?: boolean; opensAt?: string; closesAt?: string }): void {
  draft.contact ??= {};
  const hours = draft.contact.openingHours ??= [];
  let entry = hours.find((item) => item.day === day);
  if (!entry) { entry = { day: day as (typeof hours)[number]["day"], closed: true }; hours.push(entry); }
  if (change.closed === true) { entry.closed = true; delete entry.opensAt; delete entry.closesAt; }
  if (change.closed === false) { entry.closed = false; entry.opensAt ||= "08:00"; entry.closesAt ||= "18:00"; }
  if (change.opensAt !== undefined) entry.opensAt = change.opensAt;
  if (change.closesAt !== undefined) entry.closesAt = change.closesAt;
  const order = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
  hours.sort((a, b) => order.indexOf(a.day) - order.indexOf(b.day));
}

export function copyWeekdayHours(draft: StudioContent): void {
  const monday = draft.contact?.openingHours?.find((item) => item.day === "monday");
  if (!monday) return;
  for (const day of ["tuesday", "wednesday", "thursday", "friday"]) setOpeningHours(draft, day, monday.closed ? { closed: true } : { closed: false, opensAt: monday.opensAt, closesAt: monday.closesAt });
}

/** Optional text fields: an emptied input is stored as `undefined`, never as an invalid empty string. */
export const optionalText = (value: string) => (value.trim() ? value : undefined);
