import assert from "node:assert/strict";
import { test } from "node:test";
import { PLAN_ENTITLEMENT_FEATURES, type PlanEntitlementFeatureKey } from "@habesha/contracts";
import type { DatabaseQueryExecutor } from "../database/pool.js";
import { ApiError } from "../errors/apiError.js";
import { cancelCustomerEntitlementOverride, createCustomerEntitlementOverride, enforceAdditionalLimit, getWebsiteEditorAccess, processExpiredEntitlementOverrides, requireEnabledFeature, resolveCustomerEntitlements, resolveWebsiteEntitlements, updateCustomerEntitlementOverride, updatePlanEntitlement, updatePlanEntitlements } from "./entitlementService.js";

function executor(options: { planKey?: string; values?: Partial<Record<PlanEntitlementFeatureKey, unknown>>; overrides?: Array<{ feature_key: string; value: unknown; customer_user_id?: string | null }>; canonicalSnapshot?: Record<string, unknown>; missingAssignment?: boolean } = {}) {
  const values = PLAN_ENTITLEMENT_FEATURES.map(({ key, valueType }) => ({ feature_key: key, value: options.values?.[key] ?? (valueType === "boolean" ? true : null) }));
  return {
    async query<Row extends Record<string, unknown> = Record<string, unknown>>(sql: string, params?: unknown[]) {
      const rows = sql.includes("customer_subscriptions subscription") ? options.canonicalSnapshot ? [{status:"active",plan_key:"free",period_ends_at:null,test_plan_expired:false,benefit_snapshot:options.canonicalSnapshot,plan_display_name:"Purchase-time Essential"}] : []
        : sql.includes("customer_plan_assignments") ? options.missingAssignment ? [] : [{ plan_key: options.planKey ?? "free", display_name: options.planKey ?? "Free" }]
        : sql.includes("customer_plan_entitlement_overrides") ? (options.overrides ?? []).filter((row) => row.customer_user_id === undefined || row.customer_user_id === null || row.customer_user_id === params?.[1]) : values;
      return { rows, rowCount: rows.length } as unknown as Awaited<ReturnType<DatabaseQueryExecutor["query"]>>;
    },
  } as DatabaseQueryExecutor;
}

test("website entitlement resolution grants grandfathered legacy snapshot only to an eligible existing website",async()=>{
  const snapshot=Object.fromEntries(PLAN_ENTITLEMENT_FEATURES.map(({key,valueType})=>[key,valueType==="boolean"?true:null]));
  let legacyCovered=true;const calls:string[]=[];
  const db={async query<Row extends Record<string,unknown>=Record<string,unknown>>(sql:string,values?:unknown[]){calls.push(sql);if(sql.includes("SELECT chosen.plan_key"))return{rows:[{plan_key:legacyCovered?"basic":"free",display_name:legacyCovered?"Professional":"Essential",feature_snapshot:snapshot,website_created_at:new Date("2026-01-01T00:00:00Z"),customer_id:String(values?.[1])}],rowCount:1} as never;if(sql.includes("customer_plan_entitlement_overrides"))return{rows:[],rowCount:0} as never;return{rows:[],rowCount:0} as never;}};
  const active=await resolveWebsiteEntitlements("customer-id","website-a",db);assert.equal(active.planKey,"basic");assert.equal(active.planName,"Professional");
    assert.match(calls[0]!,/customer_legacy_subscription_websites/u);assert.match(calls[0]!,/period\.ends_at>transaction_timestamp\(\)/u);
  legacyCovered=false;const expired=await resolveWebsiteEntitlements("customer-id","website-b",db);assert.equal(expired.planKey,"free");assert.equal(expired.planName,"Essential");
});

test("resolves every registered feature and applies only active override values", async () => {
  const resolved = await resolveCustomerEntitlements("customer-id", executor({
    values: { website_limit: 1, custom_pages: false },
    overrides: [{ feature_key: "website_limit", value: 3 }],
  }));
  assert.equal(resolved.planKey, "free");
  assert.equal(resolved.features.length, PLAN_ENTITLEMENT_FEATURES.length);
  assert.deepEqual(resolved.features.find((feature) => feature.key === "website_limit"), {
    key: "website_limit", value: 3, source: "override", operational: true,
  });
  assert.equal(resolved.features.find((feature) => feature.key === "custom_pages")?.value, false);
});

