import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { createServer, type Server } from "node:http";
import { test } from "node:test";
import type { QueryResult } from "pg";
import { env } from "../../config/env.js";
import type { DatabaseClient, ManagedDatabasePool } from "../../database/pool.js";
import { createSessionCsrfToken } from "../../auth/sessionService.js";
import { createApp } from "../../app.js";
import { createInitialCafeWebsiteContent } from "@habesha/contracts";

const sessionSecret = Buffer.alloc(32, 12).toString("base64url");
const session = {
  id: "b7d9e515-e03e-4eaf-a273-e29590a6fa91",
  secretHash: createHash("sha256").update(sessionSecret).digest("hex"),
  expiresAt: new Date(Date.now() + 60_000),
  admin: {
    id: "6a60172d-8516-4e4d-a866-a3fb2bb143b2",
    email: "admin@example.test",
    displayName: "Platform Admin",
    platformRole: "admin" as const,
  },
};

async function withServer<T>(app: ReturnType<typeof createApp>, operation: (baseUrl: string) => Promise<T>): Promise<T> {
  const server: Server = createServer(app);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Test server did not bind a TCP port.");
  try {
    return await operation(`http://127.0.0.1:${address.port}`);
  } finally {
    server.close();
    await once(server, "close");
  }
}

function createTestPool(options: { missingDraft?: boolean; role?: "admin" | "client" } = {}) {
  const sqlCalls: string[] = [];
  const activityActors: string[] = [];
  let websiteStatus: "active" | "suspended" = "active";
  const client: DatabaseClient = {
    async query<Row extends Record<string, unknown> = Record<string, unknown>>(sql: string, values?: unknown[]) {
      sqlCalls.push(sql);
      if (sql.startsWith("WITH touched AS")) {
        return { rows: [{
          id: session.id,
          secret_hash: session.secretHash,
          expires_at: session.expiresAt,
          user_id: session.admin.id,
          email: session.admin.email,
          display_name: session.admin.displayName,
          platform_role: options.role ?? "admin",
          should_touch: false,
        }], rowCount: 1 } as unknown as QueryResult<Row>;
      }
      if (["BEGIN", "COMMIT", "ROLLBACK"].includes(sql)) return { rows: [], rowCount: 0 } as unknown as QueryResult<Row>;
      if (sql.startsWith("SELECT id, slug, status, expires_at, created_at, updated_at") && options.missingDraft) {
        return { rows: [{
          id: "8fb26f31-7f6c-4da7-8e1d-e37f19fb0810", slug: "legacy-site", status: websiteStatus,
          expires_at: null, created_at: new Date(), updated_at: new Date(), lifecycle_state: websiteStatus,
        }], rowCount: 1 } as unknown as QueryResult<Row>;
      }
      if (sql.startsWith("SELECT revision, content FROM public.website_drafts")) return { rows: [], rowCount: 0 } as unknown as QueryResult<Row>;
      if (sql.startsWith("UPDATE public.websites SET status") && options.missingDraft) {
        websiteStatus = values?.[1] as "active" | "suspended";
        return { rows: [{
          id: "8fb26f31-7f6c-4da7-8e1d-e37f19fb0810", slug: "legacy-site", status: values?.[1],
          expires_at: null, created_at: new Date(), updated_at: new Date(), lifecycle_state: values?.[1] === "suspended" ? "suspended" : "active",
        }], rowCount: 1 } as unknown as QueryResult<Row>;
      }
      if (sql.startsWith("INSERT INTO public.websites")) {
        const [id, slug, expiresAt] = values as [string, string, string | null];
        const timestamp = new Date();
        return { rows: [{ id, slug, status: "active", expires_at: expiresAt ? new Date(expiresAt) : null, created_at: timestamp, updated_at: timestamp, lifecycle_state: "active" }], rowCount: 1 } as unknown as QueryResult<Row>;
      }
      if (sql.startsWith("INSERT INTO public.website_drafts")) return { rows: [{ revision: 1, updated_at: new Date() }], rowCount: 1 } as unknown as QueryResult<Row>;
      if (sql.startsWith("INSERT INTO public.activity_events")) {
        activityActors.push(String(values?.[2]));
        return { rows: [], rowCount: 1 } as unknown as QueryResult<Row>;
      }
      if (sql.startsWith("SELECT site.id, site.slug, draft.content,")) return { rows: [], rowCount: 0 } as unknown as QueryResult<Row>;
      if (sql.startsWith("SELECT site.id, site.slug, site.status") && options.missingDraft) {
        return { rows: [{
          id: "8fb26f31-7f6c-4da7-8e1d-e37f19fb0810", slug: "legacy-site", status: "active",
          expires_at: null, created_at: new Date(), updated_at: new Date(), revision: null,
          draft_content: null, business_name: null, lifecycle_state: "active",
        }], rowCount: 1 } as unknown as QueryResult<Row>;
      }
      if (sql.startsWith("SELECT EXISTS (SELECT 1 FROM public.websites") && options.missingDraft) {
        return { rows: [{ exists: true }], rowCount: 1 } as unknown as QueryResult<Row>;
      }
      if (sql.includes("count(*)::int AS total") && sql.includes("WHERE ($1::text")) return { rows: [{ total: 0 }], rowCount: 1 } as unknown as QueryResult<Row>;
      if (sql.startsWith("SELECT count(*)::int AS total")) return { rows: [{ total: 0, active: 0, suspended: 0, expired: 0 }], rowCount: 1 } as unknown as QueryResult<Row>;
      return { rows: [], rowCount: 0 } as unknown as QueryResult<Row>;
    },
    release() {},
  };
  const pool: ManagedDatabasePool = { async connect() { return client; }, async end() {} };
  return { pool, sqlCalls, activityActors };
}

