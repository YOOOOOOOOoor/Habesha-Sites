import assert from "node:assert/strict";
import { once } from "node:events";
import { test } from "node:test";
import type { Express } from "express";
import type { DatabaseClient, ManagedDatabasePool } from "../../database/pool.js";
import type { QueryResult } from "pg";
import { createApp } from "../../app.js";
import { DEFAULT_HOMEPAGE_CONTENT } from "@habesha/contracts";
import { createHash } from "node:crypto";
import { createSessionCsrfToken } from "../../auth/sessionService.js";
import { GeneratedTemplateDesignConfigSchema, normalizeGeneratedTemplateDesignConfig } from "@habesha/contracts";
import { homepageExampleInputSchema } from "./homepage.routes.js";

const designConfig = GeneratedTemplateDesignConfigSchema.parse({
  palette:{primary:"#176b4e",secondary:"#b7793e",background:"#fbfaf6",surface:"#ffffff",text:"#202923",mutedText:"#68746b",accent:"#c98244",border:"#e4e6dc"},
  typography:{preset:"editorial-serif",scale:"balanced",headingWeight:"medium"},
  globalStyle:{mode:"light",tone:"editorial",density:"balanced",sectionSpacing:"comfortable",contentWidth:"standard"},
  header:{alignment:"left",surface:"solid",navigationStyle:"links"},hero:{layout:"split",imagePosition:"right",textAlignment:"left",overlay:"none"},
  menu:{presentation:"cards",columns:2,priceAlignment:"trailing",imagePlacement:"top",categoryNavigation:"tabs"},about:{layout:"split",imagePosition:"left",textAlignment:"left"},
  gallery:{presentation:"grid",columns:3,imageShape:"landscape"},contact:{layout:"split",alignment:"left",mapAction:"button"},
  footer:{presentation:"columns",divider:"solid"},cards:{style:"soft",radius:"rounded"},
  responsive:{breakpoint:"standard",mobileNavigation:"drawer",mobileHeroOrder:"image-first",mobileMenuColumns:1},
});

test("homepage example records accept only public HTTP and HTTPS destinations",()=>{
  const valid={displayName:"Cafe",websiteUrl:"https://example.test",previewMediaId:"8fb26f31-7f6c-4da7-8e1d-e37f19fb0810",description:null,displayOrder:0,enabled:true};
  assert.equal(homepageExampleInputSchema.safeParse(valid).success,true);
  for(const websiteUrl of ["javascript:alert(1)","data:text/html,hello","ftp://example.test","https://user:pass@example.test"])assert.equal(homepageExampleInputSchema.safeParse({...valid,websiteUrl}).success,false);
});

test("public homepage website examples query returns enabled rows only in configured order",async()=>{
  const client:DatabaseClient={async query<Row extends Record<string,unknown>=Record<string,unknown>>(sql:string){assert.match(sql,/WHERE example\.enabled/u);assert.match(sql,/ORDER BY example\.display_order/u);return {rows:[{id:"8fb26f31-7f6c-4da7-8e1d-e37f19fb0810",displayName:"Public Cafe",websiteUrl:"https://example.test",imageUrl:"/media/8fb26f31-7f6c-4da7-8e1d-e37f19fb0811",description:null,displayOrder:0}],rowCount:1} as unknown as QueryResult<Row>;},release(){}};
  const pool:ManagedDatabasePool={async connect(){return client;},async end(){}};
  await withServer(createApp({databasePoolProvider:()=>pool}),async url=>{const response=await fetch(`${url}/api/v1/public/homepage/examples`);assert.equal(response.status,200);assert.match(response.headers.get("cache-control")??"",/max-age=60/u);const body=await response.json() as {data:Array<{displayName:string}>};assert.deepEqual(body.data.map(item=>item.displayName),["Public Cafe"]);});
});

async function withServer(app: Express, run: (url: string) => Promise<void>) {
  const server=app.listen(0,"127.0.0.1"); await once(server,"listening"); const address=server.address(); assert.ok(address&&typeof address==="object");
  try { await run(`http://127.0.0.1:${address.port}`); } finally { await new Promise<void>((resolve,reject)=>server.close(error=>error?reject(error):resolve())); }
}

