import assert from "node:assert/strict";
import { test } from "node:test";
import type { DatabaseClient, ManagedDatabasePool } from "../database/pool.js";
import type { QueryResult } from "pg";
import { ApiError } from "../errors/apiError.js";
import { getGeneratedTemplate, listGeneratedTemplates, saveGeneratedTemplate, updateGeneratedTemplateDefaults, updateGeneratedTemplateDesignConfig } from "./databaseGeneratedTemplateService.js";
import { createInitialCafeTemplateDefaults, type GeneratedTemplate } from "@habesha/contracts";

const adminId = "b7d9e515-e03e-4eaf-a273-e29590a6fa91";
const now = new Date("2026-11-19T00:00:00.000Z");
const template: GeneratedTemplate = {
  templateId: "generated-cafe-test-1234",
  displayName: "Warm Cafe",
  description: "Warm generated design",
  designConfig: {
    palette: { primary: "#1e3a2f", secondary: "#9a6b3b", background: "#faf9f6", surface: "#ffffff", text: "#1c1b18", mutedText: "#66665c", accent: "#b8834a", border: "#ded8ce" },
    typography: { preset: "editorial-serif", scale: "balanced", headingWeight: "medium" },
    globalStyle: { mode: "light", tone: "editorial", density: "balanced", sectionSpacing: "comfortable", contentWidth: "standard" },
    header: { alignment: "left", surface: "solid", navigationStyle: "underline" },
    hero: { layout: "split", imagePosition: "right", textAlignment: "left", overlay: "soft" },
    menu: { presentation: "image-card", columns: 2, priceAlignment: "trailing", imagePlacement: "top", categoryNavigation: "tabs" },
    about: { layout: "split", imagePosition: "left", textAlignment: "left" },
    gallery: { presentation: "grid", columns: 3, imageShape: "landscape" },
    contact: { layout: "split", alignment: "left", mapAction: "button" },
    footer: { presentation: "minimal", divider: "solid" },
    cards: { style: "soft", radius: "rounded" },
    responsive: { breakpoint: "standard", mobileNavigation: "drawer", mobileHeroOrder: "content-first", mobileMenuColumns: 1 },
  },
  configSchemaVersion: 1,
  compatibility: { templateId: "cafe", templateVersion: "3", supportedSections: ["home", "menu", "about", "gallery", "contact", "faq", "custom"] },
  status: "draft",
  isVisible: true,
  createdAt: now.toISOString(),
  generationMetadata: { provider: "gemini", model: "gemini-test", compatibilityInstructionsVersion: "1.0.0", promptSha256: "a".repeat(64), generatedAt: now.toISOString() },
};

function savedRow(status: string = "draft") {
  return {
    template_id: template.templateId,
    display_name: template.displayName,
    description: template.description,
    design_config: template.designConfig,
    config_schema_version: 1,
    supported_template_id: "cafe",
    supported_template_version: "3",
    status,
    is_visible: true,
    generation_metadata: template.generationMetadata,
    created_at: now,
  };
}

function poolFor(onQuery: (sql: string, values?: unknown[]) => unknown) {
  const statements: string[] = [];
  const pool = {
    async connect() {
      const client: DatabaseClient = {
        async query<Row extends Record<string, unknown> = Record<string, unknown>>(sql: string, values?: unknown[]) {
          statements.push(sql);
          const result = onQuery(sql, values) ?? (sql.startsWith("SELECT template.template_id") ? { rows: [savedRow()], rowCount: 1 } : { rows: [], rowCount: 0 });
          return result as QueryResult<Row>;
        },
        release() {},
      } as DatabaseClient;
      return client;
    },
    async end() {},
  } as ManagedDatabasePool;
  return { getPool: () => pool, statements };
}

