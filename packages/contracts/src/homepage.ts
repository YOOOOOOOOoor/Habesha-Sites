import { z } from "zod";
import { CafeTemplateDesignIdSchema } from "./templateDesign.js";
import { GeneratedTemplateIdSchema } from "./generatedTemplate.js";

/** Where homepage buttons can point. Customer sign-in lives at /login and /register. */
export const HomepageDestinationValueSchema = z.enum(["#home", "#features", "#how-it-works", "#examples", "#templates", "#pricing", "#faq", "#contact", "/register", "/login"]);
/** Content saved before the sign-in pages moved says /customer/register or /customer/login: it is read as the new paths. */
const MOVED_DESTINATIONS: Readonly<Record<string, string>> = { "/customer/register": "/register", "/customer/login": "/login" };
export const HomepageDestinationSchema = z.preprocess((value) => typeof value === "string" ? MOVED_DESTINATIONS[value] ?? value : value, HomepageDestinationValueSchema);
export const HomepageWebsiteExampleInputSchema = z.object({
  displayName:z.string().trim().min(1).max(100),
  websiteUrl:z.string().trim().max(2000).url().refine((value)=>{try{const url=new URL(value);return ["http:","https:"].includes(url.protocol)&&!url.username&&!url.password;}catch{return false;}},"Use a public HTTP or HTTPS website URL."),
  previewMediaId:z.uuid(), description:z.string().trim().max(300).optional().nullable(), displayOrder:z.number().int().min(0).max(10000), enabled:z.boolean(),
}).strict();
export const HomepageWebsiteExampleSchema = z.object({id:z.uuid(),displayName:z.string(),websiteUrl:z.string().url(),imageUrl:z.string().startsWith("/media/"),description:z.string().nullable(),displayOrder:z.number().int().nonnegative()}).strict();
export const AdminHomepageWebsiteExampleSchema = z.object({id:z.uuid(),displayName:z.string(),websiteUrl:z.string().url(),previewMediaId:z.uuid(),imageUrl:z.string(),description:z.string().nullable(),displayOrder:z.number().int().nonnegative(),enabled:z.boolean(),createdAt:z.union([z.string(),z.date()]),updatedAt:z.union([z.string(),z.date()])}).strict();
export type HomepageWebsiteExampleInput = z.infer<typeof HomepageWebsiteExampleInputSchema>;
export type HomepageWebsiteExample = z.infer<typeof HomepageWebsiteExampleSchema>;
const text = (max=300) => z.string().trim().min(1).max(max);
const linkLabel = z.object({ label: text(60), destination: HomepageDestinationSchema }).strict();
const httpsUrl = z.string().trim().max(500).refine((value) => value === "" || (() => { try { return new URL(value).protocol === "https:"; } catch { return false; } })(), "Use a valid HTTPS URL.");
const optionalEmail = z.string().trim().max(254).refine((value) => value === "" || z.email().safeParse(value).success, "Enter a valid email address.");
const optionalPhone = z.string().trim().max(32).refine((value) => value === "" || /^[+0-9().\s-]{5,32}$/u.test(value), "Use digits and common phone punctuation.");

/* ---------- v2 building blocks (all additive and optional on the content schema) ---------- */

/** Current content version. Content saved before versioning has no `version` and reads as version 1. */
export const HOMEPAGE_CONTENT_VERSION = 2 as const;
/**
 * Homepage images are either bundled marketing assets (`/assets/...`) or admin uploads served by the
 * API (`/media/<uuid>`). Nothing else is accepted, so content can never point the page at another host.
 */
