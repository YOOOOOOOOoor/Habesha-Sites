import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_HOMEPAGE_CONTENT, HomepageContentSchema, HomepageDestinationSchema, HomepageWebsiteExampleInputSchema } from "../src/index.js";

test("homepage defaults match the structured public editing contract",()=>{
  assert.equal(HomepageContentSchema.safeParse(DEFAULT_HOMEPAGE_CONTENT).success,true);
});

test("homepage copy stays concise for the hero, steps and pricing",()=>{
  assert.equal(DEFAULT_HOMEPAGE_CONTENT.hero.heading,"Build a website for your business.");
  assert.equal(DEFAULT_HOMEPAGE_CONTENT.hero.description,"Choose a template, make it yours, and go live. No coding needed.");
  assert.deepEqual(DEFAULT_HOMEPAGE_CONTENT.steps.items.map(({title,description})=>[title,description]),[
    ["Create an account","Sign up in seconds."],
    ["Choose a template","Find a design for your business."],
    ["Make it yours","Add your content and photos."],
    ["Publish","Take your website live."],
  ]);
  assert.equal(DEFAULT_HOMEPAGE_CONTENT.pricing.description,"Compare plans and prices for your business.");
  const saved = structuredClone(DEFAULT_HOMEPAGE_CONTENT) as HomepageContent;
  saved.pricing.description = "Start free. Upgrade when you need more websites, visitor analytics or your own branding. Pay in birr by CBE transfer or telebirr.";
  assert.equal(resolveHomepageContent(saved).pricing.description, DEFAULT_HOMEPAGE_CONTENT.pricing.description);
});

test("homepage contact values accept optional international phone formats and validate email and HTTPS links",()=>{
  const value=structuredClone(DEFAULT_HOMEPAGE_CONTENT);
  value.contact.phone="+251 (11) 555-0100";
  value.contact.whatsapp="0049 30 123456";
  assert.equal(HomepageContentSchema.safeParse(value).success,true);
  assert.equal(HomepageContentSchema.safeParse({...value,contact:{...value.contact,email:"not-an-email"}}).success,false);
  assert.equal(HomepageContentSchema.safeParse({...value,contact:{...value.contact,facebook:"javascript:alert(1)"}}).success,false);
  assert.equal(HomepageContentSchema.safeParse({...value,contact:{...value.contact,phone:"call me maybe"}}).success,false);
});

test("homepage FAQ identifiers are unique and all editable links use approved internal destinations",()=>{
  const value=structuredClone(DEFAULT_HOMEPAGE_CONTENT);
  value.faq.items[1]!.id=value.faq.items[0]!.id;
  assert.equal(HomepageContentSchema.safeParse(value).success,false);
  const unsafe=structuredClone(DEFAULT_HOMEPAGE_CONTENT);
  unsafe.footer.links[0]!.destination="https://unapproved.example" as never;
  assert.equal(HomepageContentSchema.safeParse(unsafe).success,false);
});

test("managed homepage website examples require safe HTTP or HTTPS URLs and a preview image",()=>{
  const example={displayName:"Local cafe",websiteUrl:"https://example.test",previewMediaId:"8fb26f31-7f6c-4da7-8e1d-e37f19fb0810",description:null,displayOrder:0,enabled:true};
  assert.equal(HomepageWebsiteExampleInputSchema.safeParse(example).success,true);
  for(const websiteUrl of ["javascript:alert(1)","data:text/html,hello","ftp://example.test","https://user:pass@example.test"])assert.equal(HomepageWebsiteExampleInputSchema.safeParse({...example,websiteUrl}).success,false);
  assert.equal(HomepageWebsiteExampleInputSchema.safeParse({...example,previewMediaId:""}).success,false);
});

/* ---------- v2: additive schema, migration and defaults ---------- */
import { LEGACY_HOMEPAGE_CONTENT_V1, migrateHomepageContent, resolveHomepageContent, sameJsonValue, HOMEPAGE_CONTENT_VERSION, type HomepageContent } from "../src/index.js";