test("active canonical periods retain their cutover or purchased benefit snapshot", async () => {
  const snapshot=Object.fromEntries(PLAN_ENTITLEMENT_FEATURES.map(({key,valueType})=>[key,key==="website_limit"?4:valueType==="boolean"?false:null]));
  const resolved=await resolveCustomerEntitlements("customer-id",executor({values:{website_limit:1,custom_pages:true},canonicalSnapshot:snapshot}));
  assert.equal(resolved.planName,"Purchase-time Essential");
  assert.equal(resolved.features.find(feature=>feature.key==="website_limit")?.value,4);
  assert.equal(resolved.features.find(feature=>feature.key==="custom_pages")?.value,false);
});

test("override lookup excludes scheduled, expired, and cancelled rows and chooses a deterministic latest winner", async () => {
  let overrideSql = "";
  const db = executor({ overrides: [{ feature_key: "custom_pages", value: true }] });
  const query = db.query.bind(db);
  db.query = async (sql, values) => {
    if (sql.includes("customer_plan_entitlement_overrides")) overrideSql = sql;
    return query(sql, values);
  };
  const resolved = await resolveCustomerEntitlements("customer-id", db);
  assert.equal(resolved.features.find((feature) => feature.key === "custom_pages")?.value, true);
  assert.match(overrideSql, /cancelled_at IS NULL AND starts_at <= transaction_timestamp\(\) AND expires_at > transaction_timestamp\(\)/u);
  assert.match(overrideSql, /ORDER BY feature_key, \(customer_user_id IS NOT NULL\), starts_at DESC, created_at DESC, id DESC/u);
});

test("customer-specific overrides are isolated and take precedence over plan overrides", async () => {
  const rows=[
    {feature_key:"custom_pages",value:false,customer_user_id:null},
    {feature_key:"custom_pages",value:true,customer_user_id:"customer-a"},
  ];
  const forA=await resolveCustomerEntitlements("customer-a",executor({values:{custom_pages:false},overrides:rows}));
  const forB=await resolveCustomerEntitlements("customer-b",executor({values:{custom_pages:false},overrides:rows}));
  assert.deepEqual(forA.features.find(feature=>feature.key==="custom_pages"),{key:"custom_pages",value:true,source:"customer_override",operational:true});
  assert.deepEqual(forB.features.find(feature=>feature.key==="custom_pages"),{key:"custom_pages",value:false,source:"override",operational:true});
});

test("customer overrides apply after a plan change and do not rewrite the purchased snapshot", async () => {
  const snapshot=Object.fromEntries(PLAN_ENTITLEMENT_FEATURES.map(({key,valueType})=>[key,valueType==="boolean"?false:null]));
  const statements:string[]=[];
  const db=executor({planKey:"premium",canonicalSnapshot:snapshot,overrides:[{feature_key:"visitor_analytics",value:true,customer_user_id:"customer-a"}]});
  const query=db.query.bind(db);
  db.query=async(sql,params)=>{statements.push(sql);return query(sql,params);};
  const resolved=await resolveCustomerEntitlements("customer-a",db);
  assert.equal(resolved.planKey,"premium");
  assert.deepEqual(resolved.features.find(feature=>feature.key==="visitor_analytics"),{key:"visitor_analytics",value:true,source:"customer_override",operational:true});
  assert.equal(statements.some(sql=>/^\s*(UPDATE|INSERT|DELETE)\b/iu.test(sql)),false);
});

test("customer overrides cannot bypass the hard active-customer assignment restriction", async () => {
  const db=executor({missingAssignment:true,overrides:[{feature_key:"custom_pages",value:true,customer_user_id:"customer-a"}]});
  await assert.rejects(resolveCustomerEntitlements("customer-a",db),(error)=>error instanceof ApiError&&error.code==="ENTITLEMENT_UNAVAILABLE");
});