const HomepageImageSrcSchema = z.string().trim().max(240)
  .regex(/^\/(?:assets\/[A-Za-z0-9][A-Za-z0-9/_.-]*\.(?:webp|jpe?g|png)|media\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/u, "Use a homepage image from the image library.")
  .refine((value) => !value.includes(".."), "Use a homepage image from the image library.");
export const HomepageImageSchema = z.object({
  src: HomepageImageSrcSchema,
  alt: z.string().trim().max(200),
  decorative: z.boolean(),
}).strict().refine((image) => image.decorative || image.alt.length > 0, { message: "Describe the image, or mark it as decorative.", path: ["alt"] });
export type HomepageImage = z.infer<typeof HomepageImageSchema>;
/** A frame that shows a template's full-page screenshot. Template IDs are catalog IDs (built-in or generated). */
export const HomepageTemplateRefSchema = z.object({
  templateId: z.string().trim().min(1).max(120).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/u, "Choose a template from the catalog."),
  alt: z.string().trim().max(200),
  decorative: z.boolean(),
}).strict();
export type HomepageTemplateRef = z.infer<typeof HomepageTemplateRefSchema>;
/**
 * The ending words of a heading that take the italic serif accent. "" turns the accent off. Writes are
 * tolerant: an accent that no longer ends its heading (the heading was edited) is not an error; the page
 * then accents the heading's last word, as v1 did, so text is never shown twice.
 */
const headingAccent = z.string().trim().max(120);
const kicker = text(80);
export const HomepageCategoryBandIconSchema = z.enum(["coffee", "utensils", "user", "shopping-bag", "monitor-smartphone", "banknote", "store", "sparkles", "camera", "briefcase", "sofa", "map-pin"]);
export type HomepageCategoryBandIcon = z.infer<typeof HomepageCategoryBandIconSchema>;
const itemId = z.string().regex(/^[a-z0-9-]{1,50}$/u);
const uniqueIds = <T extends { id: string }>(items: T[]) => new Set(items.map((item) => item.id)).size === items.length;
const HomepageDemoDishSchema = z.object({ name: text(60), price: text(30), image: HomepageImageSchema }).strict();
/** The animated "How it works" demo: one shared sample business shown across the four steps. */
export const HomepageStepsDemoSchema = z.object({
  business: z.object({
    name: text(60),
    slug: z.string().trim().max(60).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/u, "Use lowercase letters, numbers and hyphens."),
    category: text(60), location: text(80), phone: text(40), hours: text(80),
  }).strict(),
  step1: z.object({ draftUrl: text(80), hoursMissing: text(80), photoPlaceholder: text(40), photoMissing: z.boolean(), photo: HomepageImageSchema }).strict(),
  step3: z.object({ heroTitle: text(80), heroText: text(160), button: text(40), dishes: z.array(HomepageDemoDishSchema).length(3) }).strict(),
  step4: z.object({ phone: HomepageTemplateRefSchema, badge: text(40) }).strict(),
}).strict();
export type HomepageStepsDemo = z.infer<typeof HomepageStepsDemoSchema>;

/** Hard cap on featured templates; the editor warns from `HOMEPAGE_FEATURED_TEMPLATE_WARNING`. */
export const HOMEPAGE_FEATURED_TEMPLATE_LIMIT = 24;
export const HOMEPAGE_FEATURED_TEMPLATE_WARNING = 8;
/** One carousel card. Name and description fall back to the template's own; the card image to its screenshot. */
export const HomepageFeaturedTemplateSchema = z.object({
  templateId: HomepageTemplateRefSchema.shape.templateId,
  label: z.string().trim().max(60).optional(),
  description: z.string().trim().max(120).optional(),
  cardImage: HomepageImageSchema.optional(),
}).strict();
export type HomepageFeaturedTemplate = z.infer<typeof HomepageFeaturedTemplateSchema>;

