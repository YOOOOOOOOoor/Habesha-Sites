import {
  BuiltInTemplateIdSchema,
  CafeWebsiteAnyContentSchema,
  CatalogTemplateSchema,
  GeneratedTemplateDesignConfigSchema,
  GeneratedTemplateIdSchema,
  PersonalWebsiteContentV1Schema,
  SharedWebsiteContentV1Schema,
  createInitialCafeTemplateDefaults,
  type CatalogTemplate,
  type GeneratedTemplate,
  type SharedTemplateDesignConfig,
  type TemplateCategory,
} from "@habesha/contracts";
import { z } from "zod";
import { listCafePresentationTemplates } from "./cafePresentationCatalog";
import { createRestaurantCatalogDefaults } from "@habesha/contracts";
import { sampleStoreCategories, sampleStoreProducts } from "./ecommerce/sampleStoreCatalog";

const placeholderDesign: SharedTemplateDesignConfig = {
  palette: {
    primary: "#79502F",
    accent: "#D6A75C",
    background: "#FAF7F2",
    surface: "#FFFFFF",
    text: "#29231E",
    mutedText: "#81766B",
    border: "#E9E0D5",
  },
  typography: { headingFont: "Cormorant Garamond", bodyFont: "DM Sans" },
};

const cafeModules = ["menu", "products", "team", "testimonials"] as const;
const cafeSections = ["hero", "about", "gallery", "contact", "faq", "menu", "products", "team", "testimonials"] as const;

const restaurantDefaultContent = createRestaurantCatalogDefaults;

function makeSharedDefault(name: string, description: string) {
  return SharedWebsiteContentV1Schema.parse({
    schema: { family: "shared", version: 1 },
    identity: { name, tagline: "Add your introduction" },
    hero: { title: name, text: description },
    introduction: { title: "About", body: "Add information about your business or work." },
    navigation: [{ label: "Home", href: "/" }, { label: "About", href: "/#about" }, { label: "Contact", href: "/#contact" }],
    pages: [{ id: "home", title: "Home", path: "/" }],
    gallery: [],
    contact: {},
    faq: [],
    seo: { title: name, description },
    modules: {},
  });
}

const cafeTemplates: CatalogTemplate[] = listCafePresentationTemplates().map((definition) => {
  const defaultContent = createInitialCafeTemplateDefaults(definition.id);
  return CatalogTemplateSchema.parse({
    id: definition.id,
    category: "cafe-bakery",
    displayName: definition.name,
    description: definition.description,
    source: { kind: "builtin" },
    rendererKey: definition.id === "modern-editorial" ? "cafe-legacy" : definition.id,
    contentCompatibility: { family: "cafe", version: "3" },
    defaultContent,
    // Preserve the existing visual configuration in content; reference it instead of copying tokens.
    defaultDesign: { family: "cafe-presentation", designId: defaultContent.presentation.design },
    capabilities: { modules: [...cafeModules], sections: [...cafeSections] },
  });
});

function createEcommerceTemplateDefaults() {
  const content = createInitialCafeTemplateDefaults("modern-editorial");
  content.slug = "template-ecommerce-brutalist";
  content.businessName = "Your Store";
  content.description = "A bold storefront for products worth discovering.";
  content.hero.title = "Good things.\nNo small print.";
  content.hero.description = "A flexible storefront starter. Add your own products, images, and story to make it yours.";
  delete content.hero.imageUrl;
  delete content.hero.imageAlt;
  delete content.hero.secondaryImageUrl;
  delete content.hero.secondaryImageAlt;
  // The café starter's announcement and button words do not fit a shop; the storefront has its own.
  delete content.hero.supportingNote;
  delete content.hero.primaryActionLabel;
  delete content.hero.secondaryActionLabel;
  content.productCatalog.title = "Shop the collection";
  content.productCatalog.description = "Thoughtful finds, selected for everyday life.";
  content.productCatalog.commerce = { fulfillment: "both" };
  content.productCatalog.showFeaturedOnHome = true;
  content.productCatalog.products = structuredClone(sampleStoreProducts);
  content.productCatalog.categories = structuredClone(sampleStoreCategories);
  content.about = { title: "A little about us", story: "Tell people what you care about, what you make available, and what they can expect when they shop with you." };
  content.contact = { email: "hello@example.com" };
  content.menu = undefined;
  content.gallery = undefined;
  content.faq = undefined;
  content.customSections = [];
  return content;
}