test("public homepage settings expose only the selected registered demo template", async()=>{
  // Only selectable Café & Bakery designs can be the homepage demo; a retired stored value falls back to the default.
  for (const [settingValue,expected] of [["cafe-heritage","cafe-heritage"],["ethiopian-heritage","modern-editorial"]] as const) {
  const client:DatabaseClient={async query<Row extends Record<string,unknown>=Record<string,unknown>>(sql:string){ assert.match(sql,/platform_homepage_settings/u); return {rows:[{setting_value:settingValue}],rowCount:1} as unknown as QueryResult<Row>; },release(){}};
  const pool:ManagedDatabasePool={async connect(){return client;},async end(){}};
  await withServer(createApp({databasePoolProvider:()=>pool}),async url=>{
    const response=await fetch(`${url}/api/v1/public/homepage/demo-template`); assert.equal(response.status,200);
    assert.deepEqual(await response.json(),{success:true,data:{templateId:expected}});
  });
  }
});

test("public homepage content returns the seeded public fields and omits internal admin data",async()=>{
  const client:DatabaseClient={async query<Row extends Record<string,unknown>=Record<string,unknown>>(sql:string){assert.match(sql,/homepage_content/u);return {rows:[{homepage_content:DEFAULT_HOMEPAGE_CONTENT,setting_value:"modern-editorial"}],rowCount:1} as unknown as QueryResult<Row>;},release(){}};
  const pool:ManagedDatabasePool={async connect(){return client;},async end(){}};
  await withServer(createApp({databasePoolProvider:()=>pool}),async url=>{
    const response=await fetch(`${url}/api/v1/public/homepage/content`);assert.equal(response.status,200);
    const body=await response.json() as {success:boolean;data:Record<string,unknown>};assert.equal(body.success,true);
    assert.deepEqual(Object.keys(body.data).sort(),["contact","demo","examples","faq","features","footer","hero","pricing","sections","steps"]);
    assert.equal(body.data.demo&&typeof body.data.demo,"object");
    assert.equal("audit" in body.data,false);assert.equal("overrides" in body.data,false);
  });
});

test("homepage configuration mutations require platform-admin authentication",async()=>{
  const pool={async connect(){throw new Error("Unauthenticated requests must not query the database.");},async end(){}} as ManagedDatabasePool;
  await withServer(createApp({databasePoolProvider:()=>pool}),async url=>{
    const response=await fetch(`${url}/api/v1/admin/homepage/demo-template`,{method:"PUT",headers:{"Content-Type":"application/json",Origin:"http://localhost:4173"},body:JSON.stringify({templateId:"minimal-cafe",reason:"Reviewed"})});
    assert.equal(response.status,401);
  });
});

test("an administrator saves a section through the database and the public homepage reads the saved copy",async()=>{
  const secret="c".repeat(43);const secretHash=createHash("sha256").update(secret).digest("hex");
  let content=structuredClone(DEFAULT_HOMEPAGE_CONTENT);let templateId="modern-editorial";const statements:string[]=[];
  const client:DatabaseClient={async query<Row extends Record<string,unknown>=Record<string,unknown>>(sql:string,values?:unknown[]){
    statements.push(sql);
    if(sql.startsWith("WITH touched AS"))return {rows:[{id:"50b0d584-7be4-4b75-8d92-cb6077a68741",secret_hash:secretHash,expires_at:new Date(Date.now()+60_000),created_at:new Date(),last_seen_at:new Date(),user_id:"fa23bc30-16a3-4888-93c7-c89d62b4f518",email:"admin@example.test",display_name:"Admin",platform_role:"admin"}],rowCount:1} as unknown as QueryResult<Row>;
    if(sql.startsWith("SELECT homepage_content"))return {rows:[{homepage_content:content,setting_value:templateId}],rowCount:1} as unknown as QueryResult<Row>;
    if(sql.startsWith("UPDATE public.platform_homepage_settings")){content=JSON.parse(String(values?.[0])) as typeof content;templateId=String(values?.[1]);return {rows:[],rowCount:1} as unknown as QueryResult<Row>;}
    return {rows:[],rowCount:1} as unknown as QueryResult<Row>;
  },release(){}};
  const pool:ManagedDatabasePool={async connect(){return client;},async end(){}};
  await withServer(createApp({databasePoolProvider:()=>pool}),async url=>{
    const response=await fetch(`${url}/api/v1/admin/homepage/content/hero`,{method:"PUT",headers:{"Content-Type":"application/json",Origin:"http://localhost:4173",cookie:`habesha_session=${secret}`,"x-csrf-token":createSessionCsrfToken({id:"50b0d584-7be4-4b75-8d92-cb6077a68741",secretHash})},body:JSON.stringify({content:{...content.hero,heading:"A new public headline"},reason:"Homepage refresh"})});
    assert.equal(response.status,200);
    const publicResponse=await fetch(`${url}/api/v1/public/homepage/content`);const body=await publicResponse.json() as {data:{hero:{heading:string}}};assert.equal(body.data.hero.heading,"A new public headline");
    assert.ok(statements.some(sql=>sql.startsWith("UPDATE public.platform_homepage_settings")));
    assert.equal(statements.some(sql=>/UPDATE public\.(websites|website_drafts|website_versions)/u.test(sql)),false);
  });
});

