import express, { type Request, type Response, type Router } from "express";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import {
  AdminHomepageDiscardInputSchema,
  AdminHomepageDraftSaveInputSchema,
  AdminHomepagePublishInputSchema,
  GeneratedTemplateIdSchema,
  HomepageContentSchema,
  homepageMediaSources,
  makeApiSuccessResponse,
  migrateHomepageContent,
  resolveHomepageContent,
  sameJsonValue,
  type AdminHomepageDraftState,
  type AdminHomepageMedia,
  type HomepageContent,
} from "@habesha/contracts";
import { requireAuthenticatedAdmin, requireSessionCsrf } from "../../auth/authMiddleware.js";
import { ApiError } from "../../errors/apiError.js";
import { inspectWebsiteImage, MAX_MEDIA_FILE_BYTES } from "../../media/imageValidation.js";
import { discardDeletedImage, discardImage, imageLocationColumns, loadImage, locationValues, requestedWidth, sendImage, storeImage, type StoredImage, type StoredImageRow } from "../../media/publicImages.js";
import type { MediaStorage } from "../../media/mediaStorage.js";
import { validateRequest } from "../../middleware/validateRequest.js";
import type { DatabasePoolProvider } from "./health.routes.js";

type Queryable = { query: <Row extends Record<string, unknown> = Record<string, unknown>>(sql: string, values?: unknown[]) => Promise<{ rows: Row[]; rowCount?: number | null }> };
type EditorRow = {
  homepage_content?: unknown;
  homepage_draft_content?: unknown;
  homepage_revision?: number | null;
  homepage_draft_updated_at?: Date | string | null;
  homepage_published_at?: Date | string | null;
  setting_value?: string | null;
  generated_template_id?: string | null;
};
type MediaRow = { id: string; storage_key: string; media_type: "image/jpeg" | "image/png" | "image/webp"; original_filename: string; width: number; height: number; size_bytes: string | number; created_at: Date | string };

const EDITOR_COLUMNS = "homepage_content,homepage_draft_content,homepage_revision,homepage_draft_updated_at,homepage_published_at,setting_value,generated_template_id";
const iso = (value: Date | string | null | undefined) => value == null ? null : new Date(value).toISOString();
const conflict = () => new ApiError(409, "HOMEPAGE_DRAFT_CONFLICT", "The home page was changed in another tab or by another administrator. Reload the editor to see the latest version.");

/**
 * Reads stored content of any version (see `migrateHomepageContent`). The homepage demonstration lives in
 * its own columns, managed by the demo-template endpoints, so it always overrides the stored copy.
 */
export function readEditorContent(stored: unknown, row: EditorRow): HomepageContent {
  const content = migrateHomepageContent(stored).content;
  const generated = GeneratedTemplateIdSchema.safeParse(row.generated_template_id);
  const demo = { ...content.demo };
  if (row.setting_value) demo.templateId = row.setting_value as HomepageContent["demo"]["templateId"];
  if (generated.success) demo.generatedTemplateId = generated.data; else delete demo.generatedTemplateId;
  return HomepageContentSchema.parse({ ...content, demo });
}

/** Two documents that render the same page: defaults filled in, stale accents resolved. */
export function samePage(a: HomepageContent, b: HomepageContent): boolean {
  return sameJsonValue(resolveHomepageContent(a), resolveHomepageContent(b));
}

export function editorState(row: EditorRow): AdminHomepageDraftState {
  const published = readEditorContent(row.homepage_content, row);
  const draft = row.homepage_draft_content == null ? published : readEditorContent(row.homepage_draft_content, row);
  const hasDraft = row.homepage_draft_content != null && !samePage(draft, published);
  return {
    draft, published, hasDraft,
    revision: row.homepage_revision ?? 0,
    draftSavedAt: hasDraft ? iso(row.homepage_draft_updated_at) : null,
    publishedAt: iso(row.homepage_published_at),
  };
}

/** Top-level content keys whose values differ: the sections a publish changes. */
export function changedHomepageSections(beforeContent: HomepageContent, afterContent: HomepageContent): string[] {
  const before = resolveHomepageContent(beforeContent), after = resolveHomepageContent(afterContent);
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  keys.delete("version");
  return [...keys].filter((key) => !sameJsonValue((before as Record<string, unknown>)[key], (after as Record<string, unknown>)[key])).sort();
}

const mediaIdOf = (src: string) => src.slice("/media/".length);