function createMembershipAccessPool(role:"owner"|"editor"|"viewer", ownerActive:boolean, requestingUserActive=true, subscriptionState="active") {
  const calls:string[]=[];
  const teamUserId="10000000-0000-4000-8000-000000000001";
  const ownerId="20000000-0000-4000-8000-000000000002";
  const client:DatabaseClient={async query<Row extends Record<string,unknown>=Record<string,unknown>>(sql:string){
    calls.push(sql);
    if(sql.startsWith("WITH touched AS")) return {rows:requestingUserActive?[{id:"team-session",secret_hash:createHash("sha256").update(sessionSecret).digest("hex"),expires_at:new Date(Date.now()+60_000),user_id:teamUserId,email:"member@example.test",display_name:"Team Member",platform_role:"client",created_at:new Date(),account_created_at:new Date()}]:[],rowCount:requestingUserActive?1:0} as unknown as QueryResult<Row>;
    if(sql.startsWith("SELECT membership.role, owner.user_id AS owner_id")) return {rows:[{role,owner_id:ownerId}],rowCount:1} as unknown as QueryResult<Row>;
    if(["BEGIN","COMMIT","ROLLBACK"].includes(sql)) return {rows:[],rowCount:0} as unknown as QueryResult<Row>;
    if(sql.startsWith("SELECT acquisition_type")) return {rows:[{acquisition_type:"self_service",subscription_state:subscriptionState,subscription_started_at:new Date(),subscription_expires_at:null,trial_state:"none",trial_started_at:null,trial_expires_at:null,trial_duration_seconds:null,trial_plan_key:null,trial_configuration_version_id:null,trial_ended_at:null,editing_access_enabled:true,account_active:ownerActive,subscription_expired:false,subscription_grace_ended:false,trial_expired:false}],rowCount:1} as unknown as QueryResult<Row>;
    if(sql.includes("LEFT JOIN public.website_drafts AS draft")&&!sql.includes("FOR UPDATE OF site, draft")) return {rows:[{id:"30000000-0000-4000-8000-000000000003",slug:"luna-cafe",status:"active",expires_at:null,updated_at:new Date(),revision:1,draft_content:createInitialCafeWebsiteContent({slug:"luna-cafe",businessName:"Luna Cafe",description:"Coffee."}),lifecycle_state:"active"}],rowCount:1} as unknown as QueryResult<Row>;
    return {rows:[],rowCount:0} as unknown as QueryResult<Row>;
  },release(){}};
  const pool={async connect(){return client;},async end(){}} as ManagedDatabasePool;
  return {pool,calls,teamUserId,ownerId};
}