test("homepage section writes reject invalid contact data server-side",async()=>{
  const secret="d".repeat(43);const secretHash=createHash("sha256").update(secret).digest("hex");
  const client:DatabaseClient={async query<Row extends Record<string,unknown>=Record<string,unknown>>(sql:string){if(sql.startsWith("WITH touched AS"))return {rows:[{id:"50b0d584-7be4-4b75-8d92-cb6077a68741",secret_hash:secretHash,expires_at:new Date(Date.now()+60_000),created_at:new Date(),last_seen_at:new Date(),user_id:"fa23bc30-16a3-4888-93c7-c89d62b4f518",email:"admin@example.test",display_name:"Admin",platform_role:"admin"}],rowCount:1} as unknown as QueryResult<Row>;throw new Error("Invalid data must be rejected before database writes.");},release(){}};
  const pool:ManagedDatabasePool={async connect(){return client;},async end(){}};
  await withServer(createApp({databasePoolProvider:()=>pool}),async url=>{
    const response=await fetch(`${url}/api/v1/admin/homepage/content/contact`,{method:"PUT",headers:{"Content-Type":"application/json",Origin:"http://localhost:4173",cookie:`habesha_session=${secret}`,"x-csrf-token":createSessionCsrfToken({id:"50b0d584-7be4-4b75-8d92-cb6077a68741",secretHash})},body:JSON.stringify({content:{...DEFAULT_HOMEPAGE_CONTENT.contact,email:"bad"},reason:"Test"})});
    assert.equal(response.status,400);
  });
});

test("public homepage demo resolves the saved generated configuration",async()=>{
  const client:DatabaseClient={async query<Row extends Record<string,unknown>=Record<string,unknown>>(sql:string){
    assert.match(sql,/LEFT JOIN public\.generated_cafe_templates/u);
    assert.doesNotMatch(sql,/platform_template_visibility/u,"current homepage selection remains renderable if its template is hidden later");
    assert.match(sql,/settings\.setting_key='demo_template_id'/u);
    assert.match(sql,/generated_template\.design_config/u);
    return {rows:[{setting_value:null,generated_template_id:"generated-demo-roastery",design_config:designConfig}],rowCount:1} as unknown as QueryResult<Row>;
  },release(){}};
  const pool:ManagedDatabasePool={async connect(){return client;},async end(){}};
  await withServer(createApp({databasePoolProvider:()=>pool}),async url=>{
    const response=await fetch(`${url}/api/v1/public/homepage/demo-template`);
    assert.equal(response.status,200);
    assert.deepEqual(await response.json(),{success:true,data:{templateId:"modern-editorial",generatedTemplateId:"generated-demo-roastery",designConfig:normalizeGeneratedTemplateDesignConfig(designConfig)}});
  });
});

test("public homepage normalizes legacy generated JSONB fields using the same compatibility rules as the template repository", async () => {
  const legacyConfig = structuredClone(designConfig) as unknown as { menu: Record<string, unknown> };
  legacyConfig.menu.presentation = "cards";
  delete legacyConfig.menu.imagePlacement;
  delete legacyConfig.menu.categoryNavigation;
  assert.equal(GeneratedTemplateDesignConfigSchema.safeParse(legacyConfig).success, false, "the old raw public parse failed on this supported stored config version");
  const expected = normalizeGeneratedTemplateDesignConfig(legacyConfig);
  const client: DatabaseClient = { async query<Row extends Record<string, unknown> = Record<string, unknown>>(sql: string) {
    assert.match(sql, /generated_template\.design_config/u);
    return { rows: [{ setting_value: null, generated_template_id: "generated-demo-roastery", design_config: legacyConfig }], rowCount: 1 } as unknown as QueryResult<Row>;
  }, release() {} };
  const pool: ManagedDatabasePool = { async connect() { return client; }, async end() {} };
  await withServer(createApp({ databasePoolProvider: () => pool }), async (url) => {
    const response = await fetch(`${url}/api/v1/public/homepage/demo-template`);
    assert.equal(response.status, 200);
    const body = await response.json() as { data: { generatedTemplateId: string; designConfig: unknown } };
    assert.equal(body.data.generatedTemplateId, "generated-demo-roastery");
    assert.deepEqual(body.data.designConfig, expected);
    assert.equal((body.data.designConfig as typeof designConfig).menu.presentation, "image-card");
    assert.equal((body.data.designConfig as typeof designConfig).menu.imagePlacement, "top");
    assert.equal((body.data.designConfig as typeof designConfig).menu.categoryNavigation, "tabs");
  });
});

