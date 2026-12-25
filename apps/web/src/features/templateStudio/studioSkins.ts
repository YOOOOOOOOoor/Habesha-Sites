import type { CafeWebsiteContentV3 } from "@habesha/contracts";

/**
 * The three template-specific studios share one editor; a skin supplies the template's voice
 * (section names, headings and copy) and its visual identity (CSS class). Admin and customer
 * studios use the same skins.
 */
export type StudioView = "welcome" | "menu" | "highlights" | "story" | "gallery" | "visit" | "details";
export type StudioSkinId = "urban" | "heritage" | "butter";
export type StudioSkinTemplateId = "cafe-urban" | "cafe-heritage" | "butter-crumb";

export type StudioSectionConfig = { view: StudioView; label: string; title: string; intro: string; anchor: string };
export type StudioSkin = {
  id: StudioSkinId;
  templateId: StudioSkinTemplateId;
  name: string;
  subtitle: string;
  sections: StudioSectionConfig[];
  words: { item: string; items: string; category: string; categories: string; highlightsShown: string; addItem: string; addCategory: string; photoWall: string };
};

export const studioSkins: Record<StudioSkinTemplateId, StudioSkin> = {
  "cafe-urban": {
    id: "urban",
    templateId: "cafe-urban",
    name: "Café Urban",
    subtitle: "Street poster studio",
    sections: [
      { view: "welcome", label: "Poster", title: "The big poster", intro: "Name, stacked headline, tilted photo card and the two actions at the top of the page.", anchor: "home" },
      { view: "menu", label: "Menu board", title: "Menu board", intro: "Categories are the boards; every line is an item. Click an item to edit it.", anchor: "ux-menu-board" },
      { view: "highlights", label: "On the bar", title: "On the bar right now", intro: "Up to three favourites printed as posters above the menu board.", anchor: "ux-favourites" },
      { view: "gallery", label: "Film strip", title: "Film strip", intro: "The scrolling strip of photos. Replace, caption, reorder or remove frames.", anchor: "gallery" },
      { view: "story", label: "Story", title: "Our story", intro: "Who you are and why you do it.", anchor: "about" },
      { view: "visit", label: "Find us", title: "Find us", intro: "Opening hours, address and how to reach you.", anchor: "contact" },
      { view: "details", label: "Site details", title: "Site details", intro: "Logo, search and sharing, and how the website first appears.", anchor: "home" },
    ],
    words: { item: "Item", items: "Items", category: "Board", categories: "Boards", highlightsShown: "posters", addItem: "Add an item", addCategory: "Add a board", photoWall: "Film strip" },
  },
  "cafe-heritage": {
    id: "heritage",
    templateId: "cafe-heritage",
    name: "Café Heritage",
    subtitle: "Ceremony table studio",
    sections: [
      { view: "welcome", label: "The welcome", title: "The welcome", intro: "The arched welcome: your name, the greeting and the photographs either side of it.", anchor: "home" },
      { view: "menu", label: "Our menu", title: "The menu card", intro: "The paper menu card, course by course. Click a dish to edit it.", anchor: "hb-menu-card" },
      { view: "highlights", label: "House favourites", title: "House favourites", intro: "Up to three dishes set under arches above the menu card.", anchor: "hb-favourites" },
      { view: "gallery", label: "Picture wall", title: "Picture wall", intro: "Framed photographs of the room, the ceremony and the food.", anchor: "gallery" },
      { view: "story", label: "Our story", title: "Our story", intro: "From the jebena: the family, the ceremony and the people behind the house.", anchor: "about" },
      { view: "visit", label: "Visit & hours", title: "Visit & hours", intro: "Opening hours for each day, the address and how to reach you.", anchor: "contact" },
      { view: "details", label: "Site details", title: "Site details", intro: "Logo, search and sharing, and how the website first appears.", anchor: "home" },
    ],
    words: { item: "Dish", items: "Dishes", category: "Course", categories: "Courses", highlightsShown: "arches", addItem: "Add a dish", addCategory: "Add a course", photoWall: "Picture wall" },
  },
  "butter-crumb": {
    id: "butter",
    templateId: "butter-crumb",
    name: "Butter & Crumb",
    subtitle: "The pâtisserie window",
    sections: [
      { view: "welcome", label: "The window", title: "Dress the window", intro: "The first thing passers-by see: the name on the glass, the headline and the shop-window photos.", anchor: "home" },
      { view: "menu", label: "The counter", title: "Stock the counter", intro: "Each shelf is a menu category and each plate a product. Open a pastry to write its price tag.", anchor: "menu" },
      { view: "highlights", label: "Today’s highlights", title: "Today’s highlights", intro: "Three gilded places in the window. Choose the pastries and set their order.", anchor: "featured-menu" },
      { view: "story", label: "Baker’s story", title: "The baker’s story", intro: "Who bakes, since when, and what they care about.", anchor: "about" },
      { view: "gallery", label: "Shop photos", title: "Shop photos", intro: "Framed on the shop wall. Replace, caption, reorder or take a photo down.", anchor: "gallery" },
      { view: "visit", label: "Hours & address", title: "Hours & address", intro: "The sign on the door for each day, and the card customers take home.", anchor: "contact" },
      { view: "details", label: "Site details", title: "Site details", intro: "Logo, search and sharing, and how the website first appears.", anchor: "home" },
    ],
    words: { item: "Pastry", items: "Pastries", category: "Shelf", categories: "Shelves", highlightsShown: "gilded places", addItem: "Add a pastry", addCategory: "Add a shelf", photoWall: "Shop photos" },
  },
};

type SectionType = CafeWebsiteContentV3["presentation"]["sections"][number]["type"];
/** The page section each editor view belongs to; the favourites are printed at the top of the menu section. */
const viewSectionType: Record<StudioView, SectionType | undefined> = { welcome: "home", highlights: "menu", menu: "menu", story: "about", gallery: "gallery", visit: "contact", details: undefined };

/** The editor's tabs in the order the sections appear on the page: the opening first, the site settings last. */
export function orderStudioSections(skin: StudioSkin, content: Pick<CafeWebsiteContentV3, "presentation">): StudioSectionConfig[] {
  const place = (view: StudioView) => {
    if (view === "welcome") return -1;
    const type = viewSectionType[view];
    const index = type ? content.presentation.sections.findIndex((section) => section.type === type) : -1;
    if (index < 0) return view === "details" ? Number.MAX_SAFE_INTEGER : content.presentation.sections.length;
    return view === "highlights" ? index - 0.5 : index;
  };
  return [...skin.sections].sort((left, right) => place(left.view) - place(right.view));
}

/** Where the preview goes for an editor section: its own spot first, then the page section that holds it. */
export function studioSectionAnchors(entry: StudioSectionConfig, content: Pick<CafeWebsiteContentV3, "presentation">): string[] {
  const type = viewSectionType[entry.view];
  const holder = type && type !== "home" ? content.presentation.sections.find((section) => section.type === type)?.id : undefined;
  return holder && holder !== entry.anchor ? [entry.anchor, holder] : [entry.anchor];
}

export function studioSkinFor(templateId?: string | null): StudioSkin | undefined {
  return templateId && templateId in studioSkins ? studioSkins[templateId as StudioSkinTemplateId] : undefined;
}
