import { GeneratedTemplateIdSchema, SelectableBuiltInTemplateIdSchema } from "@habesha/contracts";
import type { ManagedDatabasePool } from "../database/pool.js";
import { ApiError } from "../errors/apiError.js";
import { withTransaction } from "../database/transaction.js";

type GetPool = () => Pick<ManagedDatabasePool, "connect">;
export interface TemplateVisibility { templateId: string; isVisible: boolean; isFeatured: boolean; featuredAt: string | null }
export interface PublicBuiltInTemplateState { templateId: string; featuredAt: string }

export async function listPublicVisibleBuiltInTemplateIds(getPool: GetPool): Promise<string[]> {
  const client = await getPool().connect();
  try {
    const ids = [...SelectableBuiltInTemplateIdSchema.options];
    await client.query("INSERT INTO public.platform_template_visibility(template_id) SELECT unnest($1::text[]) ON CONFLICT(template_id) DO NOTHING", [ids]);
    const result = await client.query<{ template_id: string }>(
      "SELECT template_id FROM public.platform_template_visibility WHERE template_id=ANY($1::text[]) AND is_visible=true ORDER BY template_id",
      [ids],
    );
    return result.rows.map((row) => row.template_id);
  } finally { client.release(); }
}

export async function getPublicBuiltInTemplateState(getPool: GetPool): Promise<{ visibleTemplateIds: string[]; featuredTemplates: PublicBuiltInTemplateState[]; count: number }> {
  const client = await getPool().connect();
  try {
    const ids = [...SelectableBuiltInTemplateIdSchema.options];
    await client.query("INSERT INTO public.platform_template_visibility(template_id) SELECT unnest($1::text[]) ON CONFLICT(template_id) DO NOTHING", [ids]);
    const [visible, featured, count] = await Promise.all([
      client.query<{ template_id: string }>("SELECT template_id FROM public.platform_template_visibility WHERE template_id=ANY($1::text[]) AND is_visible=true ORDER BY template_id", [ids]),
      client.query<{ template_id: string; featured_at: Date | string }>("SELECT template_id,featured_at FROM public.platform_template_visibility WHERE template_id=ANY($1::text[]) AND is_visible=true AND is_featured=true ORDER BY featured_at DESC,template_id", [ids]),
      client.query<{ count: number | string }>("SELECT count(*)::int AS count FROM public.platform_template_visibility WHERE template_id=ANY($1::text[]) AND is_visible=true", [ids]),
    ]);
    return {
      visibleTemplateIds: visible.rows.map((row) => row.template_id),
      featuredTemplates: featured.rows.map((row) => ({ templateId: row.template_id, featuredAt: row.featured_at instanceof Date ? row.featured_at.toISOString() : row.featured_at })),
      count: Number(count.rows[0]?.count ?? 0),
    };
  } finally { client.release(); }
}

export async function listTemplateVisibility(getPool: GetPool): Promise<TemplateVisibility[]> {
  const client = await getPool().connect();
  try {
    await client.query("INSERT INTO public.platform_template_visibility(template_id) SELECT unnest($1::text[]) ON CONFLICT(template_id) DO NOTHING", [[...SelectableBuiltInTemplateIdSchema.options]]);
    const [visibility, generated] = await Promise.all([
      client.query<{ template_id: string; is_visible: boolean; is_featured: boolean; featured_at: Date | string | null }>("SELECT template_id,is_visible,is_featured,featured_at FROM public.platform_template_visibility"),
      client.query<{ template_id: string }>("SELECT template_id FROM public.generated_cafe_templates ORDER BY created_at DESC,template_id"),
    ]);
    const states = new Map(visibility.rows.map((row) => [row.template_id, row]));
    const ids = [...SelectableBuiltInTemplateIdSchema.options, ...generated.rows.map((row) => row.template_id)];
    return ids.map((templateId) => { const row = states.get(templateId); return { templateId, isVisible: row?.is_visible ?? true, isFeatured: row?.is_featured ?? false, featuredAt: row?.featured_at instanceof Date ? row.featured_at.toISOString() : row?.featured_at ?? null }; });
  } finally { client.release(); }
}