export const HomepageSections = ["hero", "demo", "features", "steps", "examples", "pricing", "faq", "contact", "footer", "sections"] as const;
export const ManagedHomepageSectionIds = ["hero", "categories", "templates", "features", "steps", "pricing", "faq", "contact"] as const;
export type ManagedHomepageSectionId = typeof ManagedHomepageSectionIds[number];
export const DEFAULT_HOMEPAGE_SECTION_SETTINGS = {
  order: [...ManagedHomepageSectionIds],
  visibility: { hero:true, categories:true, templates:true, features:true, steps:true, pricing:true, faq:true, contact:true, trust:true, cta:true },
} satisfies { order: ManagedHomepageSectionId[]; visibility: Record<ManagedHomepageSectionId, boolean> & { trust?: boolean; cta?: boolean } };
const managedHomepageSectionIdSchema = z.enum(ManagedHomepageSectionIds);
export const HomepageSectionSettingsSchema = z.object({
  /** Kept for saved content. Since v2 the public page uses a fixed section order. */
  order: z.array(managedHomepageSectionIdSchema).length(ManagedHomepageSectionIds.length)
    .refine((order) => new Set(order).size === ManagedHomepageSectionIds.length, "Each homepage section must appear exactly once in the order."),
  visibility: z.object({
    hero:z.boolean(), categories:z.boolean(), templates:z.boolean(), features:z.boolean(),
    steps:z.boolean(), pricing:z.boolean(), faq:z.boolean(), contact:z.boolean(),
    /** v2 sections. Content saved before they existed has no value, which means visible. */
    trust:z.boolean().optional(), cta:z.boolean().optional(),
  }).strict(),
}).strict();
export type HomepageSectionSettings = z.infer<typeof HomepageSectionSettingsSchema>;
export const HomepageContentSchema = z.object({
  /** Absent on content saved before v2. */
  version: z.number().int().min(1).max(HOMEPAGE_CONTENT_VERSION).optional(),
  hero: z.object({
    heading:text(160), description:text(500), primaryLabel:text(80), primaryDestination:HomepageDestinationSchema, secondaryLabel:text(80), secondaryDestination:HomepageDestinationSchema,
    ctaEyebrow:text(100), ctaHeading:text(160), ctaDescription:text(500), ctaButtonLabel:text(80), ctaDestination:HomepageDestinationSchema,
    kicker:kicker.optional(), headingAccent:headingAccent.optional(),
    facts:z.array(text(60)).max(4).optional(),
    showcase:z.object({ back:HomepageTemplateRefSchema, front:HomepageTemplateRefSchema, phone:HomepageTemplateRefSchema }).strict().optional(),
    menuCard:z.object({ visible:z.boolean(), label:text(60), title:text(80), image:HomepageImageSchema }).strict().optional(),
  }).strict(),
  demo: z.object({ templateId:CafeTemplateDesignIdSchema, generatedTemplateId:GeneratedTemplateIdSchema.optional() }).strict(),
  features: z.object({
    heading:text(160), description:text(500),
    items:z.array(z.object({ number:text(8), title:text(100), description:text(400), heading:text(140).optional() }).strict()).length(4),
    kicker:kicker.optional(), headingAccent:headingAccent.optional(),
    /** The fifth bento tile (team roles). Before v2 it was fixed text in code. */
    extraItem:z.object({ visible:z.boolean(), title:text(100), heading:text(140), description:text(400) }).strict().optional(),
    images:z.object({ contentRow1:HomepageImageSchema, contentRow2:HomepageImageSchema, arch:HomepageImageSchema }).strict().optional(),
  }).strict(),
  steps: z.object({
    heading:text(160), description:text(500), items:z.array(z.object({ number:text(8), title:text(100), description:text(400), availability:text(80) }).strict()).length(4),
    kicker:kicker.optional(), headingAccent:headingAccent.optional(), demo:HomepageStepsDemoSchema.optional(),
  }).strict(),
  examples: z.object({ heading:text(160), kicker:kicker.optional(), headingAccent:headingAccent.optional() }).strict(),
  pricing: z.object({ heading:text(160), description:text(500), explanatoryText:text(500), kicker:kicker.optional(), headingAccent:headingAccent.optional() }).strict(),
  faq: z.object({
    heading:text(160), items:z.array(z.object({ id:itemId, question:text(200), answer:text(1000), enabled:z.boolean() }).strict()).max(30).refine(uniqueIds,"Question identifiers must be unique."),
    kicker:kicker.optional(), headingAccent:headingAccent.optional(), intro:text(300).optional(),
  }).strict(),
  contact: z.object({ heading:text(120), description:text(400), email:optionalEmail, phone:optionalPhone, whatsapp:optionalPhone, address:z.string().trim().max(300), facebook: httpsUrl, instagram:httpsUrl, telegram:httpsUrl, linkedin:httpsUrl, otherLinks:z.array(z.object({label:text(60),url:httpsUrl}).strict()).max(10) }).strict(),
  footer: z.object({ description:text(300), links:z.array(linkLabel).max(10), copyrightText:text(100) }).strict(),
  sections: HomepageSectionSettingsSchema.default(DEFAULT_HOMEPAGE_SECTION_SETTINGS),
  /** v2: the scrolling band of business types under the hero. */
  categoryBand: z.object({
    items:z.array(z.object({ id:itemId, label:text(60), icon:HomepageCategoryBandIconSchema, visible:z.boolean() }).strict()).min(1).max(12).refine(uniqueIds,"Band item identifiers must be unique."),
  }).strict().optional(),
  /** v2: the photo reveal with three reassurance cards. */
  trust: z.object({
    kicker, heading:text(160), headingAccent:headingAccent.optional(), image:HomepageImageSchema,
    cards:z.array(z.object({ title:text(100), text:text(300) }).strict()).length(3),
  }).strict().optional(),
  /**
   * v2: the templates in the homepage carousel, in carousel order. Absent on content saved before the
   * Home page editor, which means "use the templates marked Featured in the Template Library".
   */
  featuredTemplates: z.array(HomepageFeaturedTemplateSchema).max(HOMEPAGE_FEATURED_TEMPLATE_LIMIT)
    .refine((items) => new Set(items.map((item) => item.templateId)).size === items.length, "Each template can be featured once.").optional(),
  /** v2: closing call to action. Its heading, text and main button stay in `hero.cta*`. */
  cta: z.object({
    headingAccent:headingAccent.optional(), secondaryLabel:text(80), secondaryDestination:HomepageDestinationSchema,
    images:z.object({ large:HomepageImageSchema, top:HomepageImageSchema, bottom:HomepageImageSchema }).strict(),
  }).strict().optional(),
}).strict();
export type HomepageContent = z.infer<typeof HomepageContentSchema>;
export const HomepageSectionSchema = z.enum(HomepageSections);
export type HomepageSection = z.infer<typeof HomepageSectionSchema>;
export const HomepageContentUpdateSchema = z.object({ section:HomepageSectionSchema, content:z.unknown(), reason:z.string().trim().min(1).max(500) }).strict();

