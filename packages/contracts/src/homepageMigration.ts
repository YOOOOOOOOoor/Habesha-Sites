import { DEFAULT_HOMEPAGE_CONTENT, HOMEPAGE_CONTENT_VERSION, HomepageContentSchema, type HomepageContent } from "./homepage.js";

/**
 * The platform defaults before v2, exactly as they were saved. Used only to recognise sections an
 * administrator never edited, so those can move to the v2 defaults while edited sections are kept.
 */
export const LEGACY_HOMEPAGE_CONTENT_V1 = {
  hero:{heading:"Your business online, simply.",description:"Habesha Sites helps Ethiopian businesses create beautiful, professional websites without needing technical skills.",primaryLabel:"Create your website",primaryDestination:"/customer/register",secondaryLabel:"Sign in",secondaryDestination:"/customer/login",ctaEyebrow:"Start with your account",ctaHeading:"Your next chapter starts here.",ctaDescription:"Sign up and create a personalized first draft for your business.",ctaButtonLabel:"Create an account",ctaDestination:"/customer/register"},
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
  sections:{order:["hero","categories","templates","features","steps","pricing","faq","contact"],visibility:{hero:true,categories:true,templates:true,features:true,steps:true,pricing:true,faq:true,contact:true}},
} as const;
type LegacySection = keyof typeof LEGACY_HOMEPAGE_CONTENT_V1;

/** Earlier wordings of the v1 defaults, still found in databases seeded before they were reworded. */
const OLDER_V1_COPY: Array<{ section: LegacySection; path: (string | number)[]; old: string; current: string }> = [
  { section: "features", path: ["items", 2, "description"], old: "The café website template is available now. Additional business templates are not available yet.", current: "Choose from a growing collection of website designs for restaurants, cafés and bakeries, personal brands, and more." },
  { section: "steps", path: ["items", 2, "description"], old: "Use the café template editor to update content and design, then preview desktop and mobile layouts.", current: "Add your business content and preview your website on desktop and mobile before you publish." },
  { section: "faq", path: ["items", 0, "answer"], old: "A platform for creating, editing, previewing, and publishing a business website. The café template is the currently supported website design.", current: "A platform for creating, editing, previewing, and publishing a business website using designs from the public template collection." },
  { section: "examples", path: ["heading"], old: "Explore real business websites", current: "Some of our templates" },
];

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
/** Structural equality that ignores object key order (PostgreSQL jsonb does not keep it). */
export function sameJsonValue(left: unknown, right: unknown): boolean {
  if (Array.isArray(left) || Array.isArray(right)) return Array.isArray(left) && Array.isArray(right) && left.length === right.length && left.every((item, index) => sameJsonValue(item, right[index]));
  if (isRecord(left) && isRecord(right)) {
    const keys = Object.keys(left);
    return keys.length === Object.keys(right).length && keys.every((key) => Object.hasOwn(right, key) && sameJsonValue(left[key], right[key]));
  }
  return Object.is(left, right);
}
function withOlderCopyUpdated(section: LegacySection, value: unknown): unknown {
  const result = structuredClone(value);
  for (const change of OLDER_V1_COPY.filter((entry) => entry.section === section)) {
    let parent: unknown = result;
    for (const key of change.path.slice(0, -1)) parent = isRecord(parent) || Array.isArray(parent) ? (parent as Record<string | number, unknown>)[key] : undefined;
    const last = change.path.at(-1)!;
    if ((isRecord(parent) || Array.isArray(parent)) && (parent as Record<string | number, unknown>)[last] === change.old) (parent as Record<string | number, unknown>)[last] = change.current;
  }
  return result;
}

export type HomepageContentMigration = {
  content: HomepageContent;
  /** Version the saved content had (1 when it predates versioning). */
  fromVersion: number;
  /** Sections that still held the v1 platform defaults and now use the v2 defaults. */
  upgradedSections: string[];
  /** Sections that could not be read and fell back to the defaults. */
  repairedSections: string[];
};

/**
 * Reads saved homepage content of any version into current content:
 * - v1 sections that still equal the old platform defaults become the v2 defaults; edited sections are kept;
 * - a section that fails validation falls back to its default instead of failing the whole page;
 * - unknown top-level keys are dropped.
 */
export function migrateHomepageContent(saved: unknown): HomepageContentMigration {
  const defaults = structuredClone(DEFAULT_HOMEPAGE_CONTENT) as HomepageContent;
  if (!isRecord(saved)) return { content: defaults, fromVersion: HOMEPAGE_CONTENT_VERSION, upgradedSections: [], repairedSections: saved === undefined || saved === null ? [] : ["content"] };
  const fromVersion = typeof saved.version === "number" && Number.isInteger(saved.version) ? saved.version : 1;
  const value: Record<string, unknown> = structuredClone(saved);
  const upgradedSections: string[] = [];
  if (fromVersion < 2) {
    for (const section of Object.keys(LEGACY_HOMEPAGE_CONTENT_V1) as LegacySection[]) {
      if (value[section] !== undefined && sameJsonValue(withOlderCopyUpdated(section, value[section]), LEGACY_HOMEPAGE_CONTENT_V1[section])) {
        value[section] = structuredClone(defaults[section]);
        upgradedSections.push(section);
      }
    }
  }
  value.version = HOMEPAGE_CONTENT_VERSION;
  const repairedSections: string[] = [];
  const shape = HomepageContentSchema.shape;
  for (const key of Object.keys(value)) if (!Object.hasOwn(shape, key)) delete value[key];
  for (const key of Object.keys(shape) as (keyof typeof shape)[]) {
    if (value[key] === undefined) continue;
    if (!shape[key].safeParse(value[key]).success) {
      if (defaults[key] === undefined) delete value[key]; else value[key] = structuredClone(defaults[key]);
      repairedSections.push(key);
    }
  }
  for (const key of ["hero", "demo", "features", "steps", "examples", "pricing", "faq", "contact", "footer"] as const) {
    if (value[key] === undefined) { value[key] = structuredClone(defaults[key]); repairedSections.push(key); }
  }
  const parsed = HomepageContentSchema.safeParse(value);
  if (parsed.success) return { content: parsed.data, fromVersion, upgradedSections, repairedSections };
  // Every section parses on its own here, so only a whole-content rule can still fail; repair the CTA
  // section first (it depends on the hero), then give up and use the defaults.
  const ctaIssue = parsed.error.issues.some((issue) => issue.path[0] === "cta");
  if (ctaIssue) { value.cta = structuredClone(defaults.cta); repairedSections.push("cta"); }
  const retry = HomepageContentSchema.safeParse(value);
  return retry.success
    ? { content: retry.data, fromVersion, upgradedSections, repairedSections }
    : { content: defaults, fromVersion, upgradedSections: [], repairedSections: ["content"] };
}
