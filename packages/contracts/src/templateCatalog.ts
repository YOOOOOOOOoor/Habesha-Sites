import { z } from "zod";
import { CafeWebsiteAnyContentSchema, CafeWebsiteContentV3Schema, CafeWebsiteEditorAnyContentSchema } from "./cafeTemplate.js";
import { GeneratedTemplateDesignConfigSchema, GeneratedTemplateIdSchema } from "./generatedTemplate.js";
import { CafeTemplateDesignIdSchema } from "./templateDesign.js";

export const TemplateCategorySchema = z.enum([
  "restaurant",
  "cafe-bakery",
  "personal",
  "furniture-interior",
  "business-services",
  "e-commerce",
]);
export type TemplateCategory = z.infer<typeof TemplateCategorySchema>;

export const BuiltInTemplateIdSchema = z.enum([
  "modern-editorial",
  "premium-coffee",
  "minimal-cafe",
  "artisan-roastery",
  "contemporary-bistro",
  "ethiopian-heritage",
  "restaurant-heritage",
  "restaurant-modern",
  "sunday-social",
  "butter-crumb",
  "cafe-urban",
  "cafe-heritage",
  "personal-portfolio",
  "personal-brand",
  "personal-editorial",
  "interior-studio",
  "furniture-atelier",
  "professional-services",
  "business-consulting",
  "ecommerce-brutalist",
]);
export type BuiltInTemplateId = z.infer<typeof BuiltInTemplateIdSchema>;

export const CatalogTemplateIdSchema = z.union([
  BuiltInTemplateIdSchema,
  GeneratedTemplateIdSchema,
]);
export type CatalogTemplateId = z.infer<typeof CatalogTemplateIdSchema>;

/** Server-side allowlist: catalog presence alone never grants assignment. */
export const SelectableBuiltInTemplateIdSchema = z.enum([
  "modern-editorial", "cafe-urban", "cafe-heritage", "butter-crumb",
  "restaurant-heritage", "restaurant-modern", "personal-portfolio", "personal-brand", "ecommerce-brutalist",
]);
export type SelectableBuiltInTemplateId = z.infer<typeof SelectableBuiltInTemplateIdSchema>;

/** Built-ins whose content/defaults/media contracts are supported by the platform. */
export const PlatformBuiltInTemplateIdSchema = SelectableBuiltInTemplateIdSchema;
export type PlatformBuiltInTemplateId = z.infer<typeof PlatformBuiltInTemplateIdSchema>;

export const PersonalBuiltInTemplateIdSchema = z.enum(["personal-portfolio", "personal-brand"]);
export type PersonalBuiltInTemplateId = z.infer<typeof PersonalBuiltInTemplateIdSchema>;
export function isPersonalBuiltInTemplateId(value: string): value is PersonalBuiltInTemplateId {
  return PersonalBuiltInTemplateIdSchema.safeParse(value).success;
}
export function isSelectableBuiltInTemplateId(value: string): boolean {
  return SelectableBuiltInTemplateIdSchema.safeParse(value).success;
}

const NonEmptyTextSchema = z.string().trim().min(1);
const OptionalDescriptionSchema = z.string().trim().max(500).optional();

/** Public, serializable media reference used by shared content modules. */
export const SharedMediaReferenceSchema = z.object({
  url: z.string().trim().min(1).max(2048),
  alt: z.string().trim().max(300).optional(),
  caption: z.string().trim().max(300).optional(),
}).strict();
export type SharedMediaReference = z.infer<typeof SharedMediaReferenceSchema>;

const SharedActionSchema = z.object({
  label: NonEmptyTextSchema.max(80),
  href: NonEmptyTextSchema.max(2048),
}).strict();

export const SharedMenuModuleSchema = z.object({
  version: z.literal(1),
  categories: z.array(z.object({
    id: NonEmptyTextSchema.max(80),
    name: NonEmptyTextSchema.max(120),
    description: z.string().max(500).optional(),
    items: z.array(z.object({
      id: NonEmptyTextSchema.max(80),
      name: NonEmptyTextSchema.max(120),
      description: z.string().max(500).optional(),
      price: z.string().trim().max(80).optional(),
      image: SharedMediaReferenceSchema.optional(),
    }).strict()).max(100),
  }).strict()).max(30),
}).strict();
export type SharedMenuModule = z.infer<typeof SharedMenuModuleSchema>;