test("customer override service rejects missing reasons and nonexistent or non-customer targets", async () => {
  const unusedPool=()=>{throw new Error("Reason validation must run before a database connection.");};
  await assert.rejects(createCustomerEntitlementOverride({customerUserId:"customer-a",featureKey:"custom_pages",value:true,startsAt:"2026-01-01T00:00:00Z",expiresAt:"2026-02-01T00:00:00Z",reason:" "},"admin-id",unusedPool),(error)=>error instanceof ApiError&&error.code==="ENTITLEMENT_OVERRIDE_REASON_REQUIRED");
  await assert.rejects(updateCustomerEntitlementOverride("override-id",{value:true,startsAt:"2026-01-01T00:00:00Z",expiresAt:"2026-02-01T00:00:00Z",reason:" "},"admin-id",unusedPool),(error)=>error instanceof ApiError&&error.code==="ENTITLEMENT_OVERRIDE_REASON_REQUIRED");
  await assert.rejects(cancelCustomerEntitlementOverride("override-id"," ","admin-id",unusedPool),(error)=>error instanceof ApiError&&error.code==="ENTITLEMENT_OVERRIDE_REASON_REQUIRED");
  const statements:string[]=[];
  const client={async query<Row extends Record<string,unknown>=Record<string,unknown>>(sql:string){statements.push(sql);const rows=sql.startsWith("SELECT id FROM public.users")?[]:[];return{rows,rowCount:rows.length} as unknown as Awaited<ReturnType<DatabaseQueryExecutor["query"]>>;},release(){}};
  const pool={async connect(){return client},async end(){}};
  await assert.rejects(createCustomerEntitlementOverride({customerUserId:"not-a-customer",featureKey:"custom_pages",value:true,startsAt:"2026-01-01T00:00:00Z",expiresAt:"2026-02-01T00:00:00Z",reason:"Approved exception"},"admin-id",()=>pool),(error)=>error instanceof ApiError&&error.code==="ENTITLEMENT_CUSTOMER_NOT_FOUND");
  assert.equal(statements.some(sql=>sql.startsWith("INSERT INTO public.customer_plan_entitlement_overrides")),false);
});

test("expiry processing locks candidate rows, inserts idempotent events, and retries after transaction failure", async () => {
  const calls: string[] = [];
  let failFirstAttempt = true;
  let attempt = 0;
  const client = {
    async query<Row extends Record<string, unknown> = Record<string, unknown>>(sql: string) {
      calls.push(sql);
      if (sql.startsWith("WITH candidates AS MATERIALIZED")) {
        attempt += 1;
        if (failFirstAttempt) { failFirstAttempt = false; throw new Error("synthetic insert failure"); }
        return { rows: [{ processed: attempt === 2 ? 1 : 0 }], rowCount: 1 } as unknown as Awaited<ReturnType<DatabaseQueryExecutor["query"]>>;
      }
      return { rows: [], rowCount: 0 } as unknown as Awaited<ReturnType<DatabaseQueryExecutor["query"]>>;
    }, release() {},
  };
  const pool = { async connect() { return client; }, async end() {} };
  await assert.rejects(processExpiredEntitlementOverrides(20, () => pool), /synthetic insert failure/u);
  assert.equal(calls.filter((sql) => sql === "ROLLBACK").length, 1);
  assert.equal(await processExpiredEntitlementOverrides(20, () => pool), 1);
  assert.equal(await processExpiredEntitlementOverrides(20, () => pool), 0);
  const processorSql = calls.find((sql) => sql.startsWith("WITH candidates AS MATERIALIZED"))!;
  assert.match(processorSql, /expires_at <= transaction_timestamp\(\)/u);
  assert.match(processorSql, /starts_at <= transaction_timestamp\(\)/u);
  assert.match(processorSql, /cancelled_at IS NULL/u);
  assert.match(processorSql, /FOR UPDATE OF override SKIP LOCKED/u);
  assert.match(processorSql, /ON CONFLICT \(override_id\) WHERE action_type = 'override\.expired' DO NOTHING/u);
  assert.doesNotMatch(processorSql, /UPDATE public\.customer_plan_entitlement_overrides/u);
});