const ecommerceTemplate: CatalogTemplate = CatalogTemplateSchema.parse({
  id: "ecommerce-brutalist",
  category: "e-commerce",
  displayName: "Brutalist Supply",
  description: "A high-contrast, neo-brutalist storefront for fashion, electronics, beauty, homewares, and more.",
  source: { kind: "builtin" },
  rendererKey: "ecommerce-brutalist",
  contentCompatibility: { family: "cafe", version: "3" },
  defaultContent: createEcommerceTemplateDefaults(),
  defaultDesign: {
    palette: { primary: "#F5E900", accent: "#111111", background: "#FFFFFF", surface: "#FFFFFF", text: "#111111", mutedText: "#444444", border: "#111111" },
    typography: { headingFont: "Space Grotesk", bodyFont: "DM Sans" },
    rendererOptions: { treatment: "neo-brutalist" },
  },
  capabilities: { modules: ["products"], sections: ["hero", "about", "gallery", "contact", "products"] },
});

const newCafeTemplates: CatalogTemplate[] = ([
  { id: "butter-crumb", displayName: "Butter & Crumb", description: "A premium bakery café with fresh pastries, cakes, bread, and thoughtful coffee.", rendererKey: "butter-crumb" },
] as const).map((definition) => {
  const defaultContent = createInitialCafeTemplateDefaults(definition.id);
  return CatalogTemplateSchema.parse({
    ...definition,
    category: "cafe-bakery",
    source: { kind: "builtin" },
    contentCompatibility: { family: "cafe", version: "3" },
    defaultContent,
    defaultDesign: { family: "cafe-presentation", designId: defaultContent.presentation.design },
    capabilities: { modules: [...cafeModules], sections: [...cafeSections] },
  });
});

type NewBuiltInInput = {
  id: Exclude<z.infer<typeof BuiltInTemplateIdSchema>,
    "modern-editorial" | "premium-coffee" | "minimal-cafe" | "artisan-roastery" | "contemporary-bistro" | "ethiopian-heritage" | "cafe-urban" | "cafe-heritage" | "butter-crumb">;
  category: Exclude<TemplateCategory, "cafe-bakery">;
  displayName: string;
  description: string;
  rendererKey: string;
  modules: Array<"menu" | "services" | "products" | "portfolio" | "team" | "testimonials">;
  sections: Array<"hero" | "about" | "gallery" | "contact" | "faq" | "seo" | "menu" | "services" | "products" | "portfolio" | "team" | "testimonials">;
};

const newBuiltIns: readonly NewBuiltInInput[] = [
  { id: "restaurant-heritage", category: "restaurant", displayName: "Sable & Stone", description: "A composed fine-dining identity for thoughtful cooking and an unhurried evening.", rendererKey: "restaurant-heritage", modules: ["menu", "team", "testimonials"], sections: ["hero", "about", "gallery", "contact", "faq", "menu", "team", "testimonials"] },
  { id: "restaurant-modern", category: "restaurant", displayName: "Good Company", description: "A lively, market-led restaurant identity built around generous plates and good company.", rendererKey: "restaurant-modern", modules: ["menu", "team", "testimonials"], sections: ["hero", "about", "gallery", "contact", "menu", "team", "testimonials"] },
  { id: "interior-studio", category: "furniture-interior", displayName: "Studio Form", description: "A studio profile for interior projects, services, and team information.", rendererKey: "interior-studio", modules: ["portfolio", "services", "team", "testimonials"], sections: ["hero", "about", "gallery", "contact", "portfolio", "services", "team", "testimonials"] },
  { id: "furniture-atelier", category: "furniture-interior", displayName: "Atelier Home", description: "A furniture and interiors starting point for product collections and project imagery.", rendererKey: "furniture-atelier", modules: ["products", "portfolio", "services"], sections: ["hero", "about", "gallery", "contact", "products", "portfolio", "services"] },
  { id: "professional-services", category: "business-services", displayName: "Professional", description: "A clear business profile for services, people, and client information.", rendererKey: "professional-services", modules: ["services", "team", "testimonials"], sections: ["hero", "about", "gallery", "contact", "faq", "services", "team", "testimonials"] },
  { id: "business-consulting", category: "business-services", displayName: "Clearpoint", description: "A business consulting profile for service summaries, projects, and expertise.", rendererKey: "business-consulting", modules: ["services", "portfolio", "team", "testimonials"], sections: ["hero", "about", "gallery", "contact", "services", "portfolio", "team", "testimonials"] },
];