/* ---------- Defaults ---------- */

const photo = (name: string, width: 480 | 960 | 1600, alt = ""): HomepageImage => ({ src: `/assets/marketing/photos/${name}-${width}.webp`, alt, decorative: alt === "" });
const template = (templateId: string): HomepageTemplateRef => ({ templateId, alt: "", decorative: true });

/** The homepage as designed (v2). Every optional v2 field is filled here; `resolveHomepageContent` uses these values when saved content lacks one. */
export const DEFAULT_HOMEPAGE_CONTENT: ResolvedHomepageContent = {
  version: HOMEPAGE_CONTENT_VERSION,
  hero:{
    kicker:"Websites for Ethiopian businesses",
    heading:"Build a website for your business.", headingAccent:"your business.",
    description:"Choose a template, make it yours, and go live. No coding needed.",
    primaryLabel:"Create your website", primaryDestination:"/register", secondaryLabel:"Browse templates", secondaryDestination:"#templates",
    facts:["Free Essential plan","No coding needed","Pay in ETB with CBE or telebirr"],
    showcase:{ back:template("restaurant-heritage"), front:template("cafe-heritage"), phone:template("cafe-heritage") },
    menuCard:{ visible:true, label:"Menu item added", title:"Cardamom macchiato", image:photo("coffee-and-pastry", 480) },
    ctaEyebrow:"Start with your account", ctaHeading:"Your next chapter starts here.", ctaDescription:"Sign up and create a personalized first draft for your business.", ctaButtonLabel:"Create an account", ctaDestination:"/register",
  },
  demo:{templateId:"modern-editorial"},
  features:{
    kicker:"Features", heading:"A professional web presence, made approachable.", headingAccent:"made approachable.",
    description:"Everything a café, restaurant, shop or professional needs to look credible online, managed from one calm dashboard.",
    items:[
      {number:"01",title:"Your content, together",heading:"Menu, photos and business details in one place.",description:"Manage business information, menu categories and products, and gallery images from one dashboard."},
      {number:"02",title:"Made with local businesses in mind",heading:"Built for how Ethiopian businesses present themselves.",description:"Menus with prices in birr, galleries, opening hours and contact details, in templates designed for cafés, restaurants and shops."},
      {number:"03",title:"A simple place to begin",heading:"Start with a few questions.",description:"Create an account and continue straight into guided setup for your first website."},
      {number:"04",title:"Preview before you publish",heading:"See it on desktop and mobile first.",description:"Review draft changes in desktop and mobile previews. Visitors keep seeing the published version until you publish again."},
    ],
    extraItem:{ visible:true, title:"Work with your team", heading:"Invite the people who help.", description:"Editors update content. Viewers review drafts. The Owner keeps control of billing and publishing." },
    images:{ contentRow1:photo("ethiopian-coffee-ceremony", 480), contentRow2:photo("coffee-and-pastry", 480), arch:photo("ethiopian-coffee-ceremony", 960, "Coffee being poured from a jebena into small cups during a coffee ceremony") },
  },
  steps:{
    kicker:"How it works", heading:"From a simple listing to a website of your own.", headingAccent:"website of your own.",
    description:"Create your account and continue through the guided website setup.",
    items:[
      {number:"01",title:"Create an account",description:"Sign up in seconds.",availability:"Available now"},
      {number:"02",title:"Choose a template",description:"Find a design for your business.",availability:"Available now"},
      {number:"03",title:"Make it yours",description:"Add your content and photos.",availability:"Available now"},
      {number:"04",title:"Publish",description:"Take your website live.",availability:"Available now"},
    ],
    demo:{
      business:{ name:"Buna House Café", slug:"buna-house", category:"Café & Bakery", location:"Bole, Addis Ababa", phone:"+251 911 000 000", hours:"Open daily · 7:00–21:00" },
      step1:{ draftUrl:"Draft preview · not published", hoursMissing:"Opening hours not listed", photoPlaceholder:"No photo", photoMissing:true, photo:photo("coffee-and-pastry", 480) },
      step3:{ heroTitle:"Coffee is better\nwhen shared", heroText:"From carefully prepared buna to a generous breakfast.", button:"EXPLORE THE MENU", dishes:[
        { name:"Jebena buna", price:"180 ETB", image:photo("ethiopian-coffee-ceremony", 480) },
        { name:"Cardamom macchiato", price:"230 ETB", image:photo("coffee-and-pastry", 480) },
        { name:"Chechebsa", price:"420 ETB", image:photo("artisan-bread", 480) },
      ] },
      step4:{ phone:template("cafe-heritage"), badge:"Published" },
    },
  },
  examples:{ kicker:"Templates", heading:"Start from a design made for your kind of business.", headingAccent:"your kind of business." },
  pricing:{
    kicker:"Pricing", heading:"Choose a plan for your business.", headingAccent:"for your business.",
    description:"Compare plans and prices for your business.",
    explanatoryText:"Plan features, active prices and billing periods are shown from the current platform configuration.",
  },
  faq:{
    kicker:"FAQ", heading:"Common questions.", headingAccent:"questions.",
    intro:"Can't find what you need? Signed-in customers can message our team from Support.",
    items:[
      {id:"coding-knowledge",question:"Do I need coding knowledge?",answer:"No. Guided setup and the visual editor let you manage your business content and design without writing code.",enabled:true},
      {id:"create-website",question:"How do I create my website?",answer:"Register, enter your business information, review the generated draft, then use the editor to personalize and preview it.",enabled:true},
      {id:"edit-published",question:"Can I edit my website after publishing?",answer:"Yes. Changes are saved to the draft first. Visitors continue seeing the published version until you publish the updated draft.",enabled:true},
      {id:"pay-for-plan",question:"How do I pay for a plan?",answer:"Transfer the amount by CBE or telebirr, then submit the transaction ID and a photo of your receipt. An administrator verifies the payment and your plan activates.",enabled:true},
      {id:"custom-domain",question:"Can I use my own domain?",answer:"Custom domains are not available yet. Published websites use a Habesha Sites /site/ address.",enabled:true},
      {id:"mobile-management",question:"Can I manage my website from my phone?",answer:"The customer dashboard and editor adapt to smaller screens. The editor also includes desktop and mobile previews.",enabled:true},
    ],
  },
  contact:{heading:"Get in touch",description:"Contact Habesha Sites",email:"",phone:"",whatsapp:"",address:"",facebook:"",instagram:"",telegram:"",linkedin:"",otherLinks:[]},
  footer:{description:"A simpler way for Ethiopian businesses to begin building a professional home online.",links:[{label:"Templates",destination:"#templates"},{label:"Features",destination:"#features"},{label:"Pricing",destination:"#pricing"}],copyrightText:"© {year} Habesha Sites"},
  sections: DEFAULT_HOMEPAGE_SECTION_SETTINGS,
  categoryBand:{ items:[
    { id:"cafes", label:"Cafés & bakeries", icon:"coffee", visible:true },
    { id:"restaurants", label:"Restaurants", icon:"utensils", visible:true },
    { id:"personal", label:"Personal brands & portfolios", icon:"user", visible:true },
    { id:"stores", label:"Online stores", icon:"shopping-bag", visible:true },
    { id:"previews", label:"Desktop & mobile previews", icon:"monitor-smartphone", visible:true },
    { id:"payments", label:"CBE & telebirr payments", icon:"banknote", visible:true },
  ] },
  trust:{
    kicker:"Built for how you work", heading:"Clear rules, no surprises.", headingAccent:"no surprises.", image:photo("hero-bakery", 1600),
    cards:[
      { title:"Local payments, verified by people", text:"Pay by CBE transfer or telebirr. An administrator checks every payment before a plan activates." },
      { title:"Drafts stay private", text:"Edits are saved to a draft. Visitors only see changes after you publish them." },
      { title:"Your content is kept", text:"If a website is unpublished or expires, its saved content remains so you can bring it back." },
    ],
  },
  cta:{ headingAccent:"starts here.", secondaryLabel:"See templates", secondaryDestination:"#templates", images:{ large:photo("artisan-bread", 960), top:photo("pastry-shelves", 960), bottom:photo("coffee-and-pastry", 960) } },
};