test("public generated demo returns safe specific errors for missing rows and invalid stored configuration", async () => {
  for (const testCase of [
    { name: "missing generated template row", row: { setting_value: null, generated_template_id: "generated-demo-roastery", design_config: null }, status: 404, code: "GENERATED_TEMPLATE_NOT_FOUND" },
    { name: "invalid stored design config", row: { setting_value: null, generated_template_id: "generated-demo-roastery", design_config: { unexpected: true } }, status: 500, code: "GENERATED_TEMPLATE_CONFIGURATION_INVALID" },
  ]) {
    const client: DatabaseClient = { async query<Row extends Record<string, unknown> = Record<string, unknown>>(sql: string) {
      assert.match(sql, /LEFT JOIN public\.generated_cafe_templates/u);
      return { rows: [testCase.row], rowCount: 1 } as unknown as QueryResult<Row>;
    }, release() {} };
    const pool: ManagedDatabasePool = { async connect() { return client; }, async end() {} };
    await withServer(createApp({ databasePoolProvider: () => pool }), async (url) => {
      const response = await fetch(`${url}/api/v1/public/homepage/demo-template`);
      const body = await response.json() as { success: boolean; code: string; message: string };
      assert.equal(response.status, testCase.status, testCase.name);
      assert.equal(body.success, false, testCase.name);
      assert.equal(body.code, testCase.code, testCase.name);
      assert.match(body.message, /selected generated homepage demonstration/u);
      assert.doesNotMatch(JSON.stringify(body), /unexpected|palette|ZodError/u);
    });
  }
});

test("admin can select a visible generated draft for the homepage demo with audit and no customer assignment writes",async()=>{
  const secret="e".repeat(43);const secretHash=createHash("sha256").update(secret).digest("hex");
  const statements:string[]=[];
  const client:DatabaseClient={async query<Row extends Record<string,unknown>=Record<string,unknown>>(sql:string){
    statements.push(sql);
    if(sql.startsWith("WITH touched AS"))return {rows:[{id:"50b0d584-7be4-4b75-8d92-cb6077a68741",secret_hash:secretHash,expires_at:new Date(Date.now()+60_000),created_at:new Date(),last_seen_at:new Date(),user_id:"fa23bc30-16a3-4888-93c7-c89d62b4f518",email:"admin@example.test",display_name:"Admin",platform_role:"admin"}],rowCount:1} as unknown as QueryResult<Row>;
    if(sql.startsWith("SELECT setting_value,generated_template_id FROM public.platform_homepage_settings"))return {rows:[{setting_value:"modern-editorial",generated_template_id:null}],rowCount:1} as unknown as QueryResult<Row>;
    if(sql.startsWith("SELECT template.status,visibility.is_visible"))return {rows:[{status:"draft",is_visible:true}],rowCount:1} as unknown as QueryResult<Row>;
    return {rows:[],rowCount:1} as unknown as QueryResult<Row>;
  },release(){}};
  const pool:ManagedDatabasePool={async connect(){return client;},async end(){}};
  await withServer(createApp({databasePoolProvider:()=>pool}),async url=>{
    const response=await fetch(`${url}/api/v1/admin/homepage/demo-template`,{method:"PUT",headers:{"Content-Type":"application/json",Origin:"http://localhost:4173",cookie:`habesha_session=${secret}`,"x-csrf-token":createSessionCsrfToken({id:"50b0d584-7be4-4b75-8d92-cb6077a68741",secretHash})},body:JSON.stringify({generatedTemplateId:"generated-demo-roastery",reason:"Reviewed generated demo"})});
    assert.equal(response.status,200);
    assert.deepEqual((await response.json() as {data:unknown}).data,{templateId:"modern-editorial",generatedTemplateId:"generated-demo-roastery"});
    assert.ok(statements.some(sql=>sql.includes("generated_template_id=EXCLUDED.generated_template_id")));
    assert.ok(statements.some(sql=>sql.startsWith("INSERT INTO public.platform_homepage_setting_audit_events")));
    assert.equal(statements.some(sql=>/UPDATE public\.(websites|website_drafts|website_versions)/u.test(sql)),false);
  });
});