test("concurrent expiry processors produce one logical audit insertion", async () => {
  let rowLocked = false;
  let eventInserted = false;
  let unblockFirst!: () => void;
  let firstHasLock!: () => void;
  const lockReady = new Promise<void>((resolve) => { firstHasLock = resolve; });
  const firstGate = new Promise<void>((resolve) => { unblockFirst = resolve; });
  const statements: string[] = [];
  const pool = {
    async connect() {
      return {
        async query<Row extends Record<string, unknown> = Record<string, unknown>>(sql: string) {
          statements.push(sql);
          if (sql.startsWith("WITH candidates AS MATERIALIZED")) {
            if (rowLocked) return { rows: [{ processed: 0 }], rowCount: 1 } as unknown as Awaited<ReturnType<DatabaseQueryExecutor["query"]>>;
            if (eventInserted) return { rows: [{ processed: 0 }], rowCount: 1 } as unknown as Awaited<ReturnType<DatabaseQueryExecutor["query"]>>;
            rowLocked = true;
            firstHasLock();
            await firstGate;
            eventInserted = true;
            rowLocked = false;
            return { rows: [{ processed: 1 }], rowCount: 1 } as unknown as Awaited<ReturnType<DatabaseQueryExecutor["query"]>>;
          }
          return { rows: [], rowCount: 0 } as unknown as Awaited<ReturnType<DatabaseQueryExecutor["query"]>>;
        },
        release() {},
      };
    },
  };
  const first = processExpiredEntitlementOverrides(10, () => pool);
  await lockReady;
  const second = processExpiredEntitlementOverrides(10, () => pool);
  assert.equal(await second, 0, "the competing processor skips the locked override");
  unblockFirst();
  assert.equal(await first, 1);
  assert.equal(await processExpiredEntitlementOverrides(10, () => pool), 0, "subsequent processing sees the unique expiry event");
  const processorSql = statements.find((sql) => sql.startsWith("WITH candidates AS MATERIALIZED"))!;
  assert.match(processorSql, /FOR UPDATE OF override SKIP LOCKED/u);
  assert.match(processorSql, /ON CONFLICT \(override_id\) WHERE action_type = 'override\.expired' DO NOTHING/u);
});

test("missing or malformed configuration fails closed", async () => {
  await assert.rejects(resolveCustomerEntitlements("customer-id", executor({ values: { website_limit: "unlimited" } })), (error) => error instanceof ApiError && error.code === "ENTITLEMENT_UNAVAILABLE");
  const incomplete = executor();
  incomplete.query = async (sql) => {
    if (sql.includes("customer_plan_assignments")) return { rows: [{ plan_key: "free", display_name: "Free" }], rowCount: 1 } as never;
    if (sql.includes("customer_plan_entitlement_overrides")) return { rows: [], rowCount: 0 } as never;
    return { rows: [], rowCount: 0 } as never;
  };
  await assert.rejects(resolveCustomerEntitlements("customer-id", incomplete), (error) => error instanceof ApiError && error.code === "ENTITLEMENT_UNAVAILABLE");
  await assert.rejects(resolveCustomerEntitlements("customer-id", executor({ overrides: [{ feature_key: "custom_pages", value: 1 }] })), (error) => error instanceof ApiError && error.code === "ENTITLEMENT_UNAVAILABLE");
});

test("feature and numeric limit checks honor configuration and allow retaining over-limit content", async () => {
  const db = executor({ values: { custom_pages: false, menu_item_limit: 2 } });
  await assert.rejects(requireEnabledFeature(db, "customer-id", "custom_pages"), (error) => error instanceof ApiError && error.code === "PLAN_FEATURE_DISABLED");
  await assert.rejects(enforceAdditionalLimit(db, "customer-id", "menu_item_limit", 2, 3), (error) => error instanceof ApiError && error.code === "PLAN_LIMIT_REACHED");
  await enforceAdditionalLimit(db, "customer-id", "menu_item_limit", 4, 4);
});

test("Editor receives the website owner's plan entitlements rather than their own", async () => {
  const queriedUsers: unknown[] = [];
  const db = executor({ values: { custom_pages: true, advanced_design: true } });
  const query = db.query.bind(db);
  db.query = async (sql, values) => {
    if (sql.includes("website_memberships AS member")) return { rows: [{ role: "editor", owner_id: "website-owner" }], rowCount: 1 } as never;
    if (sql.startsWith("SELECT chosen.plan_key")) return { rows: [{ plan_key: "free", display_name: "Essential", feature_snapshot: Object.fromEntries(PLAN_ENTITLEMENT_FEATURES.map(({key,valueType})=>[key,valueType==="boolean"?true:null])), customer_id: values?.[1] }], rowCount: 1 } as never;
    if (sql.includes("customer_plan_assignments")) { queriedUsers.push(values?.[0]); return { rows: [{ plan_key: "premium", display_name: "Premium" }], rowCount: 1 } as never; }
    return query(sql, values);
  };
  const pool = { async connect() { return { ...db, release() {} }; }, async end() {} };
  const access = await getWebsiteEditorAccess("website-id", "editor-user", "client", () => pool);
  assert.equal(access.role, "editor");
  assert.equal(access.entitlements?.planKey, "free");
  assert.deepEqual(queriedUsers, []);
});

