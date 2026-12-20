import type { CatalogLibraryImage } from "./CatalogImagePicker";

/**
 * The five catalog-template studios share one shell; a skin supplies the template's voice (section
 * names and headings) and its visual identity (the `ts--<id>` CSS class). Admin (template defaults)
 * and customer (own website) studios use the same skins.
 */
export type CatalogSkinId = "sable" | "goodco" | "folio" | "brand" | "brutal";
export type CatalogTemplateId = "restaurant-heritage" | "restaurant-modern" | "personal-portfolio" | "personal-brand" | "ecommerce-brutalist";
export type CatalogSection = { view: string; label: string; title: string; intro: string; anchor?: string; path?: string };
export type CatalogSkin = {
  id: CatalogSkinId;
  templateId: CatalogTemplateId;
  name: string;
  subtitle: string;
  sections: CatalogSection[];
  library: CatalogLibraryImage[];
};

const unsplash = (id: string, label: string, alt: string, width = 1400): CatalogLibraryImage => ({ url: `https://images.unsplash.com/${id}?auto=format&fit=crop&w=${width}&q=85`, label, alt });
const restaurantLibrary: CatalogLibraryImage[] = [
  unsplash("photo-1414235077428-338989a2e8c0", "Dining room", "Warmly lit restaurant dining room set for dinner", 1800),
  unsplash("photo-1547592180-85f173990554", "Plated dish", "Seasonal ingredients arranged for a composed dish", 1000),
  unsplash("photo-1544025162-d76694265947", "Main course", "Carefully plated main course", 1000),
  unsplash("photo-1577219491135-ce391730fb2c", "Chef at work", "Chef preparing a meal in a restaurant kitchen", 1000),
  unsplash("photo-1517248135467-4c7edcad34c4", "Intimate tables", "Contemporary restaurant interior with intimate tables"),
  unsplash("photo-1498837167922-ddd27525d352", "Ingredients", "Fresh vegetables and herbs ready for cooking", 1000),
  unsplash("photo-1473093295043-cdd812d0e601", "Fresh pasta", "Fresh pasta with herbs and seasonal vegetables", 1000),
  unsplash("photo-1488477181946-6428a0291777", "Dessert", "Dessert finished with fresh fruit", 1000),
  unsplash("photo-1559339352-11d035aa65de", "Candlelit table", "Restaurant table and candlelit dining details"),
];
const portfolioLibrary: CatalogLibraryImage[] = [
  ["personal-portfolio-hero", "Code on a desk", "Laptop showing a code editor on a developer’s desk"],
  ["personal-portfolio-about", "Quiet workspace", "Minimal interior workspace with a desk and laptop"],
  ["personal-portfolio-field-notes", "Notebook & laptop", "Laptop, notebook, and keyboard arranged on a clean desk"],
  ["personal-portfolio-brightpath", "Editing setup", "Photo editing workspace with a laptop, tablet, and mouse"],
  ["personal-portfolio-civic-map", "Home office", "Minimal modern home office with a laptop and wooden desk"],
].map(([file, label, alt]) => ({ url: `/assets/${file}.webp`, label: label!, alt }));
const brandLibrary: CatalogLibraryImage[] = [
  ["personal-brand-hero", "Studio portrait", "Black and white studio portrait of a woman"],
  ["personal-brand-story", "Artist’s studio", "Artist’s studio with a desk, chair, and large window"],
  ["personal-brand-studio-session", "Studio session", "Photographer making a portrait during a studio session"],
  ["personal-brand-photographer-work", "On location", "Photographer holding a vintage camera outdoors"],
  ["personal-brand-gallery-reading", "Reading by the window", "Woman reading beside a window"],
  ["personal-brand-gallery-architecture", "Light & stairs", "Quiet white interior with a staircase and window"],
  ["personal-brand-gallery-photographer", "Making a photograph", "Woman making a photograph outdoors"],
].map(([file, label, alt]) => ({ url: `/assets/${file}.webp`, label: label!, alt }));