test("websites require an active admin session and unsafe requests require the session CSRF token", async () => {
  const fake = createTestPool();
  const app = createApp({ databasePoolProvider: () => fake.pool });
  await withServer(app, async (baseUrl) => {
    const anonymous = await fetch(`${baseUrl}/api/v1/websites`);
    assert.equal(anonymous.status, 401);

    const missingCsrf = await fetch(`${baseUrl}/api/v1/websites`, {
      method: "POST",
      headers: {
        origin: env.CORS_ORIGIN,
        cookie: `habesha_session=${sessionSecret}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ slug: "luna-cafe", businessName: "Luna Cafe", description: "Coffee." }),
    });
    assert.equal(missingCsrf.status, 403);
    assert.equal(fake.sqlCalls.some((sql) => sql.startsWith("INSERT INTO public.websites")), false);

    const authorized = await fetch(`${baseUrl}/api/v1/websites?status=all&page=1&pageSize=10`, {
      headers: { cookie: `habesha_session=${sessionSecret}` },
    });
    assert.equal(authorized.status, 200);
    const body = await authorized.json() as { success: boolean; data: { items: unknown[]; summary: { total: number } } };
    assert.equal(body.success, true);
    assert.deepEqual(body.data.items, []);
    assert.equal(body.data.summary.total, 0);

    const health = await fetch(`${baseUrl}/api/v1/health`);
    assert.equal(health.status, 200);
  });
});

test("suspended owners' website routes reject separate editor and viewer accounts without disabling those users",async()=>{
  for(const role of ["editor","viewer"] as const){
    const fake=createMembershipAccessPool(role,false);
    const app=createApp({databasePoolProvider:()=>fake.pool});
    await withServer(app,async(baseUrl)=>{
      const response=await fetch(`${baseUrl}/api/v1/websites/30000000-0000-4000-8000-000000000003/access`,{headers:{cookie:`habesha_session=${sessionSecret}`}});
      assert.equal(response.status,404,`${role} cannot distinguish an inaccessible website from a missing one`);
      const preview=await fetch(`${baseUrl}/api/v1/websites/30000000-0000-4000-8000-000000000003/content`,{headers:{cookie:`habesha_session=${sessionSecret}`}});
      assert.equal(preview.status,404,`${role} cannot load a suspended owner's draft for private preview`);
      assert.ok(fake.calls.some(sql=>sql.startsWith("WITH touched AS")),"the separate team-member account remains authenticated and active");
      assert.ok(fake.calls.some(sql=>sql.startsWith("SELECT acquisition_type")&&sql.includes("customer.is_active AS account_active")),"the authorization decision resolves the distinct website owner");
      assert.equal(fake.calls.some(sql=>sql.startsWith("SELECT site.id, site.slug, site.status")),false,"website details are not loaded after owner suspension is detected");
    });
  }
});

test("active editors can load a self-service unpaid owner's saved draft for private preview",async()=>{
  const fake=createMembershipAccessPool("editor",true,true,"awaiting_payment");
  const app=createApp({databasePoolProvider:()=>fake.pool});
  await withServer(app,async(baseUrl)=>{
    const response=await fetch(`${baseUrl}/api/v1/websites/30000000-0000-4000-8000-000000000003/content`,{headers:{cookie:`habesha_session=${sessionSecret}`}});
    assert.equal(response.status,200);
    const body=await response.json() as {data:{content:{businessName:string};revision:number}};
    assert.equal(body.data.content.businessName,"Luna Cafe");assert.equal(body.data.revision,1);
    assert.ok(fake.calls.some(sql=>sql.startsWith("SELECT acquisition_type")&&sql.includes("customer.is_active AS account_active")));
  });
});

test("a suspended customer's own session cannot access customer APIs",async()=>{
  const fake=createMembershipAccessPool("editor",false,false);
  const app=createApp({databasePoolProvider:()=>fake.pool});
  await withServer(app,async(baseUrl)=>{
    const response=await fetch(`${baseUrl}/api/v1/customer/dashboard`,{headers:{cookie:`habesha_session=${sessionSecret}`}});
    assert.equal(response.status,401);
    assert.ok(fake.calls.some(sql=>sql.startsWith("WITH touched AS")));
  });
});

test("content and media routes reject anonymous access and missing CSRF before writes", async () => {
  const fake = createTestPool();
  const app = createApp({ databasePoolProvider: () => fake.pool });
  await withServer(app, async (baseUrl) => {
    const anonymous = await fetch(`${baseUrl}/api/v1/websites/8fb26f31-7f6c-4da7-8e1d-e37f19fb0810/content`);
    assert.equal(anonymous.status, 401);
    const protectedUpload = await fetch(`${baseUrl}/api/v1/websites/8fb26f31-7f6c-4da7-8e1d-e37f19fb0810/media`, {
      method: "POST",
      headers: { origin: env.CORS_ORIGIN, cookie: `habesha_session=${sessionSecret}`, "content-type": "application/octet-stream" },
      body: Buffer.from("image bytes"),
    });
    assert.equal(protectedUpload.status, 403);
    assert.equal(fake.sqlCalls.some((sql) => sql.startsWith("INSERT INTO public.media_assets") || sql.startsWith("UPDATE public.website_drafts")), false);
  });
});

test("publication routes require an admin session and session CSRF before publication writes", async () => {
  const fake = createTestPool();
  const app = createApp({ databasePoolProvider: () => fake.pool });
  await withServer(app, async (baseUrl) => {
    const path = "/api/v1/websites/8fb26f31-7f6c-4da7-8e1d-e37f19fb0810/publish";
    const anonymousStatus = await fetch(`${baseUrl}/api/v1/websites/8fb26f31-7f6c-4da7-8e1d-e37f19fb0810/publication`);
    assert.equal(anonymousStatus.status, 401);
    const anonymous = await fetch(`${baseUrl}${path}`, { method: "POST", headers: { origin: env.CORS_ORIGIN, "content-type": "application/json" }, body: JSON.stringify({ expectedRevision: 1 }) });
    assert.equal(anonymous.status, 401);
    const noCsrf = await fetch(`${baseUrl}${path}`, {
      method: "POST",
      headers: { origin: env.CORS_ORIGIN, cookie: `habesha_session=${sessionSecret}`, "content-type": "application/json" },
      body: JSON.stringify({ expectedRevision: 1 }),
    });
    assert.equal(noCsrf.status, 403);
    assert.equal(fake.sqlCalls.some((sql) => sql.startsWith("INSERT INTO public.website_versions")), false);
  });
});

test("website request validation returns safe field errors before database writes", async () => {
  const fake = createTestPool();
  const app = createApp({ databasePoolProvider: () => fake.pool });
  await withServer(app, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/v1/websites`, {
      method: "POST",
      headers: {
        origin: env.CORS_ORIGIN,
        cookie: `habesha_session=${sessionSecret}`,
        "x-csrf-token": createSessionCsrfToken(session),
        "content-type": "application/json",
      },
      body: JSON.stringify({ slug: "Invalid Slug", businessName: "", description: "\u0000" }),
    });
    assert.equal(response.status, 400);
    const body = await response.json() as { code: string; details?: Array<{ source: string; path: string[] }> };
    assert.equal(body.code, "VALIDATION_FAILED");
    assert.ok(body.details?.some((detail) => detail.source === "body" && detail.path.includes("slug")));
    assert.ok(body.details?.some((detail) => detail.source === "body" && detail.path.includes("description")));
    assert.equal(fake.sqlCalls.some((sql) => sql.startsWith("INSERT INTO public.websites")), false);
  });
});

test("authenticated admin can create a website with CSRF protection through the API", async () => {
  const fake = createTestPool();
  const app = createApp({ databasePoolProvider: () => fake.pool });
  await withServer(app, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/v1/websites`, {
      method: "POST",
      headers: {
        origin: env.CORS_ORIGIN,
        cookie: `habesha_session=${sessionSecret}`,
        "x-csrf-token": createSessionCsrfToken(session),
        "content-type": "application/json",
      },
      body: JSON.stringify({ slug: "luna-cafe", businessName: "Luna Cafe", description: "Coffee and injera." }),
    });
    assert.equal(response.status, 201);
    const body = await response.json() as { success: boolean; data: { slug: string; businessName: string; revision: number } };
    assert.equal(body.success, true);
    assert.equal(body.data.slug, "luna-cafe");
    assert.equal(body.data.businessName, "Luna Cafe");
    assert.equal(body.data.revision, 1);
    assert.equal(fake.sqlCalls.some((sql) => sql.startsWith("INSERT INTO public.users") || sql.startsWith("INSERT INTO public.website_memberships")), false);
    assert.deepEqual(fake.activityActors, [session.admin.id]);
  });
});