/** Every uploaded image the content names must still be in the library. */
async function assertMediaExists(client: Queryable, content: HomepageContent) {
  const ids = homepageMediaSources(content).map(mediaIdOf);
  if (!ids.length) return;
  const found = await client.query<{ id: string }>("SELECT id FROM public.platform_homepage_media WHERE id = ANY($1::uuid[])", [ids]);
  const known = new Set(found.rows.map((row) => row.id));
  if (ids.some((id) => !known.has(id))) throw new ApiError(400, "HOMEPAGE_IMAGE_MISSING", "An image in the draft is no longer in the image library. Choose another image and try again.");
}

/** Checks a publish needs beyond the schema: the carousel must not be empty while it is shown. */
function assertPublishable(content: HomepageContent) {
  if (content.sections.visibility.templates && content.featuredTemplates && content.featuredTemplates.length === 0) {
    throw new ApiError(400, "HOMEPAGE_NO_FEATURED_TEMPLATES", "Feature at least one template, or hide the Featured templates section, before publishing.");
  }
}

async function lockRow(client: Queryable): Promise<EditorRow> {
  const result = await client.query<EditorRow>(`SELECT ${EDITOR_COLUMNS} FROM public.platform_homepage_settings WHERE setting_key='demo_template_id' FOR UPDATE`);
  const row = result.rows[0];
  if (!row) throw new ApiError(500, "HOMEPAGE_SETTINGS_MISSING", "Home page settings are not configured.");
  return row;
}

function toMedia(row: MediaRow, draftSources: Set<string>, publishedSources: Set<string>): AdminHomepageMedia {
  const src = `/media/${row.id}`;
  return {
    id: row.id, src, fileName: row.original_filename, mediaType: row.media_type, width: row.width, height: row.height,
    sizeBytes: Number(row.size_bytes), createdAt: iso(row.created_at)!,
    usedIn: [...(draftSources.has(src) ? ["draft" as const] : []), ...(publishedSources.has(src) ? ["published" as const] : [])],
  };
}

