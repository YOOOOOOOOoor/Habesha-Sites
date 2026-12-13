import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import { test } from "node:test";
import type { DatabaseClient, ManagedDatabasePool } from "../../database/pool.js";
import type { QueryResult } from "pg";
import { createSessionCsrfToken } from "../../auth/sessionService.js";
import { env } from "../../config/env.js";
import { createApp } from "../../app.js";

const adminId = "b7d9e515-e03e-4eaf-a273-e29590a6fa91";
const secret = "T".repeat(43);
const sessionId = "50b0d584-7be4-4b75-8d92-cb6077a68741";
const secretHash = createHash("sha256").update(secret).digest("hex");
const csrf = createSessionCsrfToken({ id: sessionId, secretHash });

test("template visibility and Featured state are persisted for built-in and generated templates behind admin authentication and CSRF", async (context) => {
  const visibility = new Map<string, { isVisible: boolean; isFeatured: boolean; featuredAt: string | null }>([
    ["modern-editorial", { isVisible: true, isFeatured: false, featuredAt: null }],
    ["generated-visible-1234", { isVisible: true, isFeatured: false, featuredAt: null }],
  ]);
  const client: DatabaseClient = {
    async query<Row extends Record<string, unknown> = Record<string, unknown>>(sql: string, values?: unknown[]) {
      let rows: Record<string, unknown>[] = [];
      if (sql.startsWith("WITH touched AS")) rows = [{ id: sessionId, secret_hash: secretHash, expires_at: new Date(Date.now() + 60_000), created_at: new Date(), last_seen_at: new Date(), user_id: adminId, email: "admin@example.test", display_name: "Admin", platform_role: "admin" }];
      else if (sql.startsWith("SELECT template_id,is_visible,is_featured,featured_at FROM public.platform_template_visibility")) rows = [...visibility].map(([template_id, value]) => ({ template_id, is_visible: value.isVisible, is_featured: value.isFeatured, featured_at: value.featuredAt }));
      else if (sql.startsWith("SELECT template_id FROM public.platform_template_visibility WHERE template_id=ANY")) rows = [...visibility].filter(([template_id, value]) => template_id !== "generated-visible-1234" && value.isVisible).map(([template_id]) => ({ template_id }));
      else if (sql.startsWith("SELECT template_id FROM public.generated_cafe_templates")) rows = [{ template_id: "generated-visible-1234" }];
      else if (sql.startsWith("SELECT 1 FROM public.generated_cafe_templates")) rows = [{ one: 1 }];
      else if (sql.startsWith("INSERT INTO public.platform_template_visibility")) {
        if (sql.includes("SELECT unnest")) return { rows, rowCount: 0 } as unknown as QueryResult<Row>;
        const templateId = String(values?.[0]);
        const current = visibility.get(templateId) ?? { isVisible: true, isFeatured: false, featuredAt: null };
        if (sql.includes("platform_template_visibility(template_id,is_featured,featured_at")) {
          const isFeatured = Boolean(values?.[1]);
          const featuredAt = isFeatured ? current.featuredAt ?? new Date().toISOString() : null;
          const next = { ...current, isFeatured, featuredAt };
          visibility.set(templateId, next);
          rows = [{ template_id: templateId, is_visible: next.isVisible, is_featured: next.isFeatured, featured_at: next.featuredAt }];
        } else {
          const next = { ...current, isVisible: Boolean(values?.[1]) };
          visibility.set(templateId, next);
          rows = [{ template_id: templateId, is_visible: next.isVisible, is_featured: next.isFeatured, featured_at: next.featuredAt }];
        }
      }
      return { rows, rowCount: rows.length } as unknown as QueryResult<Row>;
    },
    release() {},
  };
  const pool: ManagedDatabasePool = { async connect() { return client; }, async end() {} };
  const server = createServer(createApp({ databasePoolProvider: () => pool }));
  server.listen(0, "127.0.0.1"); await once(server, "listening");
  const address = server.address(); assert.ok(address && typeof address !== "string");
  context.after(() => new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));
  const base = `http://127.0.0.1:${address.port}/api/v1`;
  const unauthenticated = await fetch(`${base}/admin/template-visibility`);
  assert.equal(unauthenticated.status, 401);
  const headers = { origin: env.CORS_ORIGIN, cookie: `habesha_session=${secret}`, "content-type": "application/json", "x-csrf-token": csrf };
  const noCsrf = await fetch(`${base}/admin/template-visibility/modern-editorial`, { method: "PATCH", headers: { origin: env.CORS_ORIGIN, cookie: `habesha_session=${secret}`, "content-type": "application/json" }, body: JSON.stringify({ isVisible: false }) });
  assert.equal(noCsrf.status, 403);
  const noFeaturedCsrf = await fetch(`${base}/admin/template-visibility/modern-editorial/featured`, { method: "PATCH", headers: { origin: env.CORS_ORIGIN, cookie: `habesha_session=${secret}`, "content-type": "application/json" }, body: JSON.stringify({ isFeatured: true }) });
  assert.equal(noFeaturedCsrf.status, 403);
  const publicAvailabilityBefore = await fetch(`${base}/public/template-visibility`);
  const visibleBuiltIns = (await publicAvailabilityBefore.json() as { data: { templates: Array<Record<string, unknown>> } }).data.templates;
  assert.deepEqual(visibleBuiltIns, [{ templateId: "modern-editorial", isVisible: true }]);
  for (const templateId of ["modern-editorial", "generated-visible-1234"]) {
    const featured = await fetch(`${base}/admin/template-visibility/${templateId}/featured`, { method: "PATCH", headers, body: JSON.stringify({ isFeatured: true }) });
    assert.equal(featured.status, 200);
    const featuredData = (await featured.json() as { data: unknown }).data;
    assert.deepEqual(featuredData, { templateId, isVisible: true, isFeatured: true, featuredAt: visibility.get(templateId)?.featuredAt });
    const changed = await fetch(`${base}/admin/template-visibility/${templateId}`, { method: "PATCH", headers, body: JSON.stringify({ isVisible: false }) });
    assert.equal(changed.status, 200);
    assert.deepEqual((await changed.json() as { data: unknown }).data, { templateId, isVisible: false, isFeatured: true, featuredAt: visibility.get(templateId)?.featuredAt });
  }
  const reloaded = await fetch(`${base}/admin/template-visibility`, { headers: { origin: env.CORS_ORIGIN, cookie: `habesha_session=${secret}` } });
  const templates = (await reloaded.json() as { data: { templates: Array<{ templateId: string; isVisible: boolean; isFeatured: boolean; featuredAt: string | null }> } }).data.templates;
  assert.equal(templates.find((entry) => entry.templateId === "modern-editorial")?.isVisible, false);
  assert.equal(templates.find((entry) => entry.templateId === "generated-visible-1234")?.isVisible, false);
  assert.equal(templates.find((entry) => entry.templateId === "modern-editorial")?.isFeatured, true);
  assert.equal(templates.find((entry) => entry.templateId === "generated-visible-1234")?.isFeatured, true);
  const publicAvailability = await fetch(`${base}/public/template-visibility`);
  const publicTemplates = (await publicAvailability.json() as { data: { templates: Array<{ templateId: string; isVisible: true }> } }).data.templates;
  assert.deepEqual(publicTemplates, []);
  assert.equal(publicTemplates.every((entry) => entry.isVisible), true);
});