test("plan configuration changes mirror website limits and append audit records in one transaction", async () => {
  const calls: Array<{ sql: string; values?: unknown[] }> = [];
  const client = {
    async query<Row extends Record<string, unknown> = Record<string, unknown>>(sql: string, values?: unknown[]) {
      calls.push({ sql, values });
      const rows = sql.startsWith("SELECT value FROM public.customer_plan_entitlements") ? [{ value: 1 }]
        : sql.startsWith("SELECT display_name,website_limit") ? [{display_name:"Free",website_limit:2}]
        : sql.startsWith("SELECT feature_key,value FROM public.customer_plan_entitlements") ? [{feature_key:"website_limit",value:2}]
        : sql.startsWith("SELECT coalesce(max(version_number)") ? [{version_number:2}]
        : sql.startsWith("INSERT INTO public.customer_plan_configuration_versions") ? [{id:"config-version"}] : [];
      return { rows, rowCount: rows.length } as unknown as Awaited<ReturnType<DatabaseQueryExecutor["query"]>>;
    }, release() {},
  };
  const pool = { async connect() { return client; }, async end() {} };
  const result = await updatePlanEntitlement("free", "website_limit", 2, "admin-id", "Preserve existing account policy", () => pool);
  assert.deepEqual(result, { planKey: "free", featureKey: "website_limit", value: 2, updated: true });
  assert.ok(calls.some(({ sql }) => sql.startsWith("UPDATE public.customer_plans SET website_limit")));
  const audit = calls.find(({ sql }) => sql.includes("INSERT INTO public.customer_plan_entitlement_audit_events"));
  assert.equal(audit?.values?.[2], "plan_entitlement.updated");
  assert.equal(audit?.values?.[7], "1");
  assert.equal(audit?.values?.[8], "2");
  assert.equal(calls[0]?.sql, "BEGIN");
  assert.equal(calls.at(-1)?.sql, "COMMIT");
});

test("grouped plan edits update all values and audit events atomically", async () => {
  const calls: Array<{ sql: string; values?: unknown[] }> = [];
  const client = {
    async query<Row extends Record<string, unknown> = Record<string, unknown>>(sql: string, values?: unknown[]) {
      calls.push({ sql, values });
      const rows = sql.startsWith("SELECT feature_key, value FROM public.customer_plan_entitlements")
        ? [{ feature_key: "visitor_analytics", value: false }, { feature_key: "website_limit", value: 1 }]
        : sql.startsWith("SELECT display_name,website_limit") ? [{display_name:"Free",website_limit:3}]
        : sql.startsWith("SELECT feature_key,value FROM public.customer_plan_entitlements") ? [{feature_key:"visitor_analytics",value:true},{feature_key:"website_limit",value:3}]
        : sql.startsWith("SELECT coalesce(max(version_number)") ? [{version_number:2}]
        : sql.startsWith("INSERT INTO public.customer_plan_configuration_versions") ? [{id:"config-version"}]
        : [];
      return { rows, rowCount: rows.length } as unknown as Awaited<ReturnType<DatabaseQueryExecutor["query"]>>;
    }, release() {},
  };
  const pool = { async connect() { return client; }, async end() {} };
  const result = await updatePlanEntitlements("free", [{ featureKey: "website_limit", value: 3 }, { featureKey: "visitor_analytics", value: true }], "admin-id", "Align features with launch", () => pool);
  assert.deepEqual(result.updates.map(({ featureKey, updated }) => ({ featureKey, updated })), [
    { featureKey: "website_limit", updated: true }, { featureKey: "visitor_analytics", updated: true },
  ]);
  assert.equal(calls.filter(({ sql }) => sql.includes("INSERT INTO public.customer_plan_entitlement_audit_events")).length, 2);
  assert.ok(calls.some(({ sql }) => sql.startsWith("UPDATE public.customer_plans SET website_limit")));
  assert.equal(calls[0]?.sql, "BEGIN");
  assert.equal(calls.at(-1)?.sql, "COMMIT");
  assert.match(String(calls.find(({ sql }) => sql.includes("customer_plan_entitlement_audit_events"))?.values?.[9]), /Align features with launch/u);
});