/** Upload names come from a header; keep a short, printable file name. */
export function cleanFileName(value: string | undefined): string {
  let decoded = "";
  try { decoded = decodeURIComponent(value ?? ""); } catch { decoded = value ?? ""; }
  const name = decoded.split(/[\\/]/u).pop()!.replace(/[\u0000-\u001f\u007f<>"]/gu, "").trim().slice(0, 200);
  return name || "image";
}

/** The Home page editor's endpoints, mounted on the admin homepage router (admin session already required). */
export function registerHomepageEditorRoutes(router: Router, getPool: DatabasePoolProvider, storage?: MediaStorage) {
  router.get("/draft", async (_req, res, next) => {
    const client = await getPool().connect();
    try {
      const result = await client.query<EditorRow>(`SELECT ${EDITOR_COLUMNS} FROM public.platform_homepage_settings WHERE setting_key='demo_template_id'`);
      res.set("Cache-Control", "private, no-store").status(200).json(makeApiSuccessResponse(editorState(result.rows[0] ?? {})));
    } catch (error) { next(error); } finally { client.release(); }
  });

  router.put("/draft", requireSessionCsrf, validateRequest({ body: AdminHomepageDraftSaveInputSchema }), async (req, res, next) => {
    const body = res.locals.validated?.body as z.infer<typeof AdminHomepageDraftSaveInputSchema>;
    const client = await getPool().connect();
    try {
      await client.query("BEGIN");
      const row = await lockRow(client);
      if ((row.homepage_revision ?? 0) !== body.revision) throw conflict();
      const published = readEditorContent(row.homepage_content, row);
      const draft = readEditorContent(body.content, row);
      await assertMediaExists(client, draft);
      // A draft identical to the published homepage is no draft at all.
      const stored = samePage(draft, published) ? null : JSON.stringify(draft);
      const updated = await client.query<EditorRow>(`UPDATE public.platform_homepage_settings
        SET homepage_draft_content=$1::jsonb, homepage_revision=homepage_revision+1, homepage_draft_updated_at=CASE WHEN $1::jsonb IS NULL THEN NULL ELSE clock_timestamp() END,
            homepage_draft_updated_by_user_id=$2
        WHERE setting_key='demo_template_id' RETURNING ${EDITOR_COLUMNS}`, [stored, req.authenticatedUser!.id]);
      await client.query("COMMIT");
      res.set("Cache-Control", "private, no-store").status(200).json(makeApiSuccessResponse(editorState(updated.rows[0]!), "Draft saved."));
    } catch (error) { await client.query("ROLLBACK").catch(() => undefined); next(error); } finally { client.release(); }
  });

  router.post("/publish", requireSessionCsrf, validateRequest({ body: AdminHomepagePublishInputSchema }), async (req, res, next) => {
    const { revision } = res.locals.validated?.body as z.infer<typeof AdminHomepagePublishInputSchema>;
    const client = await getPool().connect();
    try {
      await client.query("BEGIN");
      const row = await lockRow(client);
      if ((row.homepage_revision ?? 0) !== revision) throw conflict();
      const state = editorState(row);
      if (!state.hasDraft) throw new ApiError(409, "HOMEPAGE_NOTHING_TO_PUBLISH", "There are no unpublished changes.");
      assertPublishable(state.draft);
      await assertMediaExists(client, state.draft);
      const sections = changedHomepageSections(state.published, state.draft);
      const updated = await client.query<EditorRow>(`UPDATE public.platform_homepage_settings
        SET homepage_content=$1::jsonb, homepage_draft_content=NULL, homepage_draft_updated_at=NULL, homepage_revision=homepage_revision+1,
            homepage_published_at=clock_timestamp(), homepage_published_by_user_id=$2, updated_by_user_id=$2, updated_at=clock_timestamp()
        WHERE setting_key='demo_template_id' RETURNING ${EDITOR_COLUMNS}`, [JSON.stringify(state.draft), req.authenticatedUser!.id]);
      await client.query("INSERT INTO public.platform_homepage_setting_audit_events(admin_user_id,previous_value,new_value,reason) VALUES($1,$2,$3,$4)", [
        req.authenticatedUser!.id,
        JSON.stringify({ action: "publish", revision }),
        JSON.stringify({ action: "publish", sections }),
        "Published from the Home page editor.",
      ]);
      await client.query("COMMIT");
      res.set("Cache-Control", "private, no-store").status(200).json(makeApiSuccessResponse(editorState(updated.rows[0]!), "Home page published."));
    } catch (error) { await client.query("ROLLBACK").catch(() => undefined); next(error); } finally { client.release(); }
  });

  router.post("/draft/discard", requireSessionCsrf, validateRequest({ body: AdminHomepageDiscardInputSchema }), async (req, res, next) => {
    const { revision } = res.locals.validated?.body as z.infer<typeof AdminHomepageDiscardInputSchema>;
    const client = await getPool().connect();
    try {
      await client.query("BEGIN");
      const row = await lockRow(client);
      if ((row.homepage_revision ?? 0) !== revision) throw conflict();
      const updated = await client.query<EditorRow>(`UPDATE public.platform_homepage_settings
        SET homepage_draft_content=NULL, homepage_draft_updated_at=NULL, homepage_revision=homepage_revision+1, homepage_draft_updated_by_user_id=$1
        WHERE setting_key='demo_template_id' RETURNING ${EDITOR_COLUMNS}`, [req.authenticatedUser!.id]);
      await client.query("COMMIT");
      res.set("Cache-Control", "private, no-store").status(200).json(makeApiSuccessResponse(editorState(updated.rows[0]!), "Draft discarded."));
    } catch (error) { await client.query("ROLLBACK").catch(() => undefined); next(error); } finally { client.release(); }
  });

  router.get("/media", async (_req, res, next) => {
    const client = await getPool().connect();
    try {
      const [media, settings] = await Promise.all([
        client.query<MediaRow>("SELECT id,storage_key,media_type,original_filename,width,height,size_bytes,created_at FROM public.platform_homepage_media ORDER BY created_at DESC, id LIMIT 500"),
        client.query<EditorRow>(`SELECT ${EDITOR_COLUMNS} FROM public.platform_homepage_settings WHERE setting_key='demo_template_id'`),
      ]);
      const row = settings.rows[0] ?? {};
      const draftSources = new Set(homepageMediaSources(row.homepage_draft_content));
      const publishedSources = new Set(homepageMediaSources(row.homepage_content));
      res.set("Cache-Control", "private, no-store").status(200).json(makeApiSuccessResponse(media.rows.map((item) => toMedia(item, draftSources, publishedSources))));
    } catch (error) { next(error); } finally { client.release(); }
  });

  router.post("/media", requireSessionCsrf, express.raw({ type: () => true, limit: MAX_MEDIA_FILE_BYTES }), async (req, res, next) => {
    let stored: StoredImage | undefined;
    try {
      if (!storage) throw new ApiError(503, "HOMEPAGE_MEDIA_UNAVAILABLE", "Homepage image storage is unavailable.");
      const type = req.get("content-type")?.split(";", 1)[0]?.trim().toLowerCase();
      if (!type || !["application/octet-stream", "image/jpeg", "image/png", "image/webp"].includes(type)) throw new ApiError(415, "UNSUPPORTED_IMAGE", "Upload a JPEG, PNG or WebP image.");
      if (!Buffer.isBuffer(req.body) || req.body.length === 0) throw new ApiError(400, "INVALID_IMAGE_BODY", "The image upload body is invalid.");
      const image = inspectWebsiteImage(req.body);
      const id = randomUUID();
      stored = await storeImage(storage, { kind: "homepage" }, id, req.body, image);
      const client = await getPool().connect();
      try {
        const inserted = await client.query<MediaRow>(`INSERT INTO public.platform_homepage_media(id,storage_key,media_type,original_filename,width,height,size_bytes,created_by_admin_user_id,provider,cloudinary_public_id,cloudinary_version,cloudinary_format)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id,storage_key,media_type,original_filename,width,height,size_bytes,created_at`,
          [id, stored.storageKey, image.mediaType, cleanFileName(req.get("x-original-filename")), image.width, image.height, req.body.length, req.authenticatedUser!.id, ...locationValues(stored, "storage")]);
        res.status(201).json(makeApiSuccessResponse(toMedia(inserted.rows[0]!, new Set(), new Set()), "Image uploaded."));
      } finally { client.release(); }
    } catch (error) {
      if (stored && storage) await discardImage(storage, stored).catch(() => undefined);
      next(error);
    }
  });

  router.delete("/media/:id", requireSessionCsrf, validateRequest({ params: z.object({ id: z.uuid() }).strict() }), async (req, res, next) => {
    const { id } = res.locals.validated?.params as { id: string };
    const client = await getPool().connect();
    let removedImage: StoredImageRow | undefined;
    try {
      await client.query("BEGIN");
      const row = await lockRow(client);
      const src = `/media/${id}`;
      if (homepageMediaSources(row.homepage_content).includes(src)) throw new ApiError(409, "HOMEPAGE_IMAGE_PUBLISHED", "The published home page uses this image. Replace it and publish before deleting it.");
      if (homepageMediaSources(row.homepage_draft_content).includes(src)) throw new ApiError(409, "HOMEPAGE_IMAGE_IN_DRAFT", "The draft uses this image. Replace it in the draft before deleting it.");
      const removed = await client.query<StoredImageRow>(`DELETE FROM public.platform_homepage_media WHERE id=$1 RETURNING storage_key,media_type,${imageLocationColumns()}`, [id]);
      if (!removed.rows[0]) throw new ApiError(404, "MEDIA_NOT_FOUND", "The requested image was not found.");
      removedImage = removed.rows[0];
      await client.query("COMMIT");
    } catch (error) { await client.query("ROLLBACK").catch(() => undefined); client.release(); next(error); return; }
    client.release();
    // The row is gone; a file left behind is harmless, so a storage error does not fail the request.
    if (storage && removedImage) await discardDeletedImage(storage, removedImage).catch(() => undefined);
    res.status(200).json(makeApiSuccessResponse({ id }, "Image deleted."));
  });
}

/**
 * Serves a homepage-editor image at `/media/<id>`. Anyone may load an image the published homepage
 * uses; an image only a draft uses is shown to signed-in administrators (for the editor preview).
 */
export async function serveHomepageMedia(id: string, req: Request, res: Response, storage: MediaStorage, getPool: DatabasePoolProvider): Promise<boolean> {
  const client = await getPool().connect();
  let row: (StoredImageRow & { published: boolean }) | undefined;
  try {
    const result = await client.query<StoredImageRow & { published: boolean }>(`SELECT media.storage_key, media.media_type, ${imageLocationColumns("media")},
        EXISTS(SELECT 1 FROM public.platform_homepage_settings settings WHERE settings.setting_key='demo_template_id'
          AND jsonb_path_exists(settings.homepage_content, '$.** ? (@ == $src)', jsonb_build_object('src', '/media/' || media.id::text))) AS published
      FROM public.platform_homepage_media media WHERE media.id=$1`, [id]);
    row = result.rows[0];
  } finally { client.release(); }
  if (!row) return false;
  if (!row.published) {
    const isAdmin = await new Promise<boolean>((resolve) => requireAuthenticatedAdmin(getPool)(req, res, (error?: unknown) => resolve(!error)));
    if (!isAdmin) return false;
  }
  sendImage(res, storage, await loadImage(row, storage), {
    cacheControl: row.published ? "public, max-age=300, must-revalidate" : "private, no-store",
    width: requestedWidth(req.query.w),
  });
  return true;
}