export const catalogSkins: Record<CatalogTemplateId, CatalogSkin> = {
  "restaurant-heritage": {
    id: "sable", templateId: "restaurant-heritage", name: "Sable & Stone", subtitle: "The maître d’s ledger",
    library: restaurantLibrary,
    sections: [
      { view: "welcome", label: "The welcome", title: "The welcome", intro: "Your name, the opening line and the first photograph guests see.", anchor: "ss-hero-name" },
      { view: "menu", label: "The carte", title: "The carte", intro: "Courses and dishes, written the way you would print them. Open a dish to edit it.", path: "/menu" },
      { view: "signatures", label: "Signatures", title: "Signature dishes", intro: "Up to four dishes presented on the homepage, in the order you set.", anchor: "ss-featured-title" },
      { view: "house", label: "The house", title: "The house & its people", intro: "The introduction, the kitchen’s story and the people behind the evening.", anchor: "ss-intro-title" },
      { view: "gallery", label: "The room", title: "The room, in photographs", intro: "Photographs of the dining room, the pass and the table.", anchor: "ss-gallery-title" },
      { view: "guests", label: "Guests’ words", title: "Guests’ words", intro: "Short quotations from guests, shown in the dining-room band.", anchor: "ss-reviews-title" },
      { view: "visit", label: "Hours & visit", title: "Hours, address & reservations", intro: "When you are open, where to find you and how guests reach you.", anchor: "ss-visit-title" },
      { view: "details", label: "Site details", title: "Site details", intro: "Logo, colours, search and sharing, and the footer’s small print." },
    ],
  },
  "restaurant-modern": {
    id: "goodco", templateId: "restaurant-modern", name: "Good Company", subtitle: "Market board",
    library: restaurantLibrary,
    sections: [
      { view: "welcome", label: "Front of house", title: "Front of house", intro: "The big hello: headline, buttons, the stamp and the photo that sells the place.", anchor: "rm-hero" },
      { view: "menu", label: "The board", title: "Today’s board", intro: "Sections and plates. Write it like the chalkboard — short, generous, honest.", path: "/menu" },
      { view: "signatures", label: "Crowd favourites", title: "Crowd favourites", intro: "Pick three plates for the homepage. Big photos work best here.", anchor: "rm-featured" },
      { view: "house", label: "Our people", title: "Our people & story", intro: "Who cooks, who pours, and what kind of place this is.", anchor: "rm-intro" },
      { view: "gallery", label: "The room", title: "The room, in motion", intro: "Photos of busy tables, the kitchen and the good nights.", anchor: "rm-gallery-preview" },
      { view: "guests", label: "Good words", title: "Good words", intro: "What regulars say about you.", anchor: "rm-testimonials" },
      { view: "visit", label: "Come through", title: "Come through", intro: "Hours, address and the ways to reach you.", anchor: "rm-splash" },
      { view: "details", label: "Site details", title: "Site details", intro: "Logo, colours, search and sharing, and the footer." },
    ],
  },
  "personal-portfolio": {
    id: "folio", templateId: "personal-portfolio", name: "The Portfolio", subtitle: "Graphite workbench",
    library: portfolioLibrary,
    sections: [
      { view: "intro", label: "Introduction", title: "Introduction", intro: "Your headline, a short pitch and the facts people look for first.", anchor: "top" },
      { view: "projects", label: "Projects", title: "Projects", intro: "Every project gets a title, an image, a category and a case study. Open one to edit it.", anchor: "work" },
      { view: "featured", label: "Featured", title: "Featured projects", intro: "Choose the projects shown first and pinned beside your introduction.", anchor: "top" },
      { view: "about", label: "About", title: "About you", intro: "How you work, your story and what collaborators say.", anchor: "about" },
      { view: "expertise", label: "Expertise", title: "Skills & experience", intro: "Your toolkit, roles and education.", anchor: "skills" },
      { view: "contact", label: "Contact", title: "Contact & links", intro: "How people reach you, and your professional profiles.", anchor: "contact" },
      { view: "details", label: "Site details", title: "Site details", intro: "Name, logo, search and sharing." },
    ],
  },
  "personal-brand": {
    id: "brand", templateId: "personal-brand", name: "The Personal Brand", subtitle: "Editor’s desk",
    library: brandLibrary,
    sections: [
      { view: "cover", label: "The cover", title: "The cover", intro: "Headline, a line of introduction and the portrait that opens the issue.", anchor: "top" },
      { view: "bio", label: "Your bio", title: "Your bio", intro: "The person behind the work: introduction, story and what you do.", anchor: "about" },
      { view: "featured", label: "Featured", title: "Featured work", intro: "Stories, collaborations and projects. Choose what leads the issue.", anchor: "work" },
      { view: "offerings", label: "Offerings", title: "Ways to work together", intro: "Services, commissions and collaborations.", anchor: "services" },
      { view: "media", label: "Media", title: "Media & photographs", intro: "A visual notebook: the photographs between the stories.", anchor: "journal" },
      { view: "words", label: "Kind words", title: "Kind words", intro: "Quotes from editors, clients and collaborators.", anchor: "contact" },
      { view: "connect", label: "Social & contact", title: "Social & contact", intro: "Where people follow you, and how they get in touch.", anchor: "contact" },
      { view: "details", label: "Site details", title: "Site details", intro: "Name, logo, search and sharing." },
    ],
  },
  "ecommerce-brutalist": {
    id: "brutal", templateId: "ecommerce-brutalist", name: "Brutalist Supply", subtitle: "Stock room",
    library: [],
    sections: [
      { view: "storefront", label: "Storefront", title: "Storefront", intro: "The announcement bar, headline, buttons and hero image.", anchor: "eb-hero" },
      { view: "products", label: "Products", title: "Products", intro: "Every product: photos, name, price, category and description. Open one to edit it.", path: "/products" },
      { view: "categories", label: "Categories", title: "Categories", intro: "Group products so shoppers can browse. The homepage shows a tile for each one in use.", anchor: "eb-categories" },
      { view: "drop", label: "Featured drop", title: "Featured drop", intro: "The products pushed on the homepage, and the collection’s heading.", anchor: "eb-featured" },
      { view: "about", label: "About", title: "About the store", intro: "A short note from the people behind the store.", anchor: "about" },
      { view: "contact", label: "Contact & orders", title: "Contact & orders", intro: "How shoppers reach you, and how orders are delivered and paid for.", anchor: "contact" },
      { view: "details", label: "Site details", title: "Site details", intro: "Logo, store colours, search and sharing." },
    ],
  },
};


export function catalogSkinFor(templateId?: string | null): CatalogSkin | undefined {
  return templateId && templateId in catalogSkins ? catalogSkins[templateId as CatalogTemplateId] : undefined;
}
