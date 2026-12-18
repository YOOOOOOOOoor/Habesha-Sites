/**
 * The three template-specific studios share one editor; a skin supplies the template's voice
 * (section names, headings, copy and tour) and its visual identity (CSS class). Admin and customer
 * studios use the same skins.
 */
export type StudioView = "welcome" | "menu" | "highlights" | "story" | "gallery" | "visit" | "details";
export type StudioSkinId = "urban" | "heritage" | "butter";
export type StudioSkinTemplateId = "cafe-urban" | "cafe-heritage" | "butter-crumb";

export type StudioSectionConfig = { view: StudioView; label: string; title: string; intro: string; anchor: string };
export type StudioTourStep = { target: string; title: string; body: string; view?: StudioView; mobileTarget?: string };
export type StudioSkin = {
  id: StudioSkinId;
  templateId: StudioSkinTemplateId;
  name: string;
  subtitle: string;
  sections: StudioSectionConfig[];
  words: { item: string; items: string; category: string; categories: string; highlightsShown: string; addItem: string; addCategory: string; photoWall: string };
  tour: StudioTourStep[];
};

const commonTour = (skin: { words: StudioSkin["words"]; menuView: string; highlights: string }): StudioTourStep[] => [
  { target: ".ts-tabs", title: "Pick a part of the page", body: "Each tab opens one part of the homepage. The controls appear in the panel, and the preview jumps to that part of the site." },
  { target: ".ts-work", mobileTarget: ".ts-viewswitch", title: "Edit on one side, see it on the other", body: "The panel holds the controls; the preview is the real website and updates as you type. Each side scrolls on its own. On a phone, switch between Editor and Preview." },
  { target: ".ts-vis", view: "menu", title: "Show or hide a section", body: "Switch a section off to take it, and its link in the navigation, off the homepage. Its content is kept, so you can switch it back on at any time." },
  { target: ".ts-category", view: "menu", title: `${skin.words.categories} and ${skin.words.items}`, body: `Rename a ${skin.words.category.toLowerCase()}, reorder it, or add ${skin.words.items.toLowerCase()}. Click a ${skin.words.item.toLowerCase()} to edit its photo, name, description, price and ${skin.words.category.toLowerCase()}.` },
  { target: ".ts-highlights", view: "highlights", title: skin.highlights, body: "Mark up to three items to feature on the homepage and set their order." },
  { target: ".ts-preview-tools", mobileTarget: ".ts-viewswitch", title: "Check every screen size", body: "Desktop, Tablet and Phone render the site at their real widths, so you see each layout exactly as visitors will." },
  { target: ".ts-save", title: "Save your work", body: "Changes are kept in this editor until you save. You will be warned before leaving with unsaved changes." },
];

export const studioSkins: Record<StudioSkinTemplateId, StudioSkin> = {
  "cafe-urban": {
    id: "urban",
    templateId: "cafe-urban",
    name: "Café Urban",
    subtitle: "Street poster studio",
    sections: [
      { view: "welcome", label: "Poster", title: "The big poster", intro: "Name, stacked headline, tilted photo card and the two actions at the top of the page.", anchor: "home" },
      { view: "menu", label: "Menu board", title: "Menu board", intro: "Categories are the boards; every line is an item. Click an item to edit it.", anchor: "menu" },
      { view: "highlights", label: "On the bar", title: "On the bar right now", intro: "Up to three favourites printed as posters above the menu board.", anchor: "menu" },
      { view: "gallery", label: "Film strip", title: "Film strip", intro: "The scrolling strip of photos. Replace, caption, reorder or remove frames.", anchor: "gallery" },
      { view: "story", label: "Story", title: "Our story", intro: "Who you are and why you do it.", anchor: "about" },
      { view: "visit", label: "Find us", title: "Find us", intro: "Opening hours, address and how to reach you.", anchor: "contact" },
      { view: "details", label: "Site details", title: "Site details", intro: "Logo, search and sharing, and how the website first appears.", anchor: "home" },
    ],
    words: { item: "Item", items: "Items", category: "Board", categories: "Boards", highlightsShown: "posters", addItem: "Add an item", addCategory: "Add a board", photoWall: "Film strip" },
    tour: [],
  },
  "cafe-heritage": {
    id: "heritage",
    templateId: "cafe-heritage",
    name: "Café Heritage",
    subtitle: "Ceremony table studio",
    sections: [
      { view: "welcome", label: "The welcome", title: "The welcome", intro: "The arched welcome: your name, the greeting and the photographs either side of it.", anchor: "home" },
      { view: "menu", label: "Our menu", title: "The menu card", intro: "The paper menu card, course by course. Click a dish to edit it.", anchor: "menu" },
      { view: "highlights", label: "House favourites", title: "House favourites", intro: "Up to three dishes set under arches above the menu card.", anchor: "menu" },
      { view: "gallery", label: "Picture wall", title: "Picture wall", intro: "Framed photographs of the room, the ceremony and the food.", anchor: "gallery" },
      { view: "story", label: "Our story", title: "Our story", intro: "From the jebena: the family, the ceremony and the people behind the house.", anchor: "about" },
      { view: "visit", label: "Visit & hours", title: "Visit & hours", intro: "Opening hours for each day, the address and how to reach you.", anchor: "contact" },
      { view: "details", label: "Site details", title: "Site details", intro: "Logo, search and sharing, and how the website first appears.", anchor: "home" },
    ],
    words: { item: "Dish", items: "Dishes", category: "Course", categories: "Courses", highlightsShown: "arches", addItem: "Add a dish", addCategory: "Add a course", photoWall: "Picture wall" },
    tour: [],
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
    tour: [],
  },
};

for (const skin of Object.values(studioSkins)) {
  skin.tour = commonTour({ words: skin.words, menuView: skin.sections.find((section) => section.view === "menu")!.label, highlights: skin.sections.find((section) => section.view === "highlights")!.title });
}

export function studioSkinFor(templateId?: string | null): StudioSkin | undefined {
  return templateId && templateId in studioSkins ? studioSkins[templateId as StudioSkinTemplateId] : undefined;
}