test("homepage demo switching stores exactly one active built-in or generated reference", async () => {
  const secret = "h".repeat(43); const secretHash = createHash("sha256").update(secret).digest("hex");
  let settingValue: string | null = "modern-editorial"; let generatedTemplateId: string | null = null; let homepageContent = structuredClone(DEFAULT_HOMEPAGE_CONTENT);
  const client: DatabaseClient = {
    async query<Row extends Record<string, unknown> = Record<string, unknown>>(sql: string, values?: unknown[]) {
      if (sql.startsWith("WITH touched AS")) return { rows: [{ id: "50b0d584-7be4-4b75-8d92-cb6077a68741", secret_hash: secretHash, expires_at: new Date(Date.now() + 60_000), created_at: new Date(), last_seen_at: new Date(), user_id: "fa23bc30-16a3-4888-93c7-c89d62b4f518", email: "admin@example.test", display_name: "Admin", platform_role: "admin" }], rowCount: 1 } as unknown as QueryResult<Row>;
      if (sql.startsWith("SELECT setting_value,generated_template_id FROM public.platform_homepage_settings")) return { rows: [{ setting_value: settingValue, generated_template_id: generatedTemplateId }], rowCount: 1 } as unknown as QueryResult<Row>;
      if (sql.startsWith("SELECT homepage_content,setting_value,generated_template_id FROM public.platform_homepage_settings")) return { rows: [{ homepage_content: homepageContent, setting_value: settingValue, generated_template_id: generatedTemplateId }], rowCount: 1 } as unknown as QueryResult<Row>;
      if (sql.startsWith("SELECT template.status,visibility.is_visible")) return { rows: [{ status: "draft", is_visible: true }], rowCount: 1 } as unknown as QueryResult<Row>;
      if (sql.startsWith("SELECT is_visible FROM public.platform_template_visibility")) return { rows: [{ is_visible: true }], rowCount: 1 } as unknown as QueryResult<Row>;
      if (sql.startsWith("INSERT INTO public.platform_homepage_settings")) { settingValue = values?.[0] as string | null; generatedTemplateId = values?.[1] as string | null; return { rows: [], rowCount: 1 } as unknown as QueryResult<Row>; }
      if (sql.startsWith("UPDATE public.platform_homepage_settings")) { homepageContent = JSON.parse(String(values?.[0])) as typeof homepageContent; settingValue = values?.[1] as string | null; generatedTemplateId = values?.[2] as string | null; return { rows: [], rowCount: 1 } as unknown as QueryResult<Row>; }
      return { rows: [], rowCount: 1 } as unknown as QueryResult<Row>;
    }, release() {},
  };
  const pool: ManagedDatabasePool = { async connect() { return client; }, async end() {} };
  await withServer(createApp({ databasePoolProvider: () => pool }), async (url) => {
    const headers = { "Content-Type": "application/json", Origin: "http://localhost:4173", cookie: `habesha_session=${secret}`, "x-csrf-token": createSessionCsrfToken({ id: "50b0d584-7be4-4b75-8d92-cb6077a68741", secretHash }) };
    const select = async (selection: object) => fetch(`${url}/api/v1/admin/homepage/demo-template`, { method: "PUT", headers, body: JSON.stringify({ ...selection, reason: "Switch demo design" }) });
    for (const choice of [
      { generatedTemplateId: "generated-demo-roastery" },
      { templateId: "cafe-heritage" },
      { generatedTemplateId: "generated-demo-roastery" },
      { templateId: "butter-crumb" },
    ]) {
      const response = await select(choice); assert.equal(response.status, 200);
      if ("generatedTemplateId" in choice) { assert.equal(settingValue, null); assert.equal(generatedTemplateId, choice.generatedTemplateId); }
      else { assert.equal(settingValue, choice.templateId); assert.equal(generatedTemplateId, null); }
    }
    // Retired Café & Bakery designs are no longer selectable as the homepage demo.
    const retired = await select({ templateId: "ethiopian-heritage" }); assert.equal(retired.status, 400);
    assert.equal(settingValue, "butter-crumb");
    const sectionResponse = await fetch(`${url}/api/v1/admin/homepage/content/demo`, { method: "PUT", headers, body: JSON.stringify({ content: { templateId: "modern-editorial", generatedTemplateId: "generated-demo-roastery" }, reason: "Select generated demo from content editor" }) });
    assert.equal(sectionResponse.status, 200);
    assert.equal(settingValue, null);
    assert.equal(generatedTemplateId, "generated-demo-roastery");
  });
});