/** Homepage content with every v2 field present: what the public page renders. */
export type ResolvedHomepageContent = HomepageContent & {
  hero: HomepageContent["hero"] & Required<Pick<HomepageContent["hero"], "kicker" | "headingAccent" | "facts" | "showcase" | "menuCard">>;
  features: HomepageContent["features"] & Required<Pick<HomepageContent["features"], "kicker" | "headingAccent" | "extraItem" | "images">>;
  steps: HomepageContent["steps"] & Required<Pick<HomepageContent["steps"], "kicker" | "headingAccent" | "demo">>;
  examples: Required<HomepageContent["examples"]>;
  pricing: Required<HomepageContent["pricing"]>;
  faq: Required<HomepageContent["faq"]>;
  categoryBand: NonNullable<HomepageContent["categoryBand"]>;
  trust: NonNullable<HomepageContent["trust"]> & { headingAccent: string };
  cta: NonNullable<HomepageContent["cta"]> & { headingAccent: string };
  sections: HomepageSectionSettings & { visibility: HomepageSectionSettings["visibility"] & { trust: boolean; cta: boolean } };
};

/** The ending word of a heading: the accent that headings without a saved accent (v1 content) always had. */
export function lastWordOf(heading: string): string {
  return heading.trim().match(/\S+$/u)?.[0] ?? "";
}
const accentOr = (saved: string | undefined, heading: string) => saved === undefined ? lastWordOf(heading) : saved === "" || heading.endsWith(saved) ? saved : lastWordOf(heading);