export async function setTemplateFeatured(templateIdInput: string, isFeatured: boolean, actorId: string, getPool: GetPool): Promise<TemplateVisibility> {
  const builtIn = SelectableBuiltInTemplateIdSchema.safeParse(templateIdInput).success;
  const generated = GeneratedTemplateIdSchema.safeParse(templateIdInput).success;
  if (!builtIn && !generated) throw new ApiError(404, "TEMPLATE_NOT_FOUND", "The requested template was not found.");
  return withTransaction(async (tx) => {
    // Serialize all Featured changes so concurrent requests cannot exceed the collection limit.
    await tx.query("SELECT pg_advisory_xact_lock(1482184811)");
    if (generated) {
      const exists = await tx.query("SELECT 1 FROM public.generated_cafe_templates WHERE template_id=$1", [templateIdInput]);
      if (!exists.rows[0]) throw new ApiError(404, "TEMPLATE_NOT_FOUND", "The requested template was not found.");
    }
    const [currentResult, countResult] = await Promise.all([
      tx.query<{ is_featured: boolean }>("SELECT is_featured FROM public.platform_template_visibility WHERE template_id=$1", [templateIdInput]),
      tx.query<{ count: number | string }>("SELECT count(*)::int AS count FROM public.platform_template_visibility WHERE is_featured=true"),
    ]);
    const currentlyFeatured = currentResult.rows[0]?.is_featured ?? false;
    const featuredCount = Number(countResult.rows[0]?.count ?? 0);
    if (isFeatured && !currentlyFeatured && featuredCount >= 3) {
      throw new ApiError(409, "FEATURED_TEMPLATE_LIMIT_REACHED", "You can feature a maximum of 3 templates.");
    }
    if (!isFeatured && currentlyFeatured && featuredCount <= 1) {
      throw new ApiError(409, "FEATURED_TEMPLATE_MINIMUM_REQUIRED", "You must have at least 1 Featured template.");
    }
    const result = await tx.query<{ template_id: string; is_visible: boolean; is_featured: boolean; featured_at: Date | string | null }>(
      `INSERT INTO public.platform_template_visibility(template_id,is_featured,featured_at,updated_by_admin_user_id,updated_at)
       VALUES($1,$2,CASE WHEN $2 THEN clock_timestamp() ELSE NULL END,$3,clock_timestamp()) ON CONFLICT(template_id) DO UPDATE
       SET is_featured=EXCLUDED.is_featured,featured_at=CASE WHEN EXCLUDED.is_featured THEN COALESCE(public.platform_template_visibility.featured_at,clock_timestamp()) ELSE NULL END,updated_by_admin_user_id=EXCLUDED.updated_by_admin_user_id,updated_at=EXCLUDED.updated_at
       RETURNING template_id,is_visible,is_featured,featured_at`,
      [templateIdInput, isFeatured, actorId],
    );
    const row = result.rows[0];
    if (!row) throw new Error("Template Featured state update returned no row.");
    return { templateId: row.template_id, isVisible: row.is_visible, isFeatured: row.is_featured, featuredAt: row.featured_at instanceof Date ? row.featured_at.toISOString() : row.featured_at };
  }, getPool);
}

export async function setTemplateVisibility(templateIdInput: string, isVisible: boolean, actorId: string, getPool: GetPool): Promise<TemplateVisibility> {
  const builtIn = SelectableBuiltInTemplateIdSchema.safeParse(templateIdInput).success;
  const generated = GeneratedTemplateIdSchema.safeParse(templateIdInput).success;
  if (!builtIn && !generated) throw new ApiError(404, "TEMPLATE_NOT_FOUND", "The requested template was not found.");
  const client = await getPool().connect();
  try {
    if (generated) {
      const exists = await client.query("SELECT 1 FROM public.generated_cafe_templates WHERE template_id=$1", [templateIdInput]);
      if (!exists.rows[0]) throw new ApiError(404, "TEMPLATE_NOT_FOUND", "The requested template was not found.");
    }
    const result = await client.query<{ template_id: string; is_visible: boolean; is_featured: boolean; featured_at: Date | string | null }>(
      `INSERT INTO public.platform_template_visibility(template_id,is_visible,updated_by_admin_user_id,updated_at)
       VALUES($1,$2,$3,clock_timestamp()) ON CONFLICT(template_id) DO UPDATE
       SET is_visible=EXCLUDED.is_visible,updated_by_admin_user_id=EXCLUDED.updated_by_admin_user_id,updated_at=EXCLUDED.updated_at
       RETURNING template_id,is_visible,is_featured,featured_at`,
      [templateIdInput, isVisible, actorId],
    );
    const row = result.rows[0];
    if (!row) throw new Error("Template visibility update returned no row.");
    return { templateId: row.template_id, isVisible: row.is_visible, isFeatured: row.is_featured, featuredAt: row.featured_at instanceof Date ? row.featured_at.toISOString() : row.featured_at };
  } finally { client.release(); }
}