test("the finalized three-plan matrix is published as configuration versions and resolves without altering period snapshots", async () => {
  const target = {
    free: { custom_pages:false, advanced_design:false, remove_branding:false, visitor_analytics:false, customer_reviews:true, priority_support:false, website_limit:1, menu_item_limit:30, menu_category_limit:5, gallery_image_limit:10, team_member_limit:2 },
    basic: { custom_pages:true, advanced_design:true, remove_branding:false, visitor_analytics:true, customer_reviews:true, priority_support:false, website_limit:1, menu_item_limit:100, menu_category_limit:15, gallery_image_limit:30, team_member_limit:5 },
    premium: { custom_pages:true, advanced_design:true, remove_branding:true, visitor_analytics:true, customer_reviews:true, priority_support:true, website_limit:null, menu_item_limit:null, menu_category_limit:null, gallery_image_limit:null, team_member_limit:null },
  } as const;
  const keys = Object.keys(target.free) as PlanEntitlementFeatureKey[];
  const current: Record<string, Record<string, unknown>> = {
    free: { custom_pages:true, advanced_design:true, remove_branding:false, visitor_analytics:false, customer_reviews:true, priority_support:false, website_limit:1, menu_item_limit:null, menu_category_limit:null, gallery_image_limit:null, team_member_limit:null },
    basic: { custom_pages:true, advanced_design:true, remove_branding:false, visitor_analytics:false, customer_reviews:true, priority_support:false, website_limit:1, menu_item_limit:null, menu_category_limit:null, gallery_image_limit:null, team_member_limit:null },
    premium: { custom_pages:true, advanced_design:true, remove_branding:true, visitor_analytics:true, customer_reviews:true, priority_support:false, website_limit:null, menu_item_limit:null, menu_category_limit:null, gallery_image_limit:null, team_member_limit:null },
  };
  const legacyWebsiteLimits: Record<string, unknown> = { free:1, basic:1, premium:null };
  const published: Record<string, Record<string, unknown>> = {};
  const forbiddenHistoryWrites: string[] = [];
  const client = {
    async query<Row extends Record<string, unknown> = Record<string, unknown>>(sql: string, values?: unknown[]) {
      if (/^(UPDATE|DELETE\s+FROM) public\.customer_subscription_periods/iu.test(sql)) forbiddenHistoryWrites.push(sql);
      let rows: Record<string, unknown>[] = [];
      if (sql.startsWith("SELECT feature_key, value FROM public.customer_plan_entitlements WHERE plan_key = $1 AND feature_key = ANY")) {
        const plan = String(values?.[0]); rows = (values?.[1] as string[]).map((feature_key) => ({ feature_key, value: current[plan]![feature_key] }));
      } else if (sql.startsWith("UPDATE public.customer_plan_entitlements SET value=$3")) {
        current[String(values?.[0])]![String(values?.[1])] = JSON.parse(String(values?.[2]));
      } else if (sql.startsWith("UPDATE public.customer_plans SET website_limit=$2")) {
        legacyWebsiteLimits[String(values?.[0])] = values?.[1];
      } else if (sql.startsWith("SELECT display_name,website_limit FROM public.customer_plans")) {
        const plan = String(values?.[0]); rows = [{ display_name: plan === "free" ? "Essential" : plan === "basic" ? "Professional" : "Business Plus", website_limit: legacyWebsiteLimits[plan] }];
      } else if (sql.startsWith("SELECT feature_key,value FROM public.customer_plan_entitlements WHERE plan_key=$1 ORDER BY feature_key")) {
        const plan = String(values?.[0]); rows = keys.map((feature_key) => ({ feature_key, value: current[plan]![feature_key] }));
      } else if (sql.startsWith("SELECT coalesce(max(version_number)")) {
        rows = [{ version_number: 0 }];
      } else if (sql.startsWith("INSERT INTO public.customer_plan_configuration_versions")) {
        const plan = String(values?.[0]); const snapshot = JSON.parse(String(values?.[4])) as Record<string, unknown>;
        published[plan] = snapshot; rows = [{ id: `config-${plan}` }];
      } else if (sql.startsWith("SELECT plan.plan_key, plan.display_name")) {
        const plan = String(values?.[0]); rows = [{ plan_key: plan, display_name: plan === "free" ? "Essential" : plan === "basic" ? "Professional" : "Business Plus" }];
      } else if (sql.includes("FROM public.customer_subscriptions subscription")) {
        rows = [];
      } else if (sql === "SELECT feature_key, value FROM public.customer_plan_entitlements WHERE plan_key = $1 ORDER BY feature_key") {
        const plan = String(values?.[0]); rows = keys.map((feature_key) => ({ feature_key, value: current[plan]![feature_key] }));
      } else if (sql.includes("customer_plan_entitlement_overrides")) {
        rows = [];
      }
      return { rows, rowCount: rows.length } as unknown as Awaited<ReturnType<DatabaseQueryExecutor["query"]>>;
    }, release() {},
  };
  const pool = { async connect() { return client; }, async end() {} };

  for (const planKey of ["free", "basic", "premium"] as const) {
    const changes = Object.entries(target[planKey]).map(([featureKey, value]) => ({ featureKey: featureKey as PlanEntitlementFeatureKey, value }));
    await updatePlanEntitlements(planKey, changes, "admin-id", "Finalize Phase 3.1 plan configuration", () => pool);
  }

  for (const planKey of ["free", "basic", "premium"] as const) {
    assert.deepEqual(current[planKey], target[planKey], `${planKey} entitlement rows match the finalized matrix`);
    assert.deepEqual(published[planKey], target[planKey], `${planKey} has a matching newly published immutable configuration snapshot`);
    assert.equal(legacyWebsiteLimits[planKey], target[planKey].website_limit, `${planKey} website compatibility value matches`);
    const resolved = await resolveCustomerEntitlements("customer-id", {
      async query<Row extends Record<string, unknown> = Record<string, unknown>>(sql: string, values?: unknown[]) {
        if (sql.includes("customer_plan_assignments")) return { rows: [{ plan_key: planKey, display_name: planKey }], rowCount: 1 } as unknown as Awaited<ReturnType<DatabaseQueryExecutor["query"]>>;
        return client.query<Row>(sql, values);
      },
    });
    assert.deepEqual(Object.fromEntries(resolved.features.map(({ key, value }) => [key, value])), target[planKey], `${planKey} freshly resolved entitlements match`);
  }
  assert.equal(forbiddenHistoryWrites.length, 0, "configuration updates never rewrite or delete existing subscription periods");

  const existingPeriodSnapshot = Object.fromEntries(keys.map((key) => [key, key === "website_limit" ? 4 : key.endsWith("_limit") ? null : false]));
  const preserved = await resolveCustomerEntitlements("existing-customer", {
    async query<Row extends Record<string, unknown> = Record<string, unknown>>(sql: string, values?: unknown[]) {
      if (sql.includes("customer_plan_assignments")) return { rows: [{ plan_key: "free", display_name: "Essential" }], rowCount: 1 } as unknown as Awaited<ReturnType<DatabaseQueryExecutor["query"]>>;
      if (sql.includes("customer_subscriptions subscription")) return { rows: [{ status: "active", plan_key: "free", period_ends_at: null, test_plan_expired: false, benefit_snapshot: existingPeriodSnapshot, plan_display_name: "Purchase-time Essential" }], rowCount: 1 } as unknown as Awaited<ReturnType<DatabaseQueryExecutor["query"]>>;
      if (sql.includes("customer_plan_entitlement_overrides")) return { rows: [], rowCount: 0 } as unknown as Awaited<ReturnType<DatabaseQueryExecutor["query"]>>;
      return client.query<Row>(sql, values);
    },
  });
  assert.deepEqual(Object.fromEntries(preserved.features.map(({ key, value }) => [key, value])), existingPeriodSnapshot);
  assert.equal(preserved.planName, "Purchase-time Essential");
});