export const SharedServicesModuleSchema = z.object({
  version: z.literal(1),
  items: z.array(z.object({
    id: NonEmptyTextSchema.max(80),
    name: NonEmptyTextSchema.max(120),
    description: z.string().max(1500).optional(),
    image: SharedMediaReferenceSchema.optional(),
    action: SharedActionSchema.optional(),
  }).strict()).max(100),
}).strict();
export type SharedServicesModule = z.infer<typeof SharedServicesModuleSchema>;

export const SharedProductsModuleSchema = z.object({
  version: z.literal(1),
  items: z.array(z.object({
    id: NonEmptyTextSchema.max(80),
    name: NonEmptyTextSchema.max(120),
    description: z.string().max(1500).optional(),
    price: z.string().trim().max(80).optional(),
    image: SharedMediaReferenceSchema.optional(),
  }).strict()).max(200),
}).strict();
export type SharedProductsModule = z.infer<typeof SharedProductsModuleSchema>;

export const SharedPortfolioModuleSchema = z.object({
  version: z.literal(1),
  projects: z.array(z.object({
    id: NonEmptyTextSchema.max(80),
    title: NonEmptyTextSchema.max(160),
    description: z.string().max(2000).optional(),
    image: SharedMediaReferenceSchema.optional(),
    href: z.string().trim().max(2048).optional(),
  }).strict()).max(200),
}).strict();
export type SharedPortfolioModule = z.infer<typeof SharedPortfolioModuleSchema>;

export const SharedTeamModuleSchema = z.object({
  version: z.literal(1),
  members: z.array(z.object({
    id: NonEmptyTextSchema.max(80),
    name: NonEmptyTextSchema.max(160),
    role: z.string().trim().max(120).optional(),
    biography: z.string().max(1500).optional(),
    image: SharedMediaReferenceSchema.optional(),
  }).strict()).max(100),
}).strict();
export type SharedTeamModule = z.infer<typeof SharedTeamModuleSchema>;

export const SharedTestimonialsModuleSchema = z.object({
  version: z.literal(1),
  items: z.array(z.object({
    id: NonEmptyTextSchema.max(80),
    quote: NonEmptyTextSchema.max(2000),
    author: NonEmptyTextSchema.max(160),
    attribution: z.string().trim().max(160).optional(),
  }).strict()).max(100),
}).strict();
export type SharedTestimonialsModule = z.infer<typeof SharedTestimonialsModuleSchema>;

