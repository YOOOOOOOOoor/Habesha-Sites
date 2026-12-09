import { z } from "zod";
import { WebsiteSlugSchema } from "./websiteSlug.js";
import { CafeTemplateDesignIdSchema, type CafeTemplateDesignId } from "./templateDesign.js";
import { WebsiteCustomerReviewsSchema } from "./engagement.js";

const HttpUrlSchema = z.url().refine((value) => {
  try {
    const protocol = new URL(value).protocol;
    return protocol === "http:" || protocol === "https:";
  } catch {
    return false;
  }
}, "URL must use HTTP or HTTPS.");
const BundledAssetPathSchema = z.string().max(500).regex(/^\/assets\/[a-z0-9][a-z0-9._/-]*$/iu)
  .refine((value) => !value.includes("//") && !value.split("/").some((part) => part === "." || part === ".."), "Bundled images must stay within the public assets directory.");
const UploadedMediaPathSchema = z.string().regex(/^\/media\/[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u);
const LocalAssetPathSchema = z.union([BundledAssetPathSchema, UploadedMediaPathSchema]);
const ImageSourceSchema = z.union([HttpUrlSchema, LocalAssetPathSchema]);

const TextSchema = (max: number) => z.string().trim().max(max).refine((value) => !value.includes("\u0000"), "Text cannot contain a null character.");
const OptionalTextSchema = (max: number) => TextSchema(max).optional();
export const PageSeoSchema = z.object({
  title: TextSchema(120).pipe(z.string().min(1)).optional(),
  description: TextSchema(320).optional(),
  canonicalUrl: HttpUrlSchema.optional(),
  openGraphImageUrl: ImageSourceSchema.optional(),
  socialTitle: TextSchema(120).pipe(z.string().min(1)).optional(),
  socialDescription: TextSchema(320).optional(),
}).strict();

export const CafeMenuItemSchema = z.object({
  id: z.string().trim().min(1).max(80),
  name: TextSchema(120).pipe(z.string().min(1)),
  description: OptionalTextSchema(500),
  price: z.object({ amount: z.number().finite().nonnegative().max(1_000_000), currency: z.string().regex(/^[A-Z]{3}$/u).refine((currency) => Intl.supportedValuesOf("currency").includes(currency), "Currency must be a supported ISO currency code.") }).strict(),
  imageUrl: ImageSourceSchema.optional(),
  imageAlt: TextSchema(300).pipe(z.string().min(1)).optional(),
  featured: z.boolean().default(false),
}).strict().refine((item) => !item.imageUrl || Boolean(item.imageAlt), "Menu images require descriptive alt text.");

export const CafeMenuCategorySchema = z.object({
  id: z.string().trim().min(1).max(80),
  name: TextSchema(100).pipe(z.string().min(1)),
  description: OptionalTextSchema(300),
  type: z.enum(["drinks", "food"]).optional(),
  items: z.array(CafeMenuItemSchema).max(100),
}).strict().refine((category) => new Set(category.items.map((item) => item.id)).size === category.items.length, "Menu item IDs must be unique within a category.");

const OpeningHoursSchema = z.object({
  day: z.enum(["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"]),
  closed: z.boolean().default(false),
  opensAt: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/u).optional(),
  closesAt: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/u).optional(),
}).strict().refine((hours) => hours.closed || Boolean(hours.opensAt && hours.closesAt), "Open days require opening and closing times.");