test("saved demo selection round-trips through admin and public reads with generated configuration intact", async () => {
  const secret = "j".repeat(43); const secretHash = createHash("sha256").update(secret).digest("hex");
  const adminId = "50b0d584-7be4-4b75-8d92-cb6077a68741";
  let settingValue: string | null = "modern-editorial";
  let generatedTemplateId: string | null = null;
  let homepageContent = structuredClone(DEFAULT_HOMEPAGE_CONTENT);
  let visibility = true;
  let settingExists = true;
  const client: DatabaseClient = {
    async query<Row extends Record<string, unknown> = Record<string, unknown>>(sql: string, values?: unknown[]) {
      if (sql.startsWith("WITH touched AS")) return { rows: [{ id: adminId, secret_hash: secretHash, expires_at: new Date(Date.now() + 60_000), created_at: new Date(), last_seen_at: new Date(), user_id: "fa23bc30-16a3-4888-93c7-c89d62b4f518", email: "admin@example.test", display_name: "Admin", platform_role: "admin" }], rowCount: 1 } as unknown as QueryResult<Row>;
      if (sql.startsWith("SELECT homepage_content,setting_value,generated_template_id")) return { rows: settingExists ? [{ homepage_content: homepageContent, setting_value: settingValue, generated_template_id: generatedTemplateId }] : [], rowCount: settingExists ? 1 : 0 } as unknown as QueryResult<Row>;
      if (sql.startsWith("SELECT template.status,visibility.is_visible")) return { rows: [{ status: "draft", is_visible: visibility }], rowCount: 1 } as unknown as QueryResult<Row>;
      if (sql.startsWith("SELECT is_visible FROM public.platform_template_visibility")) return { rows: [{ is_visible: visibility }], rowCount: 1 } as unknown as QueryResult<Row>;
      if (sql.startsWith("UPDATE public.platform_homepage_settings")) {
        homepageContent = JSON.parse(String(values?.[0])) as typeof homepageContent;
        settingValue = values?.[1] as string | null;
        generatedTemplateId = values?.[2] as string | null;
        settingExists = true;
        return { rows: [], rowCount: 1 } as unknown as QueryResult<Row>;
      }
      if (sql.includes("LEFT JOIN public.generated_cafe_templates")) {
        assert.doesNotMatch(sql, /platform_template_visibility/u, "an already selected template must remain public after it is hidden");
        return { rows: settingExists ? [{ setting_value: settingValue, generated_template_id: generatedTemplateId, design_config: generatedTemplateId ? designConfig : null }] : [], rowCount: settingExists ? 1 : 0 } as unknown as QueryResult<Row>;
      }
      return { rows: [], rowCount: 1 } as unknown as QueryResult<Row>;
    }, release() {},
  };
  const pool: ManagedDatabasePool = { async connect() { return client; }, async end() {} };
  await withServer(createApp({ databasePoolProvider: () => pool }), async (url) => {
    const headers = { "Content-Type": "application/json", Origin: "http://localhost:4173", cookie: `habesha_session=${secret}`, "x-csrf-token": createSessionCsrfToken({ id: adminId, secretHash }) };
    const save = async (content: object) => {
      const response = await fetch(`${url}/api/v1/admin/homepage/content/demo`, { method: "PUT", headers, body: JSON.stringify({ content, reason: "Verify public demo selection" }) });
      assert.equal(response.status, 200);
    };
    const readAdmin = async () => {
      const response = await fetch(`${url}/api/v1/admin/homepage/content`, { headers }); assert.equal(response.status, 200);
      return (await response.json() as { data: typeof homepageContent }).data.demo;
    };
    const readPublic = async () => {
      const contentResponse = await fetch(`${url}/api/v1/public/homepage/content`); assert.equal(contentResponse.status, 200);
      const content = (await contentResponse.json() as { data: typeof homepageContent }).data;
      const demoResponse = await fetch(`${url}/api/v1/public/homepage/demo-template`); assert.equal(demoResponse.status, 200);
      return { content: content.demo, renderer: (await demoResponse.json() as { data: { templateId: string; generatedTemplateId?: string; designConfig?: unknown } }).data };
    };

    await save({ templateId: "modern-editorial", generatedTemplateId: "generated-demo-roastery" });
    assert.deepEqual(await readAdmin(), { templateId: "modern-editorial", generatedTemplateId: "generated-demo-roastery" });
    let publicSelection = await readPublic();
    assert.deepEqual(publicSelection.content, { templateId: "modern-editorial", generatedTemplateId: "generated-demo-roastery" });
    assert.equal(publicSelection.renderer.generatedTemplateId, "generated-demo-roastery");
    assert.deepEqual(publicSelection.renderer.designConfig, normalizeGeneratedTemplateDesignConfig(designConfig));

    visibility = false;
    publicSelection = await readPublic();
    assert.equal(publicSelection.renderer.generatedTemplateId, "generated-demo-roastery");
    assert.deepEqual(publicSelection.renderer.designConfig, normalizeGeneratedTemplateDesignConfig(designConfig));

    visibility = true;
    await save({ templateId: "cafe-heritage" });
    assert.deepEqual(await readAdmin(), { templateId: "cafe-heritage" });
    publicSelection = await readPublic();
    assert.deepEqual(publicSelection.content, { templateId: "cafe-heritage" });
    assert.deepEqual(publicSelection.renderer, { templateId: "cafe-heritage" });

    await save({ templateId: "modern-editorial", generatedTemplateId: "generated-demo-roastery" });
    publicSelection = await readPublic();
    assert.equal(publicSelection.renderer.generatedTemplateId, "generated-demo-roastery");
    assert.deepEqual(publicSelection.renderer.designConfig, normalizeGeneratedTemplateDesignConfig(designConfig));

    settingExists = false;
    publicSelection = await readPublic();
    assert.deepEqual(publicSelection.renderer, { templateId: "modern-editorial" }, "the documented default is used only when the database has no explicit built-in or generated selection");
  });
});