const additionalTemplates: CatalogTemplate[] = newBuiltIns.map((definition) => CatalogTemplateSchema.parse({
  id: definition.id,
  category: definition.category,
  displayName: definition.displayName,
  description: definition.description,
  source: { kind: "builtin" },
  rendererKey: definition.rendererKey,
  contentCompatibility: { family: "shared", version: 1 },
  defaultContent: definition.id === "restaurant-heritage"
    ? restaurantDefaultContent(definition.displayName, "luxury")
    : definition.id === "restaurant-modern"
      ? restaurantDefaultContent(definition.displayName, "modern")
      : makeSharedDefault(definition.displayName, definition.description),
  defaultDesign: definition.id === "restaurant-heritage" ? {
    palette: { primary: "#C42A1C", accent: "#241A15", background: "#F6ECDC", surface: "#FFF8EE", text: "#241A15", mutedText: "#6E5E52", border: "#E3D3BC" },
    typography: { headingFont: "Fraunces", bodyFont: "DM Sans" },
    rendererOptions: { treatment: "luxury-editorial" },
  } : definition.id === "restaurant-modern" ? {
    palette: { primary: "#E35E36", accent: "#D6EF61", background: "#F5F2EA", surface: "#FFFFFF", text: "#1C211D", mutedText: "#5D645E", border: "#D9DDD5" },
    typography: { headingFont: "Manrope", bodyFont: "DM Sans" },
    rendererOptions: { treatment: "modern-market" },
  } : placeholderDesign,
  capabilities: { modules: definition.modules, sections: definition.sections },
}));