export const SharedRestaurantAppearanceSchema = z.object({
  palette: z.object({
    primary: z.string().regex(/^#[0-9a-f]{6}$/iu),
    accent: z.string().regex(/^#[0-9a-f]{6}$/iu),
    background: z.string().regex(/^#[0-9a-f]{6}$/iu),
    surface: z.string().regex(/^#[0-9a-f]{6}$/iu),
    text: z.string().regex(/^#[0-9a-f]{6}$/iu),
    mutedText: z.string().regex(/^#[0-9a-f]{6}$/iu),
    border: z.string().regex(/^#[0-9a-f]{6}$/iu),
  }).strict(),
  typography: z.object({ headingFont: NonEmptyTextSchema.max(160), bodyFont: NonEmptyTextSchema.max(160) }).strict(),
  sectionSpacing: z.enum(["compact", "standard", "spacious"]),
}).strict();
export type SharedRestaurantAppearance = z.infer<typeof SharedRestaurantAppearanceSchema>;

export const SharedRestaurantModuleSchema = z.object({
  version: z.literal(1),
  rendererCopy: z.record(z.string().trim().min(1).max(120), z.string().max(2000)).optional(),
  appearance: SharedRestaurantAppearanceSchema.optional(),
  brandDescriptor: z.string().trim().max(120).optional(),
  headerAction: SharedActionSchema.optional(),
  footerDescription: z.string().max(1000).optional(),
  copyrightText: z.string().trim().max(300).optional(),
  menuHeading: z.string().trim().max(200).optional(),
  heroEyebrow: z.string().trim().max(160).optional(),
  heroImageCaption: z.string().trim().max(200).optional(),
  introductionEyebrow: z.string().trim().max(160).optional(),
}).strict();
export type SharedRestaurantModule = z.infer<typeof SharedRestaurantModuleSchema>;

/**
 * Known modules are validated strictly; unknown JSON keys are retained and
 * constrained to serializable JSON values so clients cannot drop opaque data.
 */
export const SharedContentModulesSchema = z.object({
  menu: SharedMenuModuleSchema.optional(),
  services: SharedServicesModuleSchema.optional(),
  products: SharedProductsModuleSchema.optional(),
  portfolio: SharedPortfolioModuleSchema.optional(),
  team: SharedTeamModuleSchema.optional(),
  testimonials: SharedTestimonialsModuleSchema.optional(),
  restaurant: SharedRestaurantModuleSchema.optional(),
}).catchall(z.json());
export type SharedContentModules = z.infer<typeof SharedContentModulesSchema>;

export const SharedWebsiteContentV1Schema = z.object({
  schema: z.object({ family: z.literal("shared"), version: z.literal(1) }).strict(),
  settings: z.object({ disableAnimations: z.boolean().default(false) }).strict().optional(),
  identity: z.object({
    name: NonEmptyTextSchema.max(200),
    tagline: z.string().trim().max(300).optional(),
    logo: SharedMediaReferenceSchema.optional(),
  }).strict(),
  hero: z.object({
    title: z.string().trim().max(240).optional(),
    text: z.string().max(2000).optional(),
    image: SharedMediaReferenceSchema.optional(),
    primaryAction: SharedActionSchema.optional(),
    secondaryAction: SharedActionSchema.optional(),
  }).strict().optional(),
  introduction: z.object({
    title: z.string().trim().max(200).optional(),
    body: z.string().max(5000).optional(),
    image: SharedMediaReferenceSchema.optional(),
    action: SharedActionSchema.optional(),
  }).strict().optional(),
  navigation: z.array(z.object({
    label: NonEmptyTextSchema.max(80),
    href: NonEmptyTextSchema.max(2048),
  }).strict()).max(50),
  pages: z.array(z.object({
    id: NonEmptyTextSchema.max(80),
    title: NonEmptyTextSchema.max(160),
    path: NonEmptyTextSchema.max(500),
    content: z.string().max(30000).optional(),
    image: SharedMediaReferenceSchema.optional(),
  }).strict()).max(100),
  gallery: z.array(SharedMediaReferenceSchema).max(200).optional(),
  contact: z.object({
    email: z.email().max(254).optional(),
    phone: z.string().trim().max(60).optional(),
    address: z.string().trim().max(1000).optional(),
    hours: z.array(z.object({ label: NonEmptyTextSchema.max(80), value: NonEmptyTextSchema.max(120) }).strict()).max(30).optional(),
  }).strict().optional(),
  faq: z.array(z.object({
    question: NonEmptyTextSchema.max(500),
    answer: NonEmptyTextSchema.max(5000),
  }).strict()).max(100).optional(),
  seo: z.object({
    title: z.string().trim().max(200).optional(),
    description: z.string().trim().max(500).optional(),
    canonicalUrl: z.url().optional(),
    openGraphImageUrl: z.string().trim().max(2048).optional(),
    socialImage: SharedMediaReferenceSchema.optional(),
  }).strict(),
  social: z.record(z.string().trim().min(1).max(80), z.string().trim().max(2048)).optional(),
  modules: SharedContentModulesSchema,
}).strict();
export type SharedWebsiteContentV1 = z.infer<typeof SharedWebsiteContentV1Schema>;

const PersonalSkillSchema = z.object({
  name: NonEmptyTextSchema.max(100),
  tools: z.array(NonEmptyTextSchema.max(80)).max(40).optional(),
  proficiency: z.enum(["familiar", "working", "advanced", "expert"]).optional(),
}).strict();
const PersonalRoleSchema = z.object({
  id: NonEmptyTextSchema.max(80),
  organization: NonEmptyTextSchema.max(160),
  role: NonEmptyTextSchema.max(160),
  location: z.string().trim().max(160).optional(),
  startDate: z.string().trim().max(40).optional(),
  endDate: z.string().trim().max(40).optional(),
  description: z.string().max(3000).optional(),
  image: SharedMediaReferenceSchema.optional(),
  href: z.string().trim().max(2048).optional(),
}).strict();
const PersonalEducationSchema = z.object({
  id: NonEmptyTextSchema.max(80),
  institution: NonEmptyTextSchema.max(160),
  qualification: NonEmptyTextSchema.max(160),
  field: z.string().trim().max(160).optional(),
  startDate: z.string().trim().max(40).optional(),
  endDate: z.string().trim().max(40).optional(),
  description: z.string().max(2000).optional(),
}).strict();
/**
 * A Personal portfolio project: the shared project fields plus optional case-study details used by
 * project detail pages. Every added field is optional, so all existing Personal content still parses.
 * Only the Personal family uses this superset; SharedPortfolioModuleSchema is unchanged.
 */
export const PersonalPortfolioProjectSchema = SharedPortfolioModuleSchema.shape.projects.element.extend({
  category: z.string().trim().max(80).optional(),
  year: z.string().trim().max(40).optional(),
  role: z.string().trim().max(160).optional(),
  technologies: z.array(NonEmptyTextSchema.max(60)).max(30).optional(),
  body: z.string().max(10000).optional(),
  challenge: z.string().max(5000).optional(),
  solution: z.string().max(5000).optional(),
  gallery: z.array(SharedMediaReferenceSchema).max(24).optional(),
}).strict();
export type PersonalPortfolioProject = z.infer<typeof PersonalPortfolioProjectSchema>;
const PersonalPortfolioModuleSchema = z.object({
  version: z.literal(1),
  projects: z.array(PersonalPortfolioProjectSchema).max(200),
}).strict();
const PersonalContentModulesSchema = SharedContentModulesSchema.extend({
  portfolio: PersonalPortfolioModuleSchema.optional(),
  skills: z.object({ version: z.literal(1), items: z.array(PersonalSkillSchema).max(200) }).strict().optional(),
  experience: z.object({ version: z.literal(1), items: z.array(PersonalRoleSchema).max(100) }).strict().optional(),
  education: z.object({ version: z.literal(1), items: z.array(PersonalEducationSchema).max(100) }).strict().optional(),
  personal: z.object({
    version: z.literal(1),
    profession: z.string().trim().max(200).optional(),
    location: z.string().trim().max(200).optional(),
    availability: z.string().trim().max(300).optional(),
    story: z.string().max(10000).optional(),
    appearance: z.object({ palette: z.object({
      primary: z.string().regex(/^#[0-9a-f]{6}$/iu), secondary: z.string().regex(/^#[0-9a-f]{6}$/iu), accent: z.string().regex(/^#[0-9a-f]{6}$/iu),
      background: z.string().regex(/^#[0-9a-f]{6}$/iu), surface: z.string().regex(/^#[0-9a-f]{6}$/iu),
      text: z.string().regex(/^#[0-9a-f]{6}$/iu), mutedText: z.string().regex(/^#[0-9a-f]{6}$/iu),
      border: z.string().regex(/^#[0-9a-f]{6}$/iu),
    }).strict() }).strict().optional(),
  }).strict().optional(),
});

/** Personal content is a distinct persisted family with shared common website fields. */
export const PersonalWebsiteContentV1Schema = SharedWebsiteContentV1Schema.extend({
  schema: z.object({ family: z.literal("personal"), version: z.literal(1) }).strict(),
  modules: PersonalContentModulesSchema,
}).strict();
export type PersonalWebsiteContentV1 = z.infer<typeof PersonalWebsiteContentV1Schema>;

export function createInitialPersonalWebsiteContent(templateId: PersonalBuiltInTemplateId): PersonalWebsiteContentV1 {
  const portfolio = templateId === "personal-portfolio";
  const name = portfolio ? "Maya Bekele" : "Liya Tesfaye";
  return PersonalWebsiteContentV1Schema.parse({
    schema: { family: "personal", version: 1 },
    identity: { name, tagline: portfolio ? "Product designer & front-end developer" : "Photographer & writer" },
    hero: { title: portfolio ? "I make digital products feel human." : "A life seen in good light.", text: portfolio ? "I’m Maya, a product designer and developer shaping clear, useful experiences for the web." : "I’m Liya, a photographer and writer documenting people, places, and the details that make them matter.", primaryAction: { label: portfolio ? "Explore selected work" : "View the journal", href: "#work" }, secondaryAction: { label: "Get in touch", href: "#contact" } },
    introduction: { title: portfolio ? "A little about how I work" : "An independent point of view", body: portfolio ? "I partner with thoughtful teams to turn complex problems into calm, accessible products. My practice moves between research, interaction design, and hands-on prototyping." : "My work lives between observation and storytelling. I make considered images and words for people building more thoughtful ways to live and work." },
    navigation: [{ label: "Home", href: "/" }, { label: portfolio ? "Projects" : "Selected work", href: "/#work" }, { label: portfolio ? "About" : "Story", href: "/#about" }, { label: "Contact", href: "/#contact" }],
    pages: [{ id: "home", title: "Home", path: "/" }],
    gallery: [],
    contact: { email: portfolio ? "hello@mayabekele.example" : "studio@liyatesfaye.example" },
    seo: { title: name, description: portfolio ? "Selected product design and development work by Maya Bekele." : "Photography, writing, and collaborations by Liya Tesfaye." },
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
      testimonials: { version: 1, items: [{ id: "collaboration", quote: portfolio ? "Maya brought clarity to a complicated product and made the whole team better along the way." : "Liya has a rare eye for the small moments that tell the bigger story.", author: portfolio ? "Jonas Alemu" : "Sara Worku", attribution: portfolio ? "Product lead, Brightpath" : "Editor, Common Ground" }] },
      skills: { version: 1, items: portfolio ? [{ name: "Product design", tools: ["Figma", "Prototyping"], proficiency: "expert" }, { name: "Front-end development", tools: ["React", "CSS"], proficiency: "advanced" }, { name: "Research & facilitation", proficiency: "advanced" }] : [] },
      experience: { version: 1, items: portfolio ? [{ id: "independent", organization: "Independent practice", role: "Product designer & developer", startDate: "2021", description: "Working with early-stage teams on research, product direction, and shipped interfaces." }, { id: "northstar", organization: "Northstar Studio", role: "Senior product designer", startDate: "2018", endDate: "2021" }] : [] },
      education: { version: 1, items: portfolio ? [{ id: "addis", institution: "Addis Ababa University", qualification: "BSc, Computer Science", endDate: "2018" }] : [] },
      personal: { version: 1, profession: portfolio ? "Product designer & front-end developer" : "Photographer & writer", location: "Addis Ababa, Ethiopia", availability: portfolio ? "Available for select product collaborations" : "Available for editorial commissions", story: portfolio ? "I grew up curious about how things work and why some interfaces feel effortless. Today I bring design and code together to make useful things feel clear." : "I began carrying a camera to remember the feeling of a place. Over time, that practice became a way to listen, notice, and share stories with care." },
    },
  });
}

export const WebsiteContentAnySchema = z.union([CafeWebsiteAnyContentSchema, PersonalWebsiteContentV1Schema, SharedWebsiteContentV1Schema]);
export type WebsiteContentAny = z.infer<typeof WebsiteContentAnySchema>;
export const WebsiteEditorAnyContentSchema = z.union([CafeWebsiteEditorAnyContentSchema, PersonalWebsiteContentV1Schema, SharedWebsiteContentV1Schema]);
export type WebsiteEditorAnyContent = z.infer<typeof WebsiteEditorAnyContentSchema>;

export const TemplateContentCompatibilitySchema = z.discriminatedUnion("family", [
  z.object({ family: z.literal("shared"), version: z.literal(1) }).strict(),
  z.object({ family: z.literal("personal"), version: z.literal(1) }).strict(),
  z.object({ family: z.literal("cafe"), version: z.enum(["1", "2", "3"]) }).strict(),
]);
export type TemplateContentCompatibility = z.infer<typeof TemplateContentCompatibilitySchema>;

export const TemplateSourceSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("builtin") }).strict(),
  z.object({ kind: z.literal("generated"), generatedTemplateId: GeneratedTemplateIdSchema }).strict(),
]);
export type TemplateSource = z.infer<typeof TemplateSourceSchema>;

export const TemplateCapabilityModuleSchema = z.enum([
  "menu", "services", "products", "portfolio", "team", "testimonials",
]);
export type TemplateCapabilityModule = z.infer<typeof TemplateCapabilityModuleSchema>;

export const TemplateSectionSchema = z.enum([
  "hero", "about", "gallery", "contact", "faq", "seo",
  "menu", "services", "products", "portfolio", "team", "testimonials",
]);
export type TemplateSection = z.infer<typeof TemplateSectionSchema>;

export const TemplateCapabilitiesSchema = z.object({
  modules: z.array(TemplateCapabilityModuleSchema),
  sections: z.array(TemplateSectionSchema),
}).strict().superRefine((capabilities, context) => {
  if (new Set(capabilities.modules).size !== capabilities.modules.length) {
    context.addIssue({ code: "custom", path: ["modules"], message: "Capability modules must be unique." });
  }
  if (new Set(capabilities.sections).size !== capabilities.sections.length) {
    context.addIssue({ code: "custom", path: ["sections"], message: "Supported sections must be unique." });
  }
});
export type TemplateCapabilities = z.infer<typeof TemplateCapabilitiesSchema>;

/** Data-only design defaults for category-independent built-in templates. */
export const SharedTemplateDesignConfigSchema = z.object({
  palette: z.object({
    primary: z.string().regex(/^#[0-9a-f]{6}$/iu),
    accent: z.string().regex(/^#[0-9a-f]{6}$/iu),
    background: z.string().regex(/^#[0-9a-f]{6}$/iu),
    surface: z.string().regex(/^#[0-9a-f]{6}$/iu),
    text: z.string().regex(/^#[0-9a-f]{6}$/iu),
    mutedText: z.string().regex(/^#[0-9a-f]{6}$/iu),
    border: z.string().regex(/^#[0-9a-f]{6}$/iu),
  }).strict(),
  typography: z.object({
    headingFont: NonEmptyTextSchema.max(160),
    bodyFont: NonEmptyTextSchema.max(160),
  }).strict(),
  rendererOptions: z.record(z.string().trim().min(1).max(100), z.json()).optional(),
}).strict();
export type SharedTemplateDesignConfig = z.infer<typeof SharedTemplateDesignConfigSchema>;

/** Reference to the visual configuration already stored in legacy café content. */
export const LegacyCafeDesignReferenceSchema = z.object({
  family: z.literal("cafe-presentation"),
  designId: CafeTemplateDesignIdSchema,
}).strict();
export type LegacyCafeDesignReference = z.infer<typeof LegacyCafeDesignReferenceSchema>;

export const CatalogTemplateDefaultContentSchema = z.union([
  PersonalWebsiteContentV1Schema,
  SharedWebsiteContentV1Schema,
  CafeWebsiteContentV3Schema,
]);
export type CatalogTemplateDefaultContent = z.infer<typeof CatalogTemplateDefaultContentSchema>;
export const CatalogTemplateDefaultDesignSchema = z.union([
  SharedTemplateDesignConfigSchema,
  LegacyCafeDesignReferenceSchema,
  GeneratedTemplateDesignConfigSchema,
]);
export type CatalogTemplateDefaultDesign = z.infer<typeof CatalogTemplateDefaultDesignSchema>;

const CatalogTemplateSharedShape = {
  displayName: NonEmptyTextSchema.max(100),
  description: OptionalDescriptionSchema,
  rendererKey: z.string().trim().min(1).max(120).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/u),
  capabilities: TemplateCapabilitiesSchema,
};

const BuiltInCatalogTemplateSchema = z.object({
  ...CatalogTemplateSharedShape,
  id: BuiltInTemplateIdSchema,
  category: TemplateCategorySchema,
  source: z.object({ kind: z.literal("builtin") }).strict(),
  contentCompatibility: TemplateContentCompatibilitySchema,
  defaultContent: CatalogTemplateDefaultContentSchema,
  defaultDesign: z.union([SharedTemplateDesignConfigSchema, LegacyCafeDesignReferenceSchema]),
}).strict().superRefine((template, context) => {
  const contentCompatibility = template.contentCompatibility;
  const content = template.defaultContent;
  const isCafeTemplate = template.category === "cafe-bakery";
  if (isCafeTemplate !== ("family" in template.defaultDesign && template.defaultDesign.family === "cafe-presentation")) {
    context.addIssue({ code: "custom", path: ["defaultDesign"], message: "Café templates must reference legacy café presentation design; new built-ins use shared design configuration." });
  }
  const isPersonalTemplate = template.category === "personal";
  if (isPersonalTemplate !== (contentCompatibility.family === "personal")) {
    context.addIssue({ code: "custom", path: ["contentCompatibility"], message: "Personal templates must use Personal content compatibility, and Personal content must belong to the Personal category." });
  }
  if (contentCompatibility.family === "shared") {
    if (!("schema" in content) || content.schema.version !== contentCompatibility.version) {
      context.addIssue({ code: "custom", path: ["defaultContent"], message: "Default content must match the shared content compatibility version." });
    }
  } else if (contentCompatibility.family === "personal") {
    if (!PersonalWebsiteContentV1Schema.safeParse(content).success || contentCompatibility.version !== 1) {
      context.addIssue({ code: "custom", path: ["defaultContent"], message: "Default content must match the Personal content compatibility version." });
    }
  } else if (!("templateVersion" in content) || content.templateVersion !== contentCompatibility.version) {
    context.addIssue({ code: "custom", path: ["defaultContent"], message: "Default content must match the café content compatibility version." });
  }
  if (isCafeTemplate && "family" in template.defaultDesign && template.defaultDesign.family === "cafe-presentation"
    && template.defaultDesign.designId !== ("presentation" in content ? content.presentation.design : undefined)) {
    context.addIssue({ code: "custom", path: ["defaultDesign", "designId"], message: "Legacy café design reference must match the default content presentation design." });
  }
});

/** Generated catalog projections retain current café v3 constraints and may
 * lack content defaults when backed by an older generated-template record. */
const GeneratedCatalogTemplateSchema = z.object({
  ...CatalogTemplateSharedShape,
  id: GeneratedTemplateIdSchema,
  category: z.literal("cafe-bakery"),
  source: z.object({ kind: z.literal("generated"), generatedTemplateId: GeneratedTemplateIdSchema }).strict(),
  contentCompatibility: z.object({ family: z.literal("cafe"), version: z.literal("3") }).strict(),
  defaultContent: CafeWebsiteContentV3Schema.optional(),
  defaultDesign: GeneratedTemplateDesignConfigSchema,
}).strict().superRefine((template, context) => {
  if (template.id !== template.source.generatedTemplateId) {
    context.addIssue({ code: "custom", path: ["id"], message: "Generated catalog ID must match its generated template ID." });
  }
});

export const CatalogTemplateSchema = z.union([
  BuiltInCatalogTemplateSchema,
  GeneratedCatalogTemplateSchema,
]);
export type CatalogTemplate = z.infer<typeof CatalogTemplateSchema>;

export const CatalogTemplateListSchema = z.array(CatalogTemplateSchema);
export type CatalogTemplateList = z.infer<typeof CatalogTemplateListSchema>;