test("hidden or archived generated templates cannot become homepage demos",async()=>{
  for(const eligible of [{status:"draft",is_visible:false},{status:"archived",is_visible:true}]){
    const secret="f".repeat(43);const secretHash=createHash("sha256").update(secret).digest("hex");
    const client:DatabaseClient={async query<Row extends Record<string,unknown>=Record<string,unknown>>(sql:string){
      if(sql.startsWith("WITH touched AS"))return {rows:[{id:"50b0d584-7be4-4b75-8d92-cb6077a68741",secret_hash:secretHash,expires_at:new Date(Date.now()+60_000),created_at:new Date(),last_seen_at:new Date(),user_id:"fa23bc30-16a3-4888-93c7-c89d62b4f518",email:"admin@example.test",display_name:"Admin",platform_role:"admin"}],rowCount:1} as unknown as QueryResult<Row>;
      if(sql.startsWith("SELECT setting_value,generated_template_id FROM public.platform_homepage_settings"))return {rows:[{setting_value:"modern-editorial",generated_template_id:null}],rowCount:1} as unknown as QueryResult<Row>;
      if(sql.startsWith("SELECT template.status,visibility.is_visible"))return {rows:[eligible],rowCount:1} as unknown as QueryResult<Row>;
      return {rows:[],rowCount:1} as unknown as QueryResult<Row>;
    },release(){}};
    const pool:ManagedDatabasePool={async connect(){return client;},async end(){}};
    await withServer(createApp({databasePoolProvider:()=>pool}),async url=>{
      const response=await fetch(`${url}/api/v1/admin/homepage/demo-template`,{method:"PUT",headers:{"Content-Type":"application/json",Origin:"http://localhost:4173",cookie:`habesha_session=${secret}`,"x-csrf-token":createSessionCsrfToken({id:"50b0d584-7be4-4b75-8d92-cb6077a68741",secretHash})},body:JSON.stringify({generatedTemplateId:"generated-demo-roastery",reason:"Reviewed"})});
      assert.equal(response.status,409);
    });
  }
});