const personalTemplates: CatalogTemplate[] = ([
  { id: "personal-portfolio", displayName: "The Portfolio", description: "A project-led portfolio for independent makers, engineers, designers, and professionals.", rendererKey: "personal-portfolio" },
  { id: "personal-brand", displayName: "The Personal Brand", description: "An expressive editorial home for creators, writers, photographers, and public-facing professionals.", rendererKey: "personal-brand" },
] as const).map((definition) => {
  const portfolio = definition.id === "personal-portfolio";
  const name = portfolio ? "Maya Bekele" : "Liya Tesfaye";
  const content = PersonalWebsiteContentV1Schema.parse({
    schema: { family: "personal", version: 1 },
    identity: { name, tagline: portfolio ? "Product designer & front-end developer" : "Stories, images, and ideas worth sharing" },
    hero: { title: portfolio ? "I make digital products feel human." : "A life seen in good light.", text: portfolio ? "I’m Maya, a product designer and developer shaping clear, useful experiences for the web." : "I’m Liya, a photographer and writer documenting people, places, and the details that make them matter.", primaryAction: { label: portfolio ? "Explore selected work" : "View the journal", href: "#work" }, secondaryAction: { label: "Get in touch", href: "#contact" } },
    introduction: { title: portfolio ? "A little about how I work" : "An independent point of view", body: portfolio ? "I partner with thoughtful teams to turn complex problems into calm, accessible products. My practice moves between research, interaction design, and hands-on prototyping." : "My work lives between observation and storytelling. I make considered images and words for people building more thoughtful ways to live and work." },
    navigation: [{ label: "Home", href: "/" }, { label: portfolio ? "Projects" : "Selected work", href: "#work" }, { label: portfolio ? "About" : "Story", href: "#about" }, { label: "Contact", href: "#contact" }],
    pages: [{ id: "home", title: "Home", path: "/" }], gallery: [], contact: { email: portfolio ? "hello@mayabekele.example" : "studio@liyatesfaye.example" }, faq: [], seo: { title: name, description: definition.description },
    modules: {
      portfolio: { version: 1, projects: portfolio ? [
        { id: "field-notes", title: "Field Notes", description: "A calmer way for researchers to capture, organize, and share what they learn.", href: "#contact" },
        { id: "brightpath", title: "Brightpath Learning", description: "A welcoming learning platform that helps families find their next step.", href: "#contact" },
        { id: "civic-map", title: "The Civic Map", description: "An open data tool that makes local climate plans easier to explore.", href: "#contact" },
      ] : [
        { id: "quiet-mornings", title: "Quiet Mornings", description: "A photo essay about the rituals that begin a day across Addis Ababa.", href: "#contact" },
        { id: "people-and-place", title: "People & Place", description: "Portraits and conversations with makers shaping their neighborhoods.", href: "#contact" },
      ] },
      services: { version: 1, items: portfolio ? [] : [{ id: "commission", name: "Photography commissions", description: "Portraits, editorial assignments, and visual stories made with care." }, { id: "writing", name: "Writing & collaboration", description: "Features, interviews, and creative direction for considered brands." }] },
      testimonials: { version: 1, items: portfolio ? [{ id: "studio", quote: "Maya brought clarity to a complicated product and made the whole team better along the way.", author: "Jonas Alemu", attribution: "Product lead, Brightpath" }] : [{ id: "editor", quote: "Liya has a rare eye for the small moments that tell the bigger story.", author: "Sara Worku", attribution: "Editor, Common Ground" }] },
      skills: { version: 1, items: portfolio ? [{ name: "Product design", tools: ["Figma", "Prototyping"], proficiency: "expert" }, { name: "Front-end development", tools: ["React", "CSS"], proficiency: "advanced" }, { name: "Research & facilitation", proficiency: "advanced" }] : [] },
      experience: { version: 1, items: portfolio ? [{ id: "independent", organization: "Independent practice", role: "Product designer & developer", startDate: "2021", description: "Working with early-stage teams on research, product direction, and shipped interfaces." }, { id: "northstar", organization: "Northstar Studio", role: "Senior product designer", startDate: "2018", endDate: "2021" }] : [] },
      education: { version: 1, items: portfolio ? [{ id: "addis", institution: "Addis Ababa University", qualification: "BSc, Computer Science", endDate: "2018" }] : [] },
      personal: { version: 1, profession: portfolio ? "Product designer & front-end developer" : "Photographer & writer", location: "Addis Ababa, Ethiopia", availability: portfolio ? "Available for select product collaborations" : "Available for editorial commissions", story: portfolio ? "I grew up curious about how things work and why some interfaces feel effortless. Today I bring design and code together to make useful things feel clear." : "I began carrying a camera to remember the feeling of a place. Over time, that practice became a way to listen, notice, and share stories with care." },
    },
  });
  return CatalogTemplateSchema.parse({ ...definition, category: "personal", source: { kind: "builtin" }, contentCompatibility: { family: "personal", version: 1 }, defaultContent: content, defaultDesign: portfolio ? {
    palette: { primary: "#C85634", accent: "#E8B76A", background: "#F7F5F0", surface: "#FFFFFF", text: "#20231F", mutedText: "#686B65", border: "#DEDCD5" }, typography: { headingFont: "Space Grotesk", bodyFont: "DM Sans" }, rendererOptions: { treatment: "project-led" },
  } : {
    palette: { primary: "#6A3E36", accent: "#C48C64", background: "#F2EDE5", surface: "#FBF8F2", text: "#322821", mutedText: "#786D63", border: "#DCD2C6" }, typography: { headingFont: "Cormorant Garamond", bodyFont: "Manrope" }, rendererOptions: { treatment: "editorial-story" },
  }, capabilities: { modules: ["portfolio", "services", "testimonials"], sections: ["hero", "about", "gallery", "contact", "services", "portfolio", "testimonials"] } });
});

/** The twelve application-defined templates. Generated café entries are adapted separately. */
export const builtInTemplateCatalog: readonly CatalogTemplate[] = [...cafeTemplates, ...newCafeTemplates, ...additionalTemplates, ...personalTemplates, ecommerceTemplate];

export interface CatalogVisibilityState {
  templateId: string;
  isVisible: boolean;
}