const OpeningHoursListSchema = z.array(OpeningHoursSchema).max(7).refine((hours) => new Set(hours.map((item) => item.day)).size === hours.length, "Each weekday can appear only once.");
const CafeActionHrefSchema = z.string().trim().min(1).max(2048).refine((value) => {
  if (/^#[a-z0-9][a-z0-9_-]*$/iu.test(value) || /^\/(?!\/)/u.test(value)) return true;
  try {
    const protocol = new URL(value).protocol;
    return protocol === "http:" || protocol === "https:" || protocol === "mailto:" || protocol === "tel:";
  } catch { return false; }
}, "Use a section link, website path, HTTP(S) URL, email link, or telephone link.");

export const CafeWebsiteContentSchema = z.object({
  templateId: z.literal("cafe"),
  templateVersion: z.literal("1"),
  slug: WebsiteSlugSchema,
  businessName: TextSchema(200).pipe(z.string().min(1)),
  description: TextSchema(5000).pipe(z.string().min(1)),
  seo: z.object({
    title: TextSchema(300).pipe(z.string().min(1)),
    description: TextSchema(1000).pipe(z.string().min(1)),
    canonicalUrl: HttpUrlSchema.optional(),
    openGraphImageUrl: HttpUrlSchema.optional(),
  }).strict(),
  hero: z.object({
    title: TextSchema(200).pipe(z.string().min(1)),
    description: TextSchema(1000).pipe(z.string().min(1)),
    supportingNote: OptionalTextSchema(240),
    imageUrl: ImageSourceSchema.optional(),
    imageAlt: TextSchema(300).pipe(z.string().min(1)).optional(),
    imagePosition: z.enum(["center", "center 40%", "center 50%", "center 55%", "center 60%", "center 70%", "center top", "center bottom"]).optional(),
    secondaryImageUrl: ImageSourceSchema.optional(),
    secondaryImageAlt: TextSchema(300).pipe(z.string().min(1)).optional(),
    primaryActionLabel: TextSchema(80).optional(),
    secondaryActionLabel: TextSchema(80).optional(),
    primaryActionHref: CafeActionHrefSchema.optional(),
    secondaryActionHref: CafeActionHrefSchema.optional(),
  }).strict().refine((hero) => !hero.imageUrl || Boolean(hero.imageAlt), "Hero images require descriptive alt text.")
    .refine((hero) => !hero.secondaryImageUrl || Boolean(hero.secondaryImageAlt), "Secondary hero images require descriptive alt text."),
  menu: z.object({ title: TextSchema(120).default("Our menu"), intro: OptionalTextSchema(500), categories: z.array(CafeMenuCategorySchema).max(30).refine((categories) => new Set(categories.map((item) => item.id)).size === categories.length, "Menu category IDs must be unique.") }).strict().optional(),
  featuredMenu: z.object({ enabled: z.boolean().default(true), title: TextSchema(120).default("Featured menu items"), intro: OptionalTextSchema(500) }).strict().default({ enabled: true, title: "Featured menu items" }),
  about: z.object({ title: TextSchema(120).default("Our story"), story: TextSchema(5000), supportingDescription: OptionalTextSchema(1000), imageUrl: ImageSourceSchema.optional(), imageAlt: TextSchema(300).pipe(z.string().min(1)).optional(), details: z.array(TextSchema(200)).max(8).optional() }).strict().refine((about) => !about.imageUrl || Boolean(about.imageAlt), "About images require descriptive alt text.").optional(),
  gallery: z.object({ title: TextSchema(120).default("A taste of the cafe"), intro: OptionalTextSchema(500), images: z.array(z.object({ id: z.string().trim().min(1).max(80), imageUrl: ImageSourceSchema, alt: TextSchema(300).pipe(z.string().min(1)), caption: OptionalTextSchema(200) }).strict()).max(24).refine((images) => new Set(images.map((image) => image.id)).size === images.length, "Gallery image IDs must be unique.") }).strict().optional(),
  contact: z.object({
    phone: z.string().trim().regex(/^\+?[0-9().\s-]{3,40}$/u).optional(),
    email: z.email().max(254).optional(),
    address: z.object({ street: OptionalTextSchema(200), locality: OptionalTextSchema(120), region: OptionalTextSchema(120), country: OptionalTextSchema(120) }).strict().optional(),
    socialLinks: z.array(z.object({ label: TextSchema(50).pipe(z.string().min(1)), url: HttpUrlSchema }).strict()).max(12).optional(),
    socialHandles: z.object({ instagram: OptionalTextSchema(100), facebook: OptionalTextSchema(120), whatsapp: OptionalTextSchema(40) }).strict().optional(),
    openingHours: OpeningHoursListSchema.optional(),
    mapUrl: HttpUrlSchema.optional(),
    mapEnabled: z.boolean().optional(),
    mapAddress: TextSchema(300).optional(),
    mapCoordinates: z.object({ latitude: z.number().finite().min(-90).max(90), longitude: z.number().finite().min(-180).max(180) }).strict().optional(),
  }).strict().optional(),
  presentation: z.object({
    visibleSections: z.object({ hero: z.boolean().default(true), menu: z.boolean().default(true), about: z.boolean().default(true), gallery: z.boolean().default(true), contact: z.boolean().default(true) }).strict(),
    theme: z.enum(["forest-cream", "coffee-terracotta"]).default("forest-cream"),
  }).strict(),
}).strict();

export type CafeWebsiteContent = z.infer<typeof CafeWebsiteContentSchema>;

const CafeSectionSchema = z.object({
  id: z.string().trim().min(1).max(80).regex(/^[a-z0-9][a-z0-9-]*$/u),
  type: z.enum(["home", "menu", "about", "gallery", "contact", "faq", "custom"]),
  title: TextSchema(120).pipe(z.string().min(1)),
  navLabel: TextSchema(50).pipe(z.string().min(1)),
  visible: z.boolean().default(true),
}).strict();

const BrandColorsSchema = z.object({
  primary: z.string().regex(/^#[0-9a-f]{6}$/iu),
  secondary: z.string().regex(/^#[0-9a-f]{6}$/iu),
  background: z.string().regex(/^#[0-9a-f]{6}$/iu),
  text: z.string().regex(/^#[0-9a-f]{6}$/iu),
}).strict();
const CafeLogoSchema = z.object({ imageUrl: ImageSourceSchema.optional(), imageAlt: TextSchema(300).pipe(z.string().min(1)).optional() }).strict()
  .superRefine((logo, context) => {
    if (logo.imageUrl && !logo.imageAlt) context.addIssue({ code: "custom", path: ["imageAlt"], message: "Logo images require descriptive alt text." });
  });

const CafeWebsiteContentV2ShapeSchema = CafeWebsiteContentSchema.extend({
  templateVersion: z.literal("2"),
  faq: z.object({
    title: TextSchema(120).default("Frequently asked questions"),
    questions: z.array(z.object({ id: z.string().trim().min(1).max(80), question: TextSchema(300).pipe(z.string().min(1)), answer: TextSchema(2000).pipe(z.string().min(1)) }).strict()).max(50),
  }).strict().optional(),
  customSections: z.array(z.object({ id: z.string().trim().min(1).max(80).regex(/^[a-z0-9][a-z0-9-]*$/u), title: TextSchema(120).pipe(z.string().min(1)), navLabel: TextSchema(50).pipe(z.string().min(1)), body: TextSchema(5000), imageUrl: ImageSourceSchema.optional(), imageAlt: TextSchema(300).pipe(z.string().min(1)).optional() }).strict()).max(20).refine((sections) => new Set(sections.map((section) => section.id)).size === sections.length, "Custom section IDs must be unique.").optional(),
  presentation: z.object({
    visibleSections: z.object({ hero: z.boolean().default(true), menu: z.boolean().default(true), about: z.boolean().default(true), gallery: z.boolean().default(true), contact: z.boolean().default(true) }).strict(),
    theme: z.enum(["forest-cream", "coffee-terracotta"]).default("forest-cream"),
    sections: z.array(CafeSectionSchema).min(1).max(30).refine((sections) => new Set(sections.map((section) => section.id)).size === sections.length, "Section IDs must be unique."),
    design: CafeTemplateDesignIdSchema.default("modern-editorial"),
    palette: z.enum(["forest-cream", "coffee-terracotta", "charcoal-gold", "olive-sand", "burgundy-ivory", "ocean-stone", "terracotta-linen"]).default("forest-cream"),
    brandColors: BrandColorsSchema.optional(),
    mode: z.enum(["light", "dark"]).default("light"),
    font: z.enum(["modern-sans", "elegant-serif", "contemporary-editorial", "refined-hospitality"]).default("modern-sans"),
  }).strict(),
}).strict();

function validateCafeV2(content: Omit<z.infer<typeof CafeWebsiteContentV2ShapeSchema>, "templateVersion"> & { templateVersion: string }, context: z.RefinementCtx) {
  const stableIds = { home: "home", menu: "menu", about: "about", gallery: "gallery", contact: "contact", faq: "faq" } as const;
  const seenTypes = new Set<string>();
  for (const [index, section] of content.presentation.sections.entries()) {
    if (section.type !== "custom" && seenTypes.has(section.type)) context.addIssue({ code: "custom", path: ["presentation", "sections", index, "type"], message: "A standard section type can only be added once." });
    seenTypes.add(section.type);
    if (section.type !== "custom" && section.id !== stableIds[section.type]) context.addIssue({ code: "custom", path: ["presentation", "sections", index, "id"], message: "Standard section identifiers are fixed for stable navigation." });
    if (section.type === "custom" && !content.customSections?.some((custom) => custom.id === section.id)) context.addIssue({ code: "custom", path: ["presentation", "sections", index, "id"], message: "Custom sections must reference their structured content." });
  }
}

export const CafeWebsiteContentV2Schema = CafeWebsiteContentV2ShapeSchema.superRefine(validateCafeV2);

export type CafeWebsiteContentV2 = z.infer<typeof CafeWebsiteContentV2Schema>;
const ProductMoneySchema = z.string().regex(/^(?:0|[1-9]\d{0,9})(?:\.\d{1,2})?$/u, "Enter a non-negative amount with at most two decimal places.");
const ProductImageSchema = z.object({ id: z.uuid(), imageUrl: ImageSourceSchema, alt: TextSchema(300).pipe(z.string().min(1)) }).strict();
export const ProductCategorySchema = z.object({ id: z.uuid(), name: TextSchema(100).pipe(z.string().min(1)), slug: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/u), order: z.number().int().min(0) }).strict();
const ProductShapeSchema = z.object({
  id: z.uuid(), slug: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/u), name: TextSchema(160).pipe(z.string().min(1)),
  shortDescription: TextSchema(500), description: TextSchema(5000), price: ProductMoneySchema, salePrice: ProductMoneySchema.optional(),
  categoryId: z.uuid().nullable(), images: z.array(ProductImageSchema).min(1).max(12), colors: z.array(TextSchema(40).pipe(z.string().min(1))).max(24),
  variants: z.array(z.object({ id: z.uuid(), name: TextSchema(60).pipe(z.string().min(1)), options: z.array(TextSchema(80).pipe(z.string().min(1))).min(1).max(30) }).strict()).max(20),
  specifications: z.array(z.object({ name: TextSchema(80).pipe(z.string().min(1)), value: TextSchema(300).pipe(z.string().min(1)) }).strict()).max(40),
  availability: z.enum(["available", "unavailable", "preorder"]), featured: z.boolean(), publicationStatus: z.enum(["draft", "published"]), createdAt: z.iso.datetime(), updatedAt: z.iso.datetime(),
}).strict();
export const ProductSchema = ProductShapeSchema.refine((product) => !product.salePrice || Number(product.salePrice) < Number(product.price), "Sale price must be less than the regular price.");
export const ProductInputSchema = ProductShapeSchema.omit({ id: true, createdAt: true, updatedAt: true }).strict().refine((product) => !product.salePrice || Number(product.salePrice) < Number(product.price), "Sale price must be less than the regular price.");
export type Product = z.infer<typeof ProductSchema>;
export type ProductCategory = z.infer<typeof ProductCategorySchema>;
const CommerceSettingsSchema = z.object({
  fulfillment: z.enum(["delivery", "pickup", "both"]).default("both"),
  deliveryFee: ProductMoneySchema.optional(),
  manualTransferInstructions: TextSchema(1200).optional(),
}).strict();
const ProductCatalogSchema = z.object({ title: TextSchema(120).pipe(z.string().min(1)), description: TextSchema(500), currency: z.string().regex(/^[A-Z]{3}$/u).refine((currency) => Intl.supportedValuesOf("currency").includes(currency)), showInNavigation: z.boolean().default(true), showFeaturedOnHome: z.boolean().default(false), featuredCount: z.number().int().min(1).max(12).default(4), revision: z.number().int().nonnegative().default(0), categories: z.array(ProductCategorySchema).max(100), products: z.array(ProductSchema).max(2000), whatsappNumber: z.string().regex(/^\+?[0-9().\s-]{7,40}$/u).optional(), commerce: CommerceSettingsSchema.optional() }).strict();
const PageSectionSchema = z.object({ id: z.string().regex(/^[a-z0-9][a-z0-9-]{0,79}$/u), title: TextSchema(120).pipe(z.string().min(1)), body: TextSchema(8000), visible: z.boolean() }).strict();
export const WebsitePageSchema = z.object({ id: z.string().regex(/^[a-z0-9][a-z0-9-]{0,79}$/u), slug: z.string().regex(/^(?:[a-z0-9]+(?:-[a-z0-9]+)*)?$/u), title: TextSchema(120).pipe(z.string().min(1)), navLabel: TextSchema(50).pipe(z.string().min(1)), visibleInNavigation: z.boolean(), publiclyAccessible: z.boolean(), sections: z.array(PageSectionSchema).max(30), seo: PageSeoSchema.optional() }).strict();
const NavigationItemSchema = z.object({ id: z.string().regex(/^[a-z0-9][a-z0-9-]{0,79}$/u), label: TextSchema(50).pipe(z.string().min(1)), destinationType: z.enum(["page", "section"]), pageId: z.string().regex(/^[a-z0-9][a-z0-9-]{0,79}$/u), sectionId: z.string().regex(/^[a-z0-9][a-z0-9-]{0,79}$/u).optional(), visible: z.boolean(), order: z.number().int().min(0) }).strict();

export const CafeWebsiteContentV3Schema = CafeWebsiteContentV2ShapeSchema.extend({
  templateVersion: z.literal("3"),
  settings: z.object({ disableAnimations: z.boolean().default(false) }).strict().optional(),
  logo: CafeLogoSchema.optional(),
  pages: z.array(WebsitePageSchema).min(1).max(100),
  navigation: z.array(NavigationItemSchema).max(200),
  productCatalog: ProductCatalogSchema,
  customerReviews: WebsiteCustomerReviewsSchema.default({ selectedReviewIds: [], items: [] }),
}).strict().superRefine((content, context) => {
  validateCafeV2(content, context);
  const pages = new Map(content.pages.map((page) => [page.id, page]));
  if (!pages.has("home") || pages.get("home")?.slug !== "") context.addIssue({ code: "custom", path: ["pages"], message: "A stable home page with an empty slug is required." });
  const slugs = content.pages.map((page) => page.slug);
  if (new Set(slugs).size !== slugs.length) context.addIssue({ code: "custom", path: ["pages"], message: "Page slugs must be unique." });
  const reservedPageSlugs = new Set(["products", "api", "assets", "media", "site", "admin", "auth", "websites", "login", "health"]);
  for (const page of content.pages) if (reservedPageSlugs.has(page.slug)) context.addIssue({ code: "custom", path: ["pages", page.id, "slug"], message: "This path is reserved by the platform." });
  const sectionKeys = new Set(content.pages.flatMap((page) => page.sections.map((section) => `${page.id}:${section.id}`)));
  for (const [index, item] of content.navigation.entries()) {
    if (!pages.has(item.pageId)) context.addIssue({ code: "custom", path: ["navigation", index, "pageId"], message: "Navigation must reference an existing page." });
    if (item.destinationType === "section" && (!item.sectionId || !sectionKeys.has(`${item.pageId}:${item.sectionId}`))) context.addIssue({ code: "custom", path: ["navigation", index, "sectionId"], message: "Section navigation must reference a section on its page." });
  }
  const products = new Set<string>();
  for (const [index, product] of content.productCatalog.products.entries()) {
    if (products.has(product.slug)) context.addIssue({ code: "custom", path: ["productCatalog", "products", index, "slug"], message: "Product slugs must be unique within a website." });
    products.add(product.slug);
    if (product.categoryId && !content.productCatalog.categories.some((category) => category.id === product.categoryId)) context.addIssue({ code: "custom", path: ["productCatalog", "products", index, "categoryId"], message: "Product category does not exist." });
  }
  if (new Set(content.productCatalog.categories.map((category) => category.slug)).size !== content.productCatalog.categories.length) context.addIssue({ code: "custom", path: ["productCatalog", "categories"], message: "Product category slugs must be unique." });
});

export type CafeWebsiteContentV3 = z.infer<typeof CafeWebsiteContentV3Schema>;
export const CafeWebsiteAnyContentSchema = z.union([CafeWebsiteContentSchema, CafeWebsiteContentV2Schema, CafeWebsiteContentV3Schema]);
export type CafeWebsiteAnyContent = z.infer<typeof CafeWebsiteAnyContentSchema>;

export function upgradeCafeWebsiteContentV2(content: CafeWebsiteContentV2): CafeWebsiteContentV3 {
  const homePage: CafeWebsiteContentV3["pages"][number] = {
    id: "home", slug: "", title: "Home", navLabel: "Home", visibleInNavigation: true, publiclyAccessible: true,
    sections: content.presentation.sections.map((section) => ({ id: section.id, title: section.title, body: "", visible: section.visible })),
  };
  const navigation: CafeWebsiteContentV3["navigation"] = content.presentation.sections.map((section, order) => ({
    id: `home-${section.id}`, label: section.navLabel, destinationType: section.type === "home" ? "page" : "section", pageId: "home", ...(section.type === "home" ? {} : { sectionId: section.id }), visible: section.visible, order,
  }));
  return CafeWebsiteContentV3Schema.parse({
    ...content,
    templateVersion: "3",
    pages: [homePage],
    navigation,
    productCatalog: {
      title: "Products", description: "Explore our collection and find something you love.",
      currency: content.menu?.categories.flatMap((category) => category.items).find((item) => item.price.currency)?.price.currency ?? "ETB",
      showInNavigation: true, showFeaturedOnHome: false, featuredCount: 4, categories: [], products: [],
    },
    customerReviews: { selectedReviewIds: [], items: [] },
  });
}

/** Explicit, lossless-up-to-supported-fields upgrade. This never writes to storage by itself. */
export function upgradeCafeWebsiteContent(content: CafeWebsiteContent): CafeWebsiteContentV2 {
  const sections: CafeWebsiteContentV2["presentation"]["sections"] = [
    { id: "home", type: "home", title: "Home", navLabel: "Home", visible: true },
  ];
  for (const [key, title, navLabel] of [
      ["menu", "Menu", "Menu"], ["about", "About", "About"], ["gallery", "Gallery", "Gallery"], ["contact", "Visit & Hours", "Contact"],
  ] as const) {
    if (content.presentation.visibleSections[key] || content[key]) sections.push({ id: key, type: key, title, navLabel, visible: content.presentation.visibleSections[key] });
  }
  return CafeWebsiteContentV2Schema.parse({
    ...content,
    templateVersion: "2",
    presentation: {
      visibleSections: content.presentation.visibleSections,
      theme: content.presentation.theme,
      sections,
      design: "modern-editorial",
      palette: content.presentation.theme,
      mode: "light",
      font: "modern-sans",
    },
    faq: undefined,
    customSections: [],
  });
}

/** Stricter content validation used only when administrators save an editable cafÃ© draft. */
export const CafeWebsiteEditorContentSchema = CafeWebsiteContentSchema.superRefine((content, context) => {
  const visible = content.presentation.visibleSections;
  if (visible.menu && (!content.menu || content.menu.categories.length === 0)) context.addIssue({ code: "custom", path: ["menu"], message: "Add at least one menu category or hide the menu section before saving." });
  if (visible.about && (!content.about || !content.about.story.trim() && !content.about.imageUrl && !content.about.details?.some((detail) => detail.trim()))) context.addIssue({ code: "custom", path: ["about"], message: "Add a business description or supporting content, or hide the about section before saving." });
  if (visible.gallery && (!content.gallery || content.gallery.images.length === 0)) context.addIssue({ code: "custom", path: ["gallery"], message: "Add at least one gallery image or hide the gallery section before saving." });
  if (visible.contact && (!content.contact || !content.contact.phone && !content.contact.email && !content.contact.address && !content.contact.mapUrl && !content.contact.openingHours?.length && !content.contact.socialLinks?.length)) context.addIssue({ code: "custom", path: ["contact"], message: "Add contact details or hide the contact section before saving." });
});

export const CafeWebsiteEditorContentV2Schema = CafeWebsiteContentV2Schema.superRefine((content, context) => {
  const visibleSection = (type: string) => content.presentation.sections.some((section) => section.type === type && section.visible);
  if (visibleSection("menu") && !content.menu?.categories.length) context.addIssue({ code: "custom", path: ["menu"], message: "Add a menu category before saving the visible menu section." });
  if (visibleSection("about") && (!content.about || !content.about.story.trim() && !content.about.imageUrl && !content.about.details?.some((detail) => detail.trim()))) context.addIssue({ code: "custom", path: ["about"], message: "Add about content or hide the section before saving." });
  if (visibleSection("gallery") && !content.gallery?.images.length) context.addIssue({ code: "custom", path: ["gallery"], message: "Add a gallery image or hide the section before saving." });
  if (visibleSection("contact") && (!content.contact || !content.contact.phone && !content.contact.email && !content.contact.address && !content.contact.mapUrl && !content.contact.openingHours?.length && !content.contact.socialLinks?.length)) context.addIssue({ code: "custom", path: ["contact"], message: "Add contact details or hide the section before saving." });
  if (visibleSection("faq") && !content.faq?.questions.length) context.addIssue({ code: "custom", path: ["faq"], message: "Add a question or hide the FAQ before saving." });
  for (const section of content.presentation.sections.filter((entry) => entry.type === "custom" && entry.visible)) {
    if (!content.customSections?.find((custom) => custom.id === section.id)?.body.trim()) context.addIssue({ code: "custom", path: ["customSections", section.id, "body"], message: "Add content to this custom section or hide it before saving." });
  }
});

export const CafeWebsiteEditorContentV3Schema = CafeWebsiteContentV3Schema.superRefine((content, context) => {
  const visibleSection = (type: string) => content.presentation.sections.some((section) => section.type === type && section.visible);
  if (visibleSection("menu") && !content.menu?.categories.length) context.addIssue({ code: "custom", path: ["menu"], message: "Add a menu category or hide the menu section before saving." });
  if (visibleSection("gallery") && !content.gallery?.images.length) context.addIssue({ code: "custom", path: ["gallery"], message: "Add a gallery image or hide the gallery section before saving." });
  if (visibleSection("faq") && !content.faq?.questions.length) context.addIssue({ code: "custom", path: ["faq"], message: "Add a question or hide the FAQ before saving." });
  for (const section of content.presentation.sections.filter((entry) => entry.type === "custom" && entry.visible)) {
    if (!content.customSections?.find((custom) => custom.id === section.id)?.body.trim()) context.addIssue({ code: "custom", path: ["customSections", section.id, "body"], message: "Add content or hide this custom section before saving." });
  }
  for (const page of content.pages.filter((entry) => entry.publiclyAccessible && entry.slug !== "")) {
    if (!page.sections.some((section) => section.visible && section.body.trim())) context.addIssue({ code: "custom", path: ["pages", page.id, "sections"], message: "Add visible content to every public custom page." });
  }
});

export const CafeWebsiteEditorAnyContentSchema = z.union([CafeWebsiteEditorContentSchema, CafeWebsiteEditorContentV2Schema, CafeWebsiteEditorContentV3Schema]);

export function createInitialCafeSampleContent(input: { slug: string; businessName: string; description: string }): CafeWebsiteContent {
  const businessName = input.businessName.trim();
  const description = input.description.trim() || "Fresh Ethiopian coffee and warm kitchen plates in Example City.";
  return CafeWebsiteContentSchema.parse({
    templateId: "cafe",
    templateVersion: "1",
    slug: input.slug,
    businessName,
    description,
    seo: { title: `${businessName} | Specialty Ethiopian Coffee & Morning Plates`, description: description.slice(0, 1000), openGraphImageUrl: undefined },
    hero: {
      title: "Single-origin Ethiopian coffee, roasted daily in small batches.",
      description: "Rooted in traditional jebena hospitality and crafted for calm mornings. Join us for heirloom Yirgacheffe brews, spiced macchiatos, and warm kitchen plates.",
      supportingNote: "Freshly roasted Yirgacheffe & Sidama harvests Â· Example District",
      imageUrl: "/assets/templates/butter-crumb/bakery-counter.webp",
      imageAlt: "Pastries arranged in a bright cafe display counter.",
      imagePosition: "center 55%",
      primaryActionLabel: "Explore the Menu",
      secondaryActionLabel: "Visit Our CafÃ©",
    },
    menu: { title: "Our Menu", intro: "Traditional jebena pours, carefully sourced coffee, and warm kitchen plates prepared fresh each day.", categories: [
      { id: "signature-coffee-ceremony", name: "Coffee & Tea", type: "drinks", description: "Freshly prepared Ethiopian coffee, espresso drinks and traditional spiced teas.", items: [
        { id: "traditional-jebena-buna", name: "Traditional Jebena Buna", description: "Slow-brewed in a seasoned black clay jebena using dark-roasted Yirgacheffe beans, served in porcelain cini cups with toasted barley kolo.", price: { amount: 180, currency: "ETB" }, imageUrl: "/assets/ethiopian-coffee-ceremony.webp", imageAlt: "Ethiopian coffee poured from a traditional jebena.", featured: true },
        { id: "cardamom-spiced-macchiato", name: "Cardamom Spiced Macchiato", description: "Double ristretto layered beneath velvety steamed milk, lightly infused with green korarima cardamom and raw forest honey.", price: { amount: 220, currency: "ETB" }, imageUrl: "/assets/templates/butter-crumb/coffee-and-pastry.webp", imageAlt: "A cup of coffee served beside a pastry.", featured: true },
        { id: "gedeb-washed-pour-over", name: "Gedeb Washed Pour-Over", description: "Bright, tea-like filter coffee with tasting notes of bergamot, white peach, and sweet honeyed finish.", price: { amount: 260, currency: "ETB" }, imageUrl: "/assets/templates/butter-crumb/baker-workspace.webp", imageAlt: "Barista preparing coffee at a cafe counter.", featured: false },
        { id: "shai-beshenna", name: "Shai Beshenna (Spiced Black Tea)", description: "Whole-leaf highland black tea simmered with crushed cloves, cinnamon bark, fresh ginger, and lemongrass.", price: { amount: 140, currency: "ETB" }, featured: false },
      ] },
      { id: "morning-plates-bakery", name: "Breakfast & Bakery", type: "food", description: "Fresh Ethiopian breakfast favorites and pastries prepared for a satisfying start to the day.", items: [
        { id: "honey-niter-kibbeh-chechebsa", name: "Honey & Niter Kibbeh Chechebsa", description: "Crisp shredded house flatbread tossed in warm spiced niter kibbeh butter and gentle berbere, finished with Tigray white honey and cool yogurt.", price: { amount: 420, currency: "ETB" }, imageUrl: "/assets/templates/butter-crumb/artisan-bread.webp", imageAlt: "Freshly sliced bread arranged in a basket.", featured: true },
        { id: "toasted-sesame-honey-twist", name: "Toasted Sesame & Honey Twist", description: "Flaky laminated morning pastry brushed with blossom honey and roasted black and white sesame seeds.", price: { amount: 195, currency: "ETB" }, featured: false },
      ] },
      { id: "spiced-teas-refreshers", name: "Light Bites", type: "food", description: "A selection of light dishes and freshly prepared cafÃ© favorites.", items: [] },
    ] },
    featuredMenu: { enabled: true, title: "House Favorites", intro: "Prepared to order each morning from direct-trade highland beans and house-blended spices." },
    about: { title: "From Highland Harvest to Your Morning Cup", story: `${businessName} began as a neighborhood roastery celebrating the farmers of Gedeb and Guji. Every morning, we wash, roast, and brew beans in small batchesâ€”honoring centuries of Ethiopian coffee ceremony while welcoming travelers, remote creatives, and families.`, supportingDescription: "Our kitchen pairs each pour with freshly baked dabo, wildflower honey chechebsa, and house-steeped herbal teas.", imageUrl: "/assets/ethiopian-coffee-ceremony.webp", imageAlt: "Traditional Ethiopian coffee ceremony with a jebena and coffee beans." },
    gallery: { title: businessName === "Zema Buna & Kitchen" ? "Inside Zema Buna" : `Inside ${businessName}`, intro: "A quiet space of warm timber, sunlight, and the aroma of freshly ground buna.", images: [
      { id: "main-dining-room", imageUrl: "/assets/templates/butter-crumb/bakery-counter.webp", alt: "Pastries arranged in a bright cafe display counter", caption: "A pastry counter ready for the morning." },
      { id: "pour-over-counter", imageUrl: "/assets/templates/butter-crumb/baker-workspace.webp", alt: "Barista preparing a hand-poured single-origin filter coffee", caption: "Hand-poured single-origin filters brewed to highlight floral jasmine notes." },
      { id: "morning-roast", imageUrl: "/assets/ethiopian-coffee-ceremony.webp", alt: "Traditional Ethiopian coffee ceremony with a jebena and coffee beans", caption: "A traditional coffee service prepared with care." },
    ] },
    contact: { phone: "+1 202 555 0100", email: "hello@zemabuna.example", address: { street: "123 Example Street", locality: "Example Sub-City", region: "Example Region", country: "Example Country" }, openingHours: [
      { day: "monday", opensAt: "07:00", closesAt: "20:30" }, { day: "tuesday", opensAt: "07:00", closesAt: "20:30" }, { day: "wednesday", opensAt: "07:00", closesAt: "20:30" }, { day: "thursday", opensAt: "07:00", closesAt: "20:30" }, { day: "friday", opensAt: "07:00", closesAt: "20:30" }, { day: "saturday", opensAt: "07:30", closesAt: "21:30" }, { day: "sunday", opensAt: "08:00", closesAt: "19:00" },
    ], socialHandles: { instagram: "@examplecafe", facebook: "facebook.com/examplecafe", whatsapp: "+1 202 555 0101" } },
    presentation: {
      visibleSections: { hero: true, menu: true, about: true, gallery: true, contact: true },
      theme: "forest-cream",
    },
  });
}

const templateDefaultAppearance: Record<CafeTemplateDesignId, Pick<CafeWebsiteContentV3["presentation"], "palette" | "mode" | "font">> = {
  "modern-editorial": { palette: "forest-cream", mode: "light", font: "contemporary-editorial" },
  "premium-coffee": { palette: "charcoal-gold", mode: "dark", font: "refined-hospitality" },
  "minimal-cafe": { palette: "terracotta-linen", mode: "light", font: "modern-sans" },
  "artisan-roastery": { palette: "coffee-terracotta", mode: "light", font: "elegant-serif" },
  "contemporary-bistro": { palette: "ocean-stone", mode: "light", font: "modern-sans" },
  "ethiopian-heritage": { palette: "olive-sand", mode: "light", font: "elegant-serif" },
  "sunday-social": { palette: "olive-sand", mode: "light", font: "contemporary-editorial" },
  "butter-crumb": { palette: "terracotta-linen", mode: "light", font: "elegant-serif" },
  "cafe-urban": { palette: "forest-cream", mode: "light", font: "contemporary-editorial" },
  "cafe-heritage": { palette: "forest-cream", mode: "light", font: "contemporary-editorial" },
};

/** Creates the platform-owned starting snapshot for one registered visual template. */
export function createInitialCafeTemplateDefaults(templateId: CafeTemplateDesignId): CafeWebsiteContentV3 {
  const sampleBusinessName = `${templateId === "modern-editorial" ? "Signature" : templateId === "cafe-urban" ? "Urban" : templateId === "cafe-heritage" ? "Heritage" : templateId === "butter-crumb" ? "Butter & Crumb" : templateId === "premium-coffee" ? "Noir" : templateId === "minimal-cafe" ? "Minimal" : templateId === "artisan-roastery" ? "Artisan" : templateId === "contemporary-bistro" ? "Urban" : "Heritage"} CafÃ©`;
  const isSundaySocial = templateId === "sunday-social";
  const isButterCrumb = templateId === "butter-crumb";
  if (isSundaySocial || isButterCrumb) {
    const bakery = isButterCrumb;
    const businessName = bakery ? "Butter & Crumb" : "Sunday Social";
    const description = bakery
      ? "A neighborhood bakery cafÃ© for flaky morning pastries, celebration cakes, fresh bread, and a very good cup of coffee."
      : "A welcoming neighborhood cafÃ© for slow mornings, good coffee, generous breakfasts, and familiar faces. Open every day in Example City.";
    const source = createInitialCafeSampleContent({ slug: `template-${templateId}`, businessName, description });
    const version3 = upgradeCafeWebsiteContentV2(upgradeCafeWebsiteContent(source));
    const image = (filename: string) => `/assets/templates/butter-crumb/${filename}`;
    const items: NonNullable<CafeWebsiteContentV3["menu"]>["categories"] = bakery ? [
      { id: "pastries", name: "Pastries", type: "food", description: "Laminated, filled, and baked fresh before the doors open.", items: [
        { id: "butter-croissant", name: "Butter Croissant", description: "Crisp, golden layers made with cultured butter.", price: { amount: 240, currency: "ETB" }, imageUrl: image("croissant.webp"), imageAlt: "Golden croissants arranged on a bakery table", featured: true },
        { id: "almond-croissant", name: "Almond Croissant", description: "A twice-baked croissant with almond cream and toasted flakes.", price: { amount: 320, currency: "ETB" }, imageUrl: image("almond-croissants.webp"), imageAlt: "Almond croissants arranged on a baking tray", featured: true },
      ] },
      { id: "cakes", name: "Cakes", type: "food", description: "Small-batch cakes for the table and for the celebrations worth remembering.", items: [
        { id: "chocolate-berry-cake", name: "Chocolate Berry Cake", description: "Dark cocoa sponge, whipped cream, and seasonal berries.", price: { amount: 650, currency: "ETB" }, imageUrl: image("chocolate-cake.webp"), imageAlt: "Small chocolate cake topped with fresh berries", featured: true },
      ] },
      { id: "bread", name: "Bread", type: "food", description: "Slow-fermented dough, baked in small daily batches.", items: [
        { id: "country-sourdough", name: "Country Sourdough", description: "A crisp crust and open crumb, naturally leavened overnight.", price: { amount: 380, currency: "ETB" }, imageUrl: image("artisan-bread.webp"), imageAlt: "Freshly baked sliced bread arranged in a basket", featured: false },
      ] },
      { id: "desserts", name: "Desserts", type: "food", description: "A little something sweet for after lunch, or whenever.", items: [
        { id: "summer-fruit-tart", name: "Summer Fruit Tart", description: "Vanilla custard in a crisp shell with bright seasonal fruit.", price: { amount: 420, currency: "ETB" }, imageUrl: image("fruit-tart.webp"), imageAlt: "Fruit tart topped with strawberries and blueberries", featured: true },
        { id: "cinnamon-roll", name: "Cinnamon Morning Roll", description: "Soft spirals with brown sugar, cinnamon, and a light glaze.", price: { amount: 290, currency: "ETB" }, imageUrl: image("cinnamon-rolls.webp"), imageAlt: "Fresh cinnamon rolls finished with a light icing", featured: false },
      ] },
      { id: "coffee", name: "Coffee", type: "drinks", description: "Carefully brewed coffee, made to pair with something from the oven.", items: [
        { id: "house-flat-white", name: "House Flat White", description: "Double espresso with silky steamed milk.", price: { amount: 210, currency: "ETB" }, imageUrl: image("coffee-and-pastry.webp"), imageAlt: "Coffee served beside a freshly baked pastry", featured: false },
      ] },
    ] : [
      { id: "coffee", name: "Coffee & Tea", type: "drinks", description: "Good coffee, brewed with care and served without a rush.", items: [
        { id: "house-flat-white", name: "House Flat White", description: "A double shot of Ethiopian coffee under silky steamed milk.", price: { amount: 190, currency: "ETB" }, imageUrl: "/assets/templates/butter-crumb/coffee-and-pastry.webp", imageAlt: "A cup of coffee served beside a pastry.", featured: true },
        { id: "jebena-coffee", name: "Jebena Coffee", description: "A slow, fragrant pot served with toasted barley kolo.", price: { amount: 180, currency: "ETB" }, imageUrl: "/assets/ethiopian-coffee-ceremony.webp", imageAlt: "Ethiopian coffee poured from a traditional jebena.", featured: true },
      ] },
      { id: "breakfast", name: "Breakfast & Brunch", type: "food", description: "Comforting plates for a long morning with friends.", items: [
        { id: "honey-chechebsa", name: "Honey Chechebsa", description: "Warm, buttery flatbread with honey and cool yogurt.", price: { amount: 340, currency: "ETB" }, imageUrl: "/assets/templates/butter-crumb/artisan-bread.webp", imageAlt: "Freshly sliced bread arranged in a basket.", featured: true },
        { id: "garden-toast", name: "Market Garden Toast", description: "Sourdough, smashed avocado, herbs, and a jammy egg.", price: { amount: 390, currency: "ETB" }, imageUrl: "/assets/templates/butter-crumb/baker-workspace.webp", imageAlt: "Barista preparing coffee at a cafe counter.", featured: false },
      ] },
      { id: "something-sweet", name: "Something Sweet", type: "food", description: "A pastry for the walk or one more cup at the table.", items: [
        { id: "sesame-honey-twist", name: "Sesame Honey Twist", description: "A crisp, flaky twist brushed with local honey.", price: { amount: 170, currency: "ETB" }, imageUrl: "/assets/templates/butter-crumb/coffee-and-pastry.webp", imageAlt: "A cup of coffee served beside a pastry.", featured: false },
      ] },
    ];
    const appearance = bakery
      ? { primary: "#493326", secondary: "#EBCB78", background: "#FFF8EC", text: "#493326" }
      : { primary: "#35271F", secondary: "#7D8260", background: "#F5F0E7", text: "#35271F" };
    const galleryImages = bakery ? [
      { id: "bakery-counter", imageUrl: image("bakery-counter.webp"), alt: "Bakery counter displaying cookies and pastries", caption: "A glass counter filled with the morning bake." },
      { id: "baker-workspace", imageUrl: image("baker-workspace.webp"), alt: "Bakery work area with baking ingredients and wooden shelves", caption: "A little flour, a little patience, every morning." },
      { id: "pastry-shelves", imageUrl: image("pastry-shelves.webp"), alt: "Fresh pastries arranged on wooden shelves in a bakery", caption: "Fresh from the oven and ready for the day." },
      { id: "fruit-tart", imageUrl: image("fruit-tart.webp"), alt: "Fruit tart topped with strawberries and blueberries", caption: "Seasonal fruit, baked into something lovely." },
      { id: "coffee-and-pastry", imageUrl: image("coffee-and-pastry.webp"), alt: "Coffee served beside a freshly baked pastry", caption: "The perfect reason to stay a little longer." },
    ] : [
      { id: "neighborhood-room", imageUrl: "/assets/templates/butter-crumb/bakery-counter.webp", alt: "Pastries arranged in a bright cafe display counter", caption: "A pastry counter ready for the morning." },
      { id: "coffee-counter", imageUrl: "/assets/templates/butter-crumb/baker-workspace.webp", alt: "Barista preparing coffee at the neighborhood cafÃ© counter", caption: "Good coffee, made by people who know your name." },
      { id: "morning-table", imageUrl: "/assets/templates/butter-crumb/artisan-bread.webp", alt: "Freshly sliced bread arranged in a basket", caption: "Fresh bread prepared for a slow morning." },
    ];
    const sections = version3.presentation.sections.map((section) => {
      const labels = bakery
        ? { home: ["Welcome", "Home"], menu: ["The Bake List", "Menu"], about: ["Made Here", "Our Story"], gallery: ["From the Bakery", "Gallery"], contact: ["Find Us", "Visit"] } as Record<string, string[]>
        : { home: ["Good Company", "Home"], menu: ["The Menu", "Menu"], about: ["Around the Table", "Our Story"], gallery: ["Our Neighborhood", "Gallery"], contact: ["Come By", "Visit"] } as Record<string, string[]>;
      const label = labels[section.id];
      return label ? { ...section, title: label[0]!, navLabel: label[1]! } : section;
    });
    return CafeWebsiteContentV3Schema.parse({
      ...version3,
      businessName,
      description,
      seo: { title: `${businessName} | ${bakery ? "Bakery CafÃ©" : "Neighborhood CafÃ©"}`, description },
      hero: bakery ? {
        ...version3.hero,
        title: "A little butter. A lot of love.",
        description: "Small-batch pastries, celebration cakes, and bread pulled warm from the oven. Come for a treat, stay for a while.",
        supportingNote: "Baked fresh every morning in Example City",
        imageUrl: image("hero-bakery.webp"),
        imageAlt: "Warm bakery cafe interior with pastries, shelves, and soft light",
        imagePosition: "center 55%",
        primaryActionLabel: "See the Bake List",
        secondaryActionLabel: "Visit the Bakery",
        primaryActionHref: "#menu",
        secondaryActionHref: "#contact",
      } : {
        ...version3.hero,
        title: "Good coffee. Good company.",
        description: "A neighborhood table for slow mornings, generous brunch, and coffee brewed just the way you like it.",
        supportingNote: "Your neighborhood cafÃ© in Example City",
        imageUrl: "/assets/templates/butter-crumb/bakery-counter.webp",
        imageAlt: "Sunlit neighborhood cafÃ© interior with warm oak tables and welcoming coffee counter",
        imagePosition: "center 55%",
        primaryActionLabel: "See the Menu",
        secondaryActionLabel: "Come Visit",
        primaryActionHref: "#menu",
        secondaryActionHref: "#contact",
      },
      menu: { title: bakery ? "The Bake List" : "Good Things to Eat & Drink", intro: bakery ? "Everything is made in small batches, with good butter and plenty of care." : "Coffee, breakfast, and something sweet. There is always room at the table.", categories: items },
      featuredMenu: { ...version3.featuredMenu, enabled: true, title: bakery ? "Signature Treats" : "Neighborhood Favorites", intro: bakery ? "A few things we make especially well." : "The familiar favorites our neighbors come back for." },
      about: bakery ? {
        ...version3.about,
        title: "Good things take a little time.",
        story: "Butter & Crumb began with a simple idea: bake the things we love, from scratch, and share them while they are still warm. Our dough rests overnight, our cakes are mixed in small batches, and our counter follows the seasons.",
        supportingDescription: "A little flour on the bench is part of the recipe. We make our pastries, cakes, and bread here each day, then set the kettle on.",
        imageUrl: image("bakery-preparation.webp"),
        imageAlt: "Round loaf of flour-dusted dough ready for baking",
      } : {
        ...version3.about,
        title: "A little corner for everyone.",
        story: "Sunday Social is built around the best part of a neighborhood: the people in it. We opened our doors to make a warm, easy place to meet a friend, bring the family, or enjoy a quiet coffee on your own.",
        supportingDescription: "We serve Ethiopian coffee, generous breakfast plates, and the kind of welcome that makes a quick stop turn into a long morning.",
        imageUrl: "/assets/ethiopian-coffee-ceremony.webp",
        imageAlt: "Traditional Ethiopian coffee ceremony with a jebena and coffee beans.",
      },
      gallery: { title: bakery ? "A Day at the Bakery" : "A Place at Our Table", intro: bakery ? "A peek behind the counter and into the morning bake." : "Familiar faces, warm cups, and a little room to breathe.", images: galleryImages },
      contact: { ...version3.contact, phone: "+1 202 555 0110", email: bakery ? "hello@butterandcrumb.example" : "hello@sundaysocial.example", address: { street: "123 Example Street", locality: "Example Sub-City", region: "Example Region", country: "Example Country" }, socialHandles: { instagram: "@examplecafe", facebook: "", whatsapp: "+1 202 555 0111" } },
      presentation: { ...version3.presentation, design: templateId, palette: bakery ? "terracotta-linen" : "olive-sand", mode: "light", font: bakery ? "elegant-serif" : "contemporary-editorial", brandColors: appearance, sections },
      navigation: version3.navigation.map((entry) => {
        const section = sections.find((item) => item.id === entry.sectionId);
        return section ? { ...entry, label: section.navLabel } : entry;
      }),
    });
  }
  if (templateId === "cafe-urban" || templateId === "cafe-heritage") {
    const heritage = templateId === "cafe-heritage";
    const businessName = heritage ? "Buna House" : "Corner House Coffee";
    const description = heritage
      ? "A welcoming cafe in Example City honoring the richness of Ethiopian coffee, generous hospitality, and a table made for sharing."
      : "A contemporary neighborhood coffee bar for carefully sourced brews, bright breakfast plates, and unhurried city mornings.";
    const source = createInitialCafeSampleContent({ slug: `template-${templateId}`, businessName, description });
    const content = upgradeCafeWebsiteContentV2(upgradeCafeWebsiteContent(source));
    const labels: Record<string, { title: string; navLabel: string }> = heritage
      ? { home: { title: "Welcome", navLabel: "Home" }, menu: { title: "From the Coffee Table", navLabel: "Menu" }, about: { title: "Our Coffee Story", navLabel: "Our Story" }, gallery: { title: "A Place to Gather", navLabel: "Gallery" }, contact: { title: "Come Share a Cup", navLabel: "Visit" } }
      : { home: { title: "Good Mornings, City", navLabel: "Home" }, menu: { title: "Coffee & Kitchen", navLabel: "Menu" }, about: { title: "Made for the Neighborhood", navLabel: "Our Story" }, gallery: { title: "Inside the House", navLabel: "Gallery" }, contact: { title: "Find Your Way Here", navLabel: "Visit" } };
    const sections = content.presentation.sections.map((section) => {
      const label = labels[section.id];
      return label ? { ...section, ...label } : section;
    });
    const urbanGallery = [
      { id: "city-counter", imageUrl: "/assets/ethiopian-coffee-ceremony.webp", alt: "Traditional Ethiopian coffee ceremony with a jebena and coffee beans", caption: "A traditional coffee service prepared with care." },
      { id: "coffee-detail", imageUrl: "/assets/templates/butter-crumb/coffee-and-pastry.webp", alt: "A cup of coffee served beside a pastry", caption: "Coffee and a pastry for an unhurried morning." },
      { id: "breakfast-table", imageUrl: "/assets/templates/butter-crumb/artisan-bread.webp", alt: "Freshly sliced bread arranged in a basket", caption: "Fresh bread prepared for a slow morning." },
    ];
    const heritageGallery = [
      { id: "coffee-ceremony", imageUrl: "/assets/ethiopian-coffee-ceremony.webp", alt: "Coffee being poured from a traditional black clay jebena", caption: "The care of a slow pour, shared around the table." },
      { id: "coffee-roast", imageUrl: "/assets/ethiopian-coffee-ceremony.webp", alt: "Traditional Ethiopian coffee ceremony with a jebena and coffee beans", caption: "Aroma, warmth, and the first conversation of the day." },
      { id: "coffee-room", imageUrl: "/assets/templates/butter-crumb/bakery-counter.webp", alt: "Pastries arranged in a bright cafe display counter", caption: "A welcoming place to pause and stay awhile." },
    ];
    const palette = heritage ? "olive-sand" : "forest-cream";
    const colors = heritage
      ? { primary: "#644434", secondary: "#A46C3E", background: "#F3EBDD", text: "#342820" }
      : { primary: "#17331F", secondary: "#F6B52F", background: "#F1A51F", text: "#172719" };
    return CafeWebsiteContentV3Schema.parse({
      ...content,
      businessName,
      description,
      seo: { ...content.seo, title: `${businessName} | ${heritage ? "Ethiopian Coffee & Hospitality" : "Coffee & Kitchen"}`, description },
      hero: {
        ...content.hero,
        title: heritage ? "Coffee is better when it is shared." : "A good cup changes the pace of a city.",
        description: heritage
          ? "From carefully prepared buna to a generous breakfast, we make room for the rituals and conversations that bring people together."
          : "Thoughtful coffee, a lively kitchen, and a bright table waiting just off the busy street.",
        supportingNote: heritage ? "Ethiopian coffee, prepared with care in Example City" : "Coffee / kitchen / neighborhood",
        imageUrl: heritage ? "/assets/ethiopian-coffee-ceremony.webp" : "/assets/templates/butter-crumb/baker-workspace.webp",
        imageAlt: heritage ? "Coffee being poured from a black clay jebena during a traditional Ethiopian coffee ceremony" : "Barista preparing coffee at a cafe counter.",
        imagePosition: "center 55%",
        primaryActionLabel: heritage ? "Explore the menu" : "See whatâ€™s brewing",
        secondaryActionLabel: heritage ? "Plan a visit" : "Find the cafÃ©",
        primaryActionHref: "#menu",
        secondaryActionHref: "#contact",
      },
      menu: { ...content.menu, title: heritage ? "Buna & the Kitchen" : "Good Things, Made Daily", intro: heritage ? "A thoughtful selection of Ethiopian coffee, nourishing plates, and small treats prepared for the table." : "Well-sourced coffee and seasonal kitchen favorites, made with care and served without a fuss." },
      featuredMenu: { ...content.featuredMenu, title: heritage ? "From Our Table" : "The Neighborhood Favorites", intro: heritage ? "A few beloved tastes to begin with." : "A short list of reasons to take the longer way here." },
      about: {
        ...content.about,
        title: heritage ? "A tradition of welcome." : "A neighborhood, in good company.",
        story: heritage
          ? "Buna House was shaped by the generosity of Ethiopian coffee culture: take time, make space, and let a good conversation find its way to the table. We source Ethiopian beans with care and prepare each cup to bring out the character of the harvest."
          : "Corner House began with a simple idea: make a city cafÃ© feel easy to return to. We work with Ethiopian coffee, keep the kitchen seasonal, and make room for quick catch-ups, long breakfasts, and everything between.",
        supportingDescription: heritage ? "Our welcome is simple: good coffee, a seat at the table, and time to enjoy both." : "Come by before work, after a walk, or whenever the day could use a better cup.",
        imageUrl: heritage ? "/assets/ethiopian-coffee-ceremony.webp" : "/assets/templates/butter-crumb/bakery-counter.webp",
        imageAlt: heritage ? "Traditional Ethiopian coffee ceremony with a jebena and coffee beans" : "Pastries arranged in a bright cafe display counter",
        details: heritage ? ["Ethiopian coffee, prepared with care", "A welcoming table for friends and family", "Breakfast and small plates made fresh"] : ["Ethiopian coffee from trusted growers", "A seasonal breakfast and lunch menu", "A bright, relaxed space in the city"],
      },
      gallery: { title: heritage ? "Moments Around the Buna" : "A Look Around the House", intro: heritage ? "A few details from the coffee, the room, and the people who make the welcome." : "Good light, fresh plates, and the small rituals of a city cafÃ©.", images: heritage ? heritageGallery : urbanGallery },
      contact: { ...content.contact, phone: heritage ? "+1 202 555 0120" : "+1 202 555 0121", email: heritage ? "hello@bunhouse.example" : "hello@cornerhouse.example", address: { street: "123 Example Street", locality: "Example Sub-City", region: "Example Region", country: "Example Country" }, socialHandles: { instagram: heritage ? "@examplecafe" : "@examplecoffee", facebook: "", whatsapp: heritage ? "+1 202 555 0122" : "+1 202 555 0123" } },
      presentation: { ...content.presentation, design: templateId, palette, mode: "light", font: heritage ? "elegant-serif" : "contemporary-editorial", brandColors: colors, sections },
      navigation: content.navigation.map((entry) => ({ ...entry, label: sections.find((section) => section.id === entry.sectionId)?.navLabel ?? entry.label })),
    });
  }
  const seed = createInitialCafeSampleContent({
    slug: `template-${templateId}`,
    businessName: sampleBusinessName,
    description: "A thoughtful place for Ethiopian coffee, seasonal food, and warm hospitality in Example City.",
  });
  const version2 = upgradeCafeWebsiteContent(seed);
  const version3 = upgradeCafeWebsiteContentV2(version2);
  return CafeWebsiteContentV3Schema.parse({
    ...version3,
    presentation: { ...version3.presentation, design: templateId, ...templateDefaultAppearance[templateId] },
  });
}
/** Original empty first-version seed retained for explicit legacy template versions. */
export function createInitialCafeWebsiteContent(input: { slug: string; businessName: string; description: string }): CafeWebsiteContent {
  const businessName = input.businessName.trim();
  const description = input.description.trim();
  return CafeWebsiteContentSchema.parse({
    templateId: "cafe", templateVersion: "1", slug: input.slug, businessName, description,
    seo: { title: businessName, description: description.slice(0, 1000) },
    hero: { title: businessName, description, imageUrl: "/assets/ethiopian-coffee-ceremony.webp", imageAlt: "Coffee being poured from a black clay jebena during a traditional Ethiopian coffee ceremony", imagePosition: "center 55%", primaryActionLabel: "Explore the Menu" },
    menu: { title: "Our Menu", categories: [] }, featuredMenu: { enabled: true, title: "Featured Menu Items" },
    about: { title: "About", story: "" }, gallery: { title: "Gallery", images: [] }, contact: {},
    presentation: { visibleSections: { hero: true, menu: false, about: false, gallery: false, contact: false }, theme: "forest-cream" },
  });
}