test("save preserves the generated ID and content, records the authenticated creator, and forces draft", async () => {
  let parameters: unknown[] = [];
  const fake = poolFor((sql, values) => {
    if (sql.startsWith("INSERT INTO public.generated_cafe_templates")) {
      parameters = values ?? [];
      return { rows: [savedRow("draft")], rowCount: 1 };
    }
  });
  const result = await saveGeneratedTemplate({ ...template, status: "active" }, adminId, fake.getPool);
  assert.equal(result.templateId, template.templateId);
  assert.equal(result.displayName, template.displayName);
  assert.equal(result.description, template.description);
  assert.deepEqual(result.designConfig, template.designConfig);
  assert.deepEqual(result.generationMetadata, template.generationMetadata);
  assert.equal(result.status, "draft");
  assert.equal(parameters[0], template.templateId);
  assert.equal(parameters[1], template.displayName);
  assert.equal(parameters[2], template.description);
  assert.equal(parameters[8], adminId);
  assert.match(fake.statements.join("\n"), /VALUES\(\$1,\$2,\$3,\$4::jsonb,\$5,\$6,\$7,'draft'/u);
  assert.match(fake.statements.join("\n"), /ON CONFLICT\(template_id\) DO UPDATE SET[\s\S]*WHERE public\.generated_cafe_templates\.status='draft'/u);
  assert.ok(fake.statements.includes("COMMIT"));
});

test("saving a refined template updates its existing draft without changing its ID or lifecycle state", async () => {
  let stored = savedRow();
  const fake = poolFor((sql, values) => {
    if (sql.startsWith("INSERT INTO public.generated_cafe_templates")) {
      stored = { ...stored, display_name: values?.[1], description: values?.[2], design_config: JSON.parse(String(values?.[3])), generation_metadata: JSON.parse(String(values?.[7])), status: "draft" };
      return { rows: [stored], rowCount: 1 };
    }
    if (sql.startsWith("SELECT template.template_id")) return { rows: [stored], rowCount: 1 };
  });
  const changed: GeneratedTemplate = { ...template, displayName: "Refined Cafe", generationMetadata: { ...template.generationMetadata!, model: "gemini-refine" } };
  const updated = await saveGeneratedTemplate(changed, adminId, fake.getPool);
  assert.equal(updated.templateId, template.templateId);
  assert.equal(updated.displayName, "Refined Cafe");
  assert.equal(updated.status, "draft");
});

test("save rejects duplicate persistent IDs with a conflict and rolls back", async () => {
  const fake = poolFor((sql) => {
    if (sql.startsWith("INSERT INTO public.generated_cafe_templates")) throw Object.assign(new Error("duplicate"), { code: "23505" });
  });
  await assert.rejects(saveGeneratedTemplate(template, adminId, fake.getPool), (error: unknown) => error instanceof ApiError && error.statusCode === 409 && error.code === "GENERATED_TEMPLATE_ID_CONFLICT");
  assert.ok(fake.statements.includes("ROLLBACK"));
});

test("list returns validated saved rows with pagination metadata", async () => {
  const fake = poolFor((sql) => {
    if (sql.startsWith("SELECT count(*)")) return { rows: [{ total: 15 }], rowCount: 1 };
    if (sql.startsWith("SELECT template.template_id")) return { rows: [savedRow()], rowCount: 1 };
  });
  const result = await listGeneratedTemplates({ limit: 10, offset: 5 }, fake.getPool);
  assert.deepEqual({ limit: result.limit, offset: result.offset, total: result.total }, { limit: 10, offset: 5, total: 15 });
  assert.equal(result.templates[0]?.templateId, template.templateId);
});

test("get returns a saved template and uses 404 when the ID does not exist", async () => {
  const present = poolFor((sql) => sql.startsWith("SELECT template.template_id") ? { rows: [savedRow()], rowCount: 1 } : undefined);
  assert.equal((await getGeneratedTemplate(template.templateId, present.getPool)).templateId, template.templateId);
  const missing = poolFor(() => ({ rows: [], rowCount: 0 }));
  await assert.rejects(getGeneratedTemplate(template.templateId, missing.getPool), (error: unknown) => error instanceof ApiError && error.statusCode === 404);
});

test("editing a draft only updates its design configuration and preserves identity and generation metadata", async () => {
  const before = { ...savedRow(), is_visible: false };
  const changedConfig = structuredClone(template.designConfig);
  changedConfig.palette.primary = "#aa2211";
  let updateSql = "";
  const fake = poolFor((sql, values) => {
    if (sql.startsWith("UPDATE public.generated_cafe_templates SET design_config")) {
      updateSql = sql;
      return { rows: [{ template_id: template.templateId }], rowCount: 1 };
    }
    if (sql.startsWith("SELECT template.template_id")) return { rows: [{ ...before, design_config: changedConfig }], rowCount: 1 };
  });
  const result = await updateGeneratedTemplateDesignConfig(template.templateId, changedConfig, fake.getPool);
  assert.deepEqual(result.designConfig, changedConfig);
  assert.equal(result.templateId, template.templateId);
  assert.equal(result.createdAt, template.createdAt);
  assert.deepEqual(result.generationMetadata, template.generationMetadata);
  assert.equal(result.isVisible, false);
  assert.match(updateSql, /SET design_config=\$2::jsonb,content_revision=content_revision\+1,updated_at=clock_timestamp\(\)[\s\S]*status='draft'/u);
  assert.doesNotMatch(updateSql, /display_name=|description=|generation_metadata=|created_by_admin_user_id=/u);
});

test("only drafts can be edited", async () => {
  const active = poolFor((sql) => sql.startsWith("UPDATE public.generated_cafe_templates SET design_config") ? { rows: [], rowCount: 0 } : sql.startsWith("SELECT status") ? { rows: [{ status: "archived" }], rowCount: 1 } : undefined);
  await assert.rejects(updateGeneratedTemplateDesignConfig(template.templateId, template.designConfig, active.getPool), (error: unknown) => error instanceof ApiError && error.code === "GENERATED_TEMPLATE_NOT_EDITABLE");

});

test("generated content and visual defaults save atomically while preserving identity and generation metadata", async () => {
  const content = createInitialCafeTemplateDefaults("modern-editorial");
  content.businessName = "Generated content defaults";
  content.menu!.title = "Saved menu title";
  const changedDesign = structuredClone(template.designConfig);
  changedDesign.palette.primary = "#176b4e";
  const saved = { ...savedRow(), content_config: content, content_revision: 3, design_config: changedDesign };
  let updateStatement = "";
  const fake = poolFor((sql) => {
    if (sql.startsWith("UPDATE public.generated_cafe_templates")) { updateStatement = sql; return { rows: [{ template_id: template.templateId }], rowCount: 1 }; }
    if (sql.startsWith("SELECT template.template_id")) return { rows: [saved], rowCount: 1 };
  });
  const result = await updateGeneratedTemplateDefaults(template.templateId, 2, changedDesign, content, fake.getPool);
  assert.equal(result.templateId, template.templateId);
  assert.equal(result.createdAt, template.createdAt);
  assert.deepEqual(result.generationMetadata, template.generationMetadata);
  assert.deepEqual(result.designConfig, changedDesign);
  assert.equal(result.contentConfig?.businessName, "Generated content defaults");
  assert.equal(result.contentConfig?.menu?.title, "Saved menu title");
  assert.equal(result.contentRevision, 3);
  assert.match(updateStatement, /SET design_config=\$3::jsonb,content_config=\$4::jsonb,content_revision=content_revision\+1/u);
  assert.match(updateStatement, /content_revision=\$2 AND status='draft'/u);
});

test("library listing includes hidden drafts and keeps hidden distinct from archived", async () => {
  const hiddenDraft = { ...savedRow("draft"), is_visible: false };
  const hiddenArchived = { ...savedRow("archived"), template_id: "generated-cafe-archived-1234", is_visible: false };
  const fake = poolFor((sql) => sql.startsWith("SELECT count(*)") ? { rows: [{ total: 2 }], rowCount: 1 } : sql.startsWith("SELECT template.template_id") ? { rows: [hiddenDraft, hiddenArchived], rowCount: 2 } : undefined);
  const result = await listGeneratedTemplates({ limit: 20, offset: 0 }, fake.getPool);
  assert.equal(result.templates.length, 2);
  assert.equal(result.templates[0]?.isVisible, false);
  assert.equal(result.templates[0]?.status, "draft");
  assert.equal(result.templates[1]?.isVisible, false);
  assert.equal(result.templates[1]?.status, "archived");
});
