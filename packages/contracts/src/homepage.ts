import { z } from "zod";
import { CafeTemplateDesignIdSchema } from "./templateDesign.js";
import { GeneratedTemplateIdSchema } from "./generatedTemplate.js";

export const HomepageDestinationSchema = z.enum(["#home", "#features", "#how-it-works", "#examples", "#pricing", "#faq", "#contact", "/customer/register", "/customer/login"]);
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

export const HomepageSections = ["hero", "demo", "features", "steps", "examples", "pricing", "faq", "contact", "footer", "sections"] as const;
export const ManagedHomepageSectionIds = ["hero", "categories", "templates", "features", "steps", "pricing", "faq", "contact"] as const;
export type ManagedHomepageSectionId = typeof ManagedHomepageSectionIds[number];
export const DEFAULT_HOMEPAGE_SECTION_SETTINGS = {
  order: [...ManagedHomepageSectionIds],
  visibility: { hero:true, categories:true, templates:true, features:true, steps:true, pricing:true, faq:true, contact:true },
} satisfies { order: ManagedHomepageSectionId[]; visibility: Record<ManagedHomepageSectionId, boolean> };
const managedHomepageSectionIdSchema = z.enum(ManagedHomepageSectionIds);
export const HomepageSectionSettingsSchema = z.object({
  order: z.array(managedHomepageSectionIdSchema).length(ManagedHomepageSectionIds.length)
    .refine((order) => new Set(order).size === ManagedHomepageSectionIds.length, "Each homepage section must appear exactly once in the order."),
  visibility: z.object({
    hero:z.boolean(), categories:z.boolean(), templates:z.boolean(), features:z.boolean(),
    steps:z.boolean(), pricing:z.boolean(), faq:z.boolean(), contact:z.boolean(),
  }).strict(),
}).strict();
export type HomepageSectionSettings = z.infer<typeof HomepageSectionSettingsSchema>;
export const HomepageContentSchema = z.object({
  hero: z.object({ heading:text(160), description:text(500), primaryLabel:text(80), primaryDestination:HomepageDestinationSchema, secondaryLabel:text(80), secondaryDestination:HomepageDestinationSchema, ctaEyebrow:text(100), ctaHeading:text(160), ctaDescription:text(500), ctaButtonLabel:text(80), ctaDestination:HomepageDestinationSchema }).strict(),
  demo: z.object({ templateId:CafeTemplateDesignIdSchema, generatedTemplateId:GeneratedTemplateIdSchema.optional() }).strict(),
  features: z.object({ heading:text(160), description:text(500), items:z.array(z.object({ number:text(8), title:text(100), description:text(400) }).strict()).length(4) }).strict(),
  steps: z.object({ heading:text(160), description:text(500), items:z.array(z.object({ number:text(8), title:text(100), description:text(400), availability:text(80) }).strict()).length(4) }).strict(),
  examples: z.object({ heading:text(160) }).strict(),
  pricing: z.object({ heading:text(160), description:text(500), explanatoryText:text(500) }).strict(),
  faq: z.object({ heading:text(160), items:z.array(z.object({ id:z.string().regex(/^[a-z0-9-]{1,50}$/u), question:text(200), answer:text(1000), enabled:z.boolean() }).strict()).max(30).refine(items=>new Set(items.map(item=>item.id)).size===items.length,"Question identifiers must be unique.") }).strict(),
  contact: z.object({ heading:text(120), description:text(400), email:optionalEmail, phone:optionalPhone, whatsapp:optionalPhone, address:z.string().trim().max(300), facebook: httpsUrl, instagram:httpsUrl, telegram:httpsUrl, linkedin:httpsUrl, otherLinks:z.array(z.object({label:text(60),url:httpsUrl}).strict()).max(10) }).strict(),
  footer: z.object({ description:text(300), links:z.array(linkLabel).max(10), copyrightText:text(100) }).strict(),
  sections: HomepageSectionSettingsSchema.default(DEFAULT_HOMEPAGE_SECTION_SETTINGS),
}).strict();
export type HomepageContent = z.infer<typeof HomepageContentSchema>;
export const HomepageSectionSchema = z.enum(HomepageSections);
export type HomepageSection = z.infer<typeof HomepageSectionSchema>;
export const HomepageContentUpdateSchema = z.object({ section:HomepageSectionSchema, content:z.unknown(), reason:z.string().trim().min(1).max(500) }).strict();