export interface CatalogTemplateAvailability {
  template: CatalogTemplate;
  isVisible: boolean;
  isArchived: boolean;
  isSelectable: boolean;
}

export function adaptGeneratedCafeTemplate(template: GeneratedTemplate): CatalogTemplateAvailability {
  const sections = [...new Set(template.compatibility.supportedSections.flatMap((section) => {
    if (section === "home") return ["hero" as const];
    if (section === "custom") return [];
    return [section as "menu" | "about" | "gallery" | "contact" | "faq"];
  }))];
  const adapted = CatalogTemplateSchema.parse({
    id: template.templateId,
    category: "cafe-bakery",
    displayName: template.displayName,
    description: template.description,
    source: { kind: "generated", generatedTemplateId: template.templateId },
    rendererKey: "cafe-legacy",
    contentCompatibility: { family: "cafe", version: "3" },
    ...(template.contentConfig ? { defaultContent: template.contentConfig } : {}),
    defaultDesign: template.designConfig,
    capabilities: { modules: ["menu", "products"], sections },
  });
  const isVisible = template.isVisible;
  const isArchived = template.status === "archived";
  return { template: adapted, isVisible, isArchived, isSelectable: isVisible && !isArchived };
}

function visibilityFor(templateId: string, visibility: ReadonlyMap<string, boolean> | readonly CatalogVisibilityState[]): boolean {
  if (Array.isArray(visibility)) return visibility.find((state) => state.templateId === templateId)?.isVisible ?? true;
  return (visibility as ReadonlyMap<string, boolean>).get(templateId) ?? true;
}

export function resolveCatalogTemplateForExistingAssignment(
  templateId: string,
  generatedTemplates: readonly GeneratedTemplate[] = [],
  visibility: ReadonlyMap<string, boolean> | readonly CatalogVisibilityState[] = [],
): CatalogTemplateAvailability | undefined {
  const builtIn = builtInTemplateCatalog.find((entry) => entry.id === templateId);
  if (builtIn) return { template: builtIn, isVisible: visibilityFor(templateId, visibility), isArchived: false, isSelectable: visibilityFor(templateId, visibility) };
  const legacyCafe = legacyCafeTemplateForExistingAssignment(templateId);
  if (legacyCafe) return { template: legacyCafe, isVisible: visibilityFor(templateId, visibility), isArchived: false, isSelectable: false };
  const generated = generatedTemplates.find((entry) => entry.templateId === templateId);
  return generated ? adaptGeneratedCafeTemplate(generated) : undefined;
}

const legacyCafeTemplateNames = {
  "premium-coffee": "Noir",
  "minimal-cafe": "Minimal",
  "artisan-roastery": "Artisan",
  "contemporary-bistro": "Urban",
  "ethiopian-heritage": "Heritage",
  "sunday-social": "Sunday Social",
} as const;

function legacyCafeTemplateForExistingAssignment(templateId: string): CatalogTemplate | undefined {
  if (!(templateId in legacyCafeTemplateNames)) return undefined;
  const id = templateId as keyof typeof legacyCafeTemplateNames;
  const defaultContent = createInitialCafeTemplateDefaults(id);
  return CatalogTemplateSchema.parse({
    id,
    category: "cafe-bakery",
    displayName: legacyCafeTemplateNames[id],
    description: "A retained legacy café assignment.",
    source: { kind: "builtin" },
    rendererKey: "cafe-legacy",
    contentCompatibility: { family: "cafe", version: "3" },
    defaultContent,
    defaultDesign: { family: "cafe-presentation", designId: defaultContent.presentation.design },
    capabilities: { modules: [...cafeModules], sections: [...cafeSections] },
  });
}

/** Selection rejects hidden/archived entries; existing assignments use the resolver above. */
export function resolveCatalogTemplateForSelection(
  templateId: string,
  generatedTemplates: readonly GeneratedTemplate[] = [],
  visibility: ReadonlyMap<string, boolean> | readonly CatalogVisibilityState[] = [],
): CatalogTemplateAvailability | undefined {
  const resolved = resolveCatalogTemplateForExistingAssignment(templateId, generatedTemplates, visibility);
  return resolved?.isSelectable ? resolved : undefined;
}