// Older published homepage revisions can still contain the former platform name.
function currentBrand(text: string): string {
  return text.replace(/\ban Ethio Sites\b/giu, "a Habesha Sites").replace(/\bEthio Sites\b/giu, "Habesha Sites");
}

/** Resolves saved homepage copy and supplies defaults for missing v2 fields. */
export function resolveHomepageContent(content: HomepageContent): ResolvedHomepageContent {
  const d = DEFAULT_HOMEPAGE_CONTENT;
  const originalHeading = content.hero.heading === "Your business online, simply.";
  const description = currentBrand(content.hero.description);
  const originalDescriptions = ["Habesha Sites helps Ethiopian businesses create beautiful, professional websites without needing technical skills. Start from a designed template, add your menu and photos, preview on desktop and mobile, then publish.", "Habesha Sites helps Ethiopian businesses create beautiful, professional websites without needing technical skills."];
  const originalPricingDescription = "Start free. Upgrade when you need more websites, visitor analytics or your own branding. Pay in birr by CBE transfer or telebirr.";
  const oldSteps = [
    { title: "Create your account", descriptions: ["Register with your name, email, and password.", "Register with your name, email and password."] },
    { title: "Tell us about your business", descriptions: ["Use guided onboarding to enter your business details and create an initial website draft.", "Guided onboarding turns your business details into an initial website draft."] },
    { title: "Customize and preview", descriptions: ["Add your business content and preview your website on desktop and mobile before you publish.", "Update content, menu and design, then check desktop and mobile layouts."] },
    { title: "Publish and share", descriptions: ["Publish when your draft is ready, then share its public /site/ address."] },
  ];
  const items = content.steps.items.map((item, index) => {
    const previous = oldSteps[index];
    const updated = d.steps.items[index];
    if (!previous || !updated) return item;
    const legacyDescription = item.description.replace("email, and", "email and");
    return { ...item, title: item.title === previous.title ? updated.title : item.title,
      description: previous.descriptions.includes(legacyDescription) ? updated.description : item.description };
  });
  const ctaHeading = content.hero.ctaHeading;
  return {
    ...content,
    contact: { ...content.contact, description: currentBrand(content.contact.description) },
    footer: { ...content.footer, copyrightText: currentBrand(content.footer.copyrightText) },
    hero: { ...content.hero, heading: originalHeading ? d.hero.heading : content.hero.heading, description: originalDescriptions.includes(description) ? d.hero.description : description, kicker: content.hero.kicker ?? d.hero.kicker, headingAccent: originalHeading ? d.hero.headingAccent : accentOr(content.hero.headingAccent, content.hero.heading), facts: content.hero.facts ?? d.hero.facts, showcase: content.hero.showcase ?? d.hero.showcase, menuCard: content.hero.menuCard ?? d.hero.menuCard },
    features: { ...content.features, kicker: content.features.kicker ?? d.features.kicker, headingAccent: accentOr(content.features.headingAccent, content.features.heading), extraItem: content.features.extraItem ?? d.features.extraItem, images: content.features.images ?? d.features.images },
    steps: { ...content.steps, items, kicker: content.steps.kicker ?? d.steps.kicker, headingAccent: accentOr(content.steps.headingAccent, content.steps.heading), demo: content.steps.demo ?? d.steps.demo },
    examples: { ...content.examples, kicker: content.examples.kicker ?? d.examples.kicker, headingAccent: accentOr(content.examples.headingAccent, content.examples.heading) },
    pricing: { ...content.pricing, description: content.pricing.description === originalPricingDescription ? d.pricing.description : content.pricing.description, kicker: content.pricing.kicker ?? d.pricing.kicker, headingAccent: accentOr(content.pricing.headingAccent, content.pricing.heading) },
    faq: { ...content.faq, items: content.faq.items.map(item => ({ ...item, answer: currentBrand(item.answer) })), kicker: content.faq.kicker ?? d.faq.kicker, headingAccent: accentOr(content.faq.headingAccent, content.faq.heading), intro: content.faq.intro ?? d.faq.intro },
    categoryBand: content.categoryBand ?? d.categoryBand,
    trust: content.trust ? { ...content.trust, headingAccent: accentOr(content.trust.headingAccent, content.trust.heading) } : d.trust,
    cta: content.cta
      ? { ...content.cta, headingAccent: accentOr(content.cta.headingAccent, ctaHeading) }
      : { ...d.cta, headingAccent: ctaHeading.endsWith(d.cta.headingAccent) ? d.cta.headingAccent : lastWordOf(ctaHeading) },
    sections: { ...content.sections, visibility: { ...content.sections.visibility, trust: content.sections.visibility.trust ?? true, cta: content.sections.visibility.cta ?? true } },
  };
}