/** v1 content exactly as early databases hold it: older wording, no version, jsonb key order. */
function storedV1Content(): Record<string, unknown> {
  const value = structuredClone(LEGACY_HOMEPAGE_CONTENT_V1) as unknown as Record<string, any>;
  value.features.items[2].description = "The café website template is available now. Additional business templates are not available yet.";
  value.examples.heading = "Explore real business websites";
  value.demo = { templateId: "modern-editorial" };
  const sortKeys = (input: unknown): unknown => Array.isArray(input) ? input.map(sortKeys) : input && typeof input === "object" ? Object.fromEntries(Object.keys(input).sort((a, b) => a.length - b.length || a.localeCompare(b)).map((key) => [key, sortKeys((input as Record<string, unknown>)[key])])) : input;
  return sortKeys(value) as Record<string, unknown>;
}

test("v1 content without a version still parses with the v2 schema", () => {
  assert.equal(HomepageContentSchema.safeParse(storedV1Content()).success, true);
  assert.equal(HomepageContentSchema.safeParse({ ...LEGACY_HOMEPAGE_CONTENT_V1, demo: { templateId: "modern-editorial" } }).success, true);
});

test("migration moves untouched v1 default sections to the v2 defaults and keeps edited sections", () => {
  const saved = storedV1Content() as Record<string, any>;
  saved.hero.heading = "Our own words, kept.";
  saved.contact.email = "hello@example.test";
  const { content, fromVersion, upgradedSections } = migrateHomepageContent(saved);
  assert.equal(fromVersion, 1);
  assert.equal(content.version, HOMEPAGE_CONTENT_VERSION);
  assert.equal(content.hero.heading, "Our own words, kept.");
  assert.equal(content.hero.description, LEGACY_HOMEPAGE_CONTENT_V1.hero.description);
  assert.equal(content.contact.email, "hello@example.test");
  assert.ok(!upgradedSections.includes("hero") && !upgradedSections.includes("contact"));
  for (const section of ["features", "steps", "examples", "pricing", "faq", "footer", "sections"] as const) {
    assert.ok(upgradedSections.includes(section), `${section} should be upgraded`);
    assert.ok(sameJsonValue(content[section], DEFAULT_HOMEPAGE_CONTENT[section]), `${section} should equal the v2 default`);
  }
  assert.equal(content.examples.heading, "Start from a design made for your kind of business.");
});

test("migration is idempotent and leaves v2 content alone", () => {
  const once = migrateHomepageContent(storedV1Content()).content;
  const twice = migrateHomepageContent(once);
  assert.equal(twice.fromVersion, 2);
  assert.deepEqual(twice.upgradedSections, []);
  assert.ok(sameJsonValue(twice.content, once));
});

test("migration repairs an unreadable section instead of failing the page", () => {
  const saved = storedV1Content() as Record<string, any>;
  saved.faq = { heading: "", items: "broken" };
  saved.unexpected = { anything: true };
  const { content, repairedSections } = migrateHomepageContent(saved);
  assert.deepEqual(repairedSections, ["faq"]);
  assert.ok(sameJsonValue(content.faq, DEFAULT_HOMEPAGE_CONTENT.faq));
  assert.equal("unexpected" in content, false);
  assert.ok(sameJsonValue(migrateHomepageContent("not content").content, DEFAULT_HOMEPAGE_CONTENT));
  assert.ok(sameJsonValue(migrateHomepageContent(undefined).content, DEFAULT_HOMEPAGE_CONTENT));
});