export type LegacyCafeWebsiteResolution = {
  kind: "legacy-cafe";
  catalogTemplate: CatalogTemplate;
  content: z.infer<typeof CafeWebsiteAnyContentSchema>;
  presentationDesignId: string;
  generatedDesignConfig?: z.infer<typeof GeneratedTemplateDesignConfigSchema>;
  catalogTemplateIdWasPresent: false;
};

export type CatalogWebsiteResolution = {
  kind: "catalog";
  catalogTemplate: CatalogTemplate;
  content: unknown;
  generatedDesignConfig?: z.infer<typeof GeneratedTemplateDesignConfigSchema>;
  catalogTemplateIdWasPresent: true;
};

/** Resolves old café content without altering it; new catalog identities take precedence when present. */
export function resolveWebsiteTemplateIdentity(input: {
  catalogTemplateId?: string | null;
  content: unknown;
  generatedDesignConfig?: unknown;
  generatedTemplates?: readonly GeneratedTemplate[];
  visibility?: ReadonlyMap<string, boolean> | readonly CatalogVisibilityState[];
}): LegacyCafeWebsiteResolution | CatalogWebsiteResolution {
  const inputRecord = input.content && typeof input.content === "object" && !Array.isArray(input.content)
    ? input.content as Record<string, unknown>
    : undefined;
  const rawGeneratedDesignConfig = input.generatedDesignConfig ?? inputRecord?.generatedDesignConfig;
  const generatedDesignConfig = rawGeneratedDesignConfig == null
    ? undefined
    : GeneratedTemplateDesignConfigSchema.parse(rawGeneratedDesignConfig);

  if (input.catalogTemplateId) {
    let resolved = resolveCatalogTemplateForExistingAssignment(input.catalogTemplateId, input.generatedTemplates, input.visibility);
    // Public rendering uses the immutable generated design snapshot; it does
    // not need the mutable Admin library record to keep an existing site live.
    if (!resolved && GeneratedTemplateIdSchema.safeParse(input.catalogTemplateId).success && generatedDesignConfig) {
      const generatedId = GeneratedTemplateIdSchema.parse(input.catalogTemplateId);
      resolved = {
        template: CatalogTemplateSchema.parse({
          id: generatedId,
          category: "cafe-bakery",
          displayName: "Generated café template",
          source: { kind: "generated", generatedTemplateId: generatedId },
          rendererKey: "cafe-legacy",
          contentCompatibility: { family: "cafe", version: "3" },
          defaultDesign: generatedDesignConfig,
          capabilities: { modules: ["menu", "products"], sections: ["hero", "about", "gallery", "contact", "faq", "menu", "products"] },
        }),
        isVisible: true,
        isArchived: false,
        isSelectable: true,
      };
    }
    if (!resolved) throw new Error("The selected catalog template is not registered.");
    return {
      kind: "catalog",
      catalogTemplate: resolved.template,
      content: input.content,
      ...(generatedDesignConfig ? { generatedDesignConfig } : {}),
      catalogTemplateIdWasPresent: true,
    };
  }

  // Match the existing renderer registry's treatment of API-only presentation data.
  const { generatedDesignConfig: _generatedDesignConfig, platformBrandingEnabled: _platformBrandingEnabled, catalogTemplateId: _catalogTemplateId, ...persistedContent } = inputRecord ?? {};
  const content = CafeWebsiteAnyContentSchema.parse(persistedContent);
  const presentationDesignId = content.templateVersion === "1"
    ? "modern-editorial"
    : content.presentation.design;
  const cafeEntry = builtInTemplateCatalog.find((entry) => entry.id === presentationDesignId)
    ?? legacyCafeTemplateForExistingAssignment(presentationDesignId);
  if (!cafeEntry) throw new Error("The legacy café presentation design is not registered.");
  return {
    kind: "legacy-cafe",
    catalogTemplate: cafeEntry,
    content,
    presentationDesignId,
    ...(generatedDesignConfig ? { generatedDesignConfig } : {}),
    catalogTemplateIdWasPresent: false,
  };
}

export function isBuiltInTemplateId(value: string): boolean {
  return BuiltInTemplateIdSchema.safeParse(value).success;
}