/* ---------- Admin Home page editor: draft, publish and image library ---------- */

/** The editor's view of the homepage. Both documents are read through `migrateHomepageContent`. */
export const AdminHomepageDraftStateSchema = z.object({
  draft: HomepageContentSchema,
  published: HomepageContentSchema,
  /** True when a saved draft differs from what is published. */
  hasDraft: z.boolean(),
  /** Increases on every save, publish and discard; writes must name the revision they were based on. */
  revision: z.number().int().nonnegative(),
  draftSavedAt: z.string().nullable(),
  publishedAt: z.string().nullable(),
}).strict();
export type AdminHomepageDraftState = z.infer<typeof AdminHomepageDraftStateSchema>;
export const AdminHomepageDraftSaveInputSchema = z.object({ content: HomepageContentSchema, revision: z.number().int().nonnegative() }).strict();
export type AdminHomepageDraftSaveInput = z.infer<typeof AdminHomepageDraftSaveInputSchema>;
export const AdminHomepagePublishInputSchema = z.object({ revision: z.number().int().nonnegative() }).strict();
export const AdminHomepageDiscardInputSchema = AdminHomepagePublishInputSchema;
/** An uploaded homepage image. `src` is what homepage content stores. */
export const AdminHomepageMediaSchema = z.object({
  id: z.uuid(),
  src: HomepageImageSrcSchema,
  fileName: z.string(),
  mediaType: z.enum(["image/jpeg", "image/png", "image/webp"]),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  sizeBytes: z.number().int().positive(),
  createdAt: z.string(),
  /** Where the image is used: "draft", "published" or both. */
  usedIn: z.array(z.enum(["draft", "published"])),
}).strict();
export type AdminHomepageMedia = z.infer<typeof AdminHomepageMediaSchema>;

/** Every `/media/<uuid>` image source the content uses. */
export function homepageMediaSources(content: unknown): string[] {
  const found = new Set<string>();
  const walk = (value: unknown) => {
    if (typeof value === "string") { if (/^\/media\/[0-9a-f-]{36}$/u.test(value)) found.add(value); return; }
    if (Array.isArray(value)) { value.forEach(walk); return; }
    if (value && typeof value === "object") Object.values(value).forEach(walk);
  };
  walk(content);
  return [...found];
}