export const DEFAULT_HOMEPAGE_CONTENT: HomepageContent = {
  hero:{heading:"Your business online, simply.",description:"Habesha Sites helps Ethiopian businesses create beautiful, professional websites without needing technical skills.",primaryLabel:"Create your website",primaryDestination:"/customer/register",secondaryLabel:"Sign in",secondaryDestination:"/customer/login",ctaEyebrow:"Start with your account",ctaHeading:"Your next chapter starts here.",ctaDescription:"Sign up and create a personalized first draft for your business.",ctaButtonLabel:"Create an account",ctaDestination:"/customer/register"},
  demo:{templateId:"modern-editorial"},
  features:{heading:"A professional web presence, made more approachable.",description:"A thoughtful foundation",items:[
    {number:"01",title:"A simple place to begin",description:"Create a customer account and continue straight into guided setup for your first business website."},
    {number:"02",title:"Your content, together",description:"Manage business information, menu categories and products, and gallery images from one dashboard."},
    {number:"03",title:"Made with local businesses in mind",description:"Choose from a growing collection of website designs for restaurants, cafés and bakeries, personal brands, and more."},
    {number:"04",title:"Preview before you publish",description:"Review draft changes in desktop and mobile previews. Publish when you are ready to share a public link."},
  ]},
  steps:{heading:"A clear path from account to online.",description:"Create your account and continue through the guided website setup.",items:[
    {number:"01",title:"Create your account",description:"Register with your name, email, and password.",availability:"Available now"},
    {number:"02",title:"Tell us about your business",description:"Use guided onboarding to enter your business details and create an initial website draft.",availability:"Available now"},
    {number:"03",title:"Customize and preview",description:"Add your business content and preview your website on desktop and mobile before you publish.",availability:"Available now"},
    {number:"04",title:"Publish and share",description:"Publish when your draft is ready, then share its public /site/ address.",availability:"Available now"},
  ]},
  examples:{heading:"Some of our templates"},
  pricing:{heading:"Choose a plan for your business",description:"Plans that fit your next step",explanatoryText:"Plan features, active prices and billing periods are shown from the current platform configuration."},
  faq:{heading:"Common questions",items:[
    {id:"what-is-habesha-sites",question:"What is Habesha Sites?",answer:"A platform for creating, editing, previewing, and publishing a business website using designs from the public template collection.",enabled:true},
    {id:"coding-knowledge",question:"Do I need coding knowledge?",answer:"No. Guided setup and the visual editor let you manage your business content and design without writing code.",enabled:true},
    {id:"create-website",question:"How do I create my website?",answer:"Register, enter your business information, review the generated draft, then use the editor to personalize and preview it.",enabled:true},
    {id:"edit-published",question:"Can I edit my website after publishing?",answer:"Yes. Changes are saved to the draft first. Visitors continue seeing the published version until you publish the updated draft.",enabled:true},
    {id:"custom-domain",question:"Can I use my own domain?",answer:"Custom domains are not available yet. Published websites use a Habesha Sites /site/ address.",enabled:true},
    {id:"upgrade-plan",question:"Can I upgrade my plan?",answer:"Plan entitlements are configured on the platform, but self-service upgrades, subscriptions, and payments are not available yet.",enabled:true},
    {id:"plan-expiry",question:"What happens when my plan expires?",answer:"Subscription expiration is not currently offered. Website expiration is a separate setting; when configured, the public site becomes unavailable while its saved content remains.",enabled:true},
    {id:"mobile-management",question:"Can I manage my website from my phone?",answer:"The customer dashboard and editor adapt to smaller screens. The editor also includes desktop and mobile previews.",enabled:true},
  ]},
  contact:{heading:"Get in touch",description:"Contact Habesha Sites",email:"",phone:"",whatsapp:"",address:"",facebook:"",instagram:"",telegram:"",linkedin:"",otherLinks:[]},
  footer:{description:"A simpler way for Ethiopian businesses to begin building a professional home online.",links:[{label:"Features",destination:"#features"},{label:"How it works",destination:"#how-it-works"},{label:"Pricing",destination:"#pricing"},{label:"FAQ",destination:"#faq"}],copyrightText:"© {year} Habesha Sites"},
  sections: DEFAULT_HOMEPAGE_SECTION_SETTINGS,
};