test("customer sessions cannot create websites or access an unassigned website", async () => {
  const fake = createTestPool({ role: "client" });
  const app = createApp({ databasePoolProvider: () => fake.pool });
  await withServer(app, async (baseUrl) => {
    const headers = { origin: env.CORS_ORIGIN, cookie: `habesha_session=${sessionSecret}`, "x-csrf-token": createSessionCsrfToken(session), "content-type": "application/json" };
    const create = await fetch(`${baseUrl}/api/v1/websites`, { method: "POST", headers, body: JSON.stringify({ slug: "customer-attempt", businessName: "Attempt", description: "No." }) });
    assert.equal(create.status, 404);
    const read = await fetch(`${baseUrl}/api/v1/websites/8fb26f31-7f6c-4da7-8e1d-e37f19fb0810`, { headers: { cookie: `habesha_session=${sessionSecret}` } });
    assert.equal(read.status, 404);
    assert.equal(fake.sqlCalls.some((sql) => sql.startsWith("INSERT INTO public.websites") || sql.startsWith("INSERT INTO public.website_drafts")), false);
  });
});

test("a website without a draft returns a safe conflict from its settings endpoint", async () => {
  const fake = createTestPool({ missingDraft: true });
  const app = createApp({ databasePoolProvider: () => fake.pool });
  await withServer(app, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/v1/websites/8fb26f31-7f6c-4da7-8e1d-e37f19fb0810`, {
      headers: { cookie: `habesha_session=${sessionSecret}` },
    });
    assert.equal(response.status, 409);
    const body = await response.json() as { code: string; message: string };
    assert.equal(body.code, "WEBSITE_DRAFT_MISSING");
    assert.match(body.message, /no editable draft/u);
    assert.equal(fake.sqlCalls.some((sql) => sql.startsWith("UPDATE ")), false);
  });
});

test("authenticated admin can suspend a draftless website and receives null draft fields", async () => {
  const fake = createTestPool({ missingDraft: true });
  const app = createApp({ databasePoolProvider: () => fake.pool });
  await withServer(app, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/v1/websites/8fb26f31-7f6c-4da7-8e1d-e37f19fb0810/status`, {
      method: "PATCH",
      headers: {
        origin: env.CORS_ORIGIN,
        cookie: `habesha_session=${sessionSecret}`,
        "x-csrf-token": createSessionCsrfToken(session),
        "content-type": "application/json",
      },
      body: JSON.stringify({ status: "suspended", reason: "Policy violation" }),
    });
    assert.equal(response.status, 200);
    const body = await response.json() as { success: boolean; data: { status: string; businessName: string | null; revision: number | null } };
    assert.equal(body.success, true);
    assert.equal(body.data.status, "suspended");
    assert.equal(body.data.businessName, null);
    assert.equal(body.data.revision, null);
    assert.deepEqual(fake.activityActors, [session.admin.id]);
    assert.equal(fake.sqlCalls.some((sql) => sql.startsWith("INSERT INTO public.website_drafts") || sql.startsWith("UPDATE public.website_drafts")), false);

    const restored = await fetch(`${baseUrl}/api/v1/websites/8fb26f31-7f6c-4da7-8e1d-e37f19fb0810/status`, {
      method: "PATCH",
      headers: {
        origin: env.CORS_ORIGIN,
        cookie: `habesha_session=${sessionSecret}`,
        "x-csrf-token": createSessionCsrfToken(session),
        "content-type": "application/json",
      },
      body: JSON.stringify({ status: "active" }),
    });
    assert.equal(restored.status, 200, "an explicit authorized admin action restores the website");
    const restoredBody = await restored.json() as { data: { status: string } };
    assert.equal(restoredBody.data.status, "active");
    assert.deepEqual(fake.activityActors, [session.admin.id, session.admin.id]);
  });
});