test("resolved v1 content renders with v2 fields filled and the old last-word accent", () => {
  const v1 = HomepageContentSchema.parse({ ...LEGACY_HOMEPAGE_CONTENT_V1, demo: { templateId: "modern-editorial" } });
  const resolved = resolveHomepageContent(v1);
  assert.equal(resolved.hero.headingAccent, "your business.");
  assert.equal(resolved.hero.heading, "Build a website for your business.");
  assert.equal(resolved.hero.description, "Choose a template, make it yours, and go live. No coding needed.");
  assert.deepEqual(resolved.steps.items.map(({title,description})=>[title,description]), DEFAULT_HOMEPAGE_CONTENT.steps.items.map(({title,description})=>[title,description]));
  assert.equal(resolved.features.headingAccent, "approachable.");
  assert.equal(resolved.cta.headingAccent, "starts here.");
  assert.ok(sameJsonValue(resolved.trust, DEFAULT_HOMEPAGE_CONTENT.trust));
  assert.equal(resolved.sections.visibility.trust, true);
  assert.equal(resolved.sections.visibility.cta, true);
  const resolvedDefaults = resolveHomepageContent(DEFAULT_HOMEPAGE_CONTENT as HomepageContent);
  assert.equal(resolvedDefaults.examples.headingAccent, "your kind of business.");
});

test("stale accents are tolerated and never shown twice, images stay on approved paths, and v2 text uses the Habesha Sites name", () => {
  const value = structuredClone(DEFAULT_HOMEPAGE_CONTENT) as HomepageContent;
  // The v1 editor saves a whole section back with its stored accent; editing the heading must not block the save.
  const edited = { ...value, hero: { ...value.hero, heading: "A new public headline" }, cta: { ...value.cta!, headingAccent: "nope" } };
  assert.equal(HomepageContentSchema.shape.hero.safeParse(edited.hero).success, true);
  assert.equal(HomepageContentSchema.safeParse(edited).success, true);
  const resolved = resolveHomepageContent(HomepageContentSchema.parse(edited));
  assert.equal(resolved.hero.headingAccent, "headline", "an accent that no longer ends the heading falls back to the last word");
  assert.equal(resolved.cta.headingAccent, "here.");
  assert.equal(resolveHomepageContent({ ...value, hero: { ...value.hero, headingAccent: "" } }).hero.headingAccent, "", "an empty accent turns the accent off");
  for (const src of ["https://evil.example/a.png", "/assets/../secret.png", "javascript:alert(1)", "/media/not-a-uuid", "//evil.example/a.webp", "/assets/a.svg"]) {
    assert.equal(HomepageContentSchema.safeParse({ ...value, trust: { ...value.trust!, image: { ...value.trust!.image, src } } }).success, false, src);
  }
  assert.equal(HomepageContentSchema.safeParse({ ...value, trust: { ...value.trust!, image: { src: "/media/8fb26f31-7f6c-4da7-8e1d-e37f19fb0810", alt: "", decorative: false } } }).success, false, "a meaningful image needs alt text");
  assert.equal(HomepageContentSchema.safeParse({ ...value, trust: { ...value.trust!, image: { src: "/media/8fb26f31-7f6c-4da7-8e1d-e37f19fb0810", alt: "Bakery counter", decorative: false } } }).success, true);
  assert.equal(HomepageContentSchema.safeParse({ ...value, hero: { ...value.hero, showcase: { ...value.hero.showcase!, back: { templateId: "../x", alt: "", decorative: true } } } }).success, false);
  assert.doesNotMatch(JSON.stringify(DEFAULT_HOMEPAGE_CONTENT), /Ethio (?:Sites|Websites)/u);
});

test("homepage buttons saved with the old /customer sign-in paths read as /register and /login", () => {
  assert.equal(HomepageDestinationSchema.parse("/customer/register"), "/register");
  assert.equal(HomepageDestinationSchema.parse("/customer/login"), "/login");
  assert.equal(HomepageDestinationSchema.parse("/login"), "/login");
  assert.equal(HomepageDestinationSchema.parse("#pricing"), "#pricing");
  assert.equal(HomepageDestinationSchema.safeParse("/gentesyor/login").success, false);
  assert.equal(DEFAULT_HOMEPAGE_CONTENT.hero.primaryDestination, "/register");
});
