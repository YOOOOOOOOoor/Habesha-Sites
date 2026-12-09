import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_HOMEPAGE_CONTENT, HomepageContentSchema, HomepageWebsiteExampleInputSchema } from "../src/index.js";

test("homepage defaults match the structured public editing contract",()=>{
  assert.equal(HomepageContentSchema.safeParse(DEFAULT_HOMEPAGE_CONTENT).success,true);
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
