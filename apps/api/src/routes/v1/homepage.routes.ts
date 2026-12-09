import { Router } from "express";
import { z } from "zod";
import { SelectableCafeTemplateIdSchema, GeneratedTemplateIdSchema, HomepageWebsiteExampleInputSchema, makeApiSuccessResponse, normalizeGeneratedTemplateDesignConfig } from "@habesha/contracts";
import { requireAuthenticatedAdmin, requireSessionCsrf } from "../../auth/authMiddleware.js";
import type { DatabasePoolProvider } from "./health.routes.js";
import { validateRequest } from "../../middleware/validateRequest.js";
import { DEFAULT_HOMEPAGE_CONTENT, HomepageContentSchema, HomepageSectionSchema } from "@habesha/contracts";
import { ApiError } from "../../errors/apiError.js";
import express from "express";
import { randomUUID } from "node:crypto";
import type { MediaStorage } from "../../media/mediaStorage.js";
import { inspectImage, MAX_MEDIA_FILE_BYTES } from "../../media/imageValidation.js";

const builtInSelectionSchema = z.object({ templateId: SelectableCafeTemplateIdSchema, reason: z.string().trim().min(1).max(500) }).strict();
const generatedSelectionSchema = z.object({ generatedTemplateId: GeneratedTemplateIdSchema, reason: z.string().trim().min(1).max(500) }).strict();
const updateSchema = z.union([builtInSelectionSchema, generatedSelectionSchema]);
const homepageDemoContentSchema = z.object({ templateId: SelectableCafeTemplateIdSchema, generatedTemplateId: GeneratedTemplateIdSchema.optional() }).strict();

type HomepageDemoRow = { homepage_content?: unknown; setting_value?: string | null; generated_template_id?: string | null; design_config?: unknown };
const activeDemoTemplateId = (value: unknown) => SelectableCafeTemplateIdSchema.safeParse(value).success
  ? SelectableCafeTemplateIdSchema.parse(value)
  : "modern-editorial";
function setPersistedDemoSelection(contentInput: unknown, row: HomepageDemoRow) {
  const content = HomepageContentSchema.parse(contentInput ?? DEFAULT_HOMEPAGE_CONTENT);
  content.demo.templateId = activeDemoTemplateId(row.setting_value);
  if (row.generated_template_id) content.demo.generatedTemplateId = GeneratedTemplateIdSchema.parse(row.generated_template_id);
  else delete content.demo.generatedTemplateId;
  return content;
}
function selectionKey(templateId: string | null | undefined, generatedTemplateId: string | null | undefined): string {
  return generatedTemplateId ? `generated:${generatedTemplateId}` : activeDemoTemplateId(templateId);
}

function publicDemoSelection(row: HomepageDemoRow) {
  const templateId = activeDemoTemplateId(row.setting_value);
  if (!row.generated_template_id) {
    return { templateId };
  }

  const parsedGeneratedId = GeneratedTemplateIdSchema.safeParse(row.generated_template_id);
  if (!parsedGeneratedId.success) throw new ApiError(500, "HOMEPAGE_DEMO_CONFIGURATION_INVALID", "The homepage demonstration is temporarily unavailable.", { cause: parsedGeneratedId.error });
  if (row.design_config === undefined || row.design_config === null) {
    throw new ApiError(404, "GENERATED_TEMPLATE_NOT_FOUND", "The selected generated homepage demonstration was not found.");
  }
  let designConfig: ReturnType<typeof normalizeGeneratedTemplateDesignConfig>;
  try { designConfig = normalizeGeneratedTemplateDesignConfig(row.design_config); }
  catch (cause) { throw new ApiError(500, "GENERATED_TEMPLATE_CONFIGURATION_INVALID", "The selected generated homepage demonstration is temporarily unavailable.", { cause }); }
  return { templateId, generatedTemplateId: parsedGeneratedId.data, designConfig };
}

async function assertDemoTemplateSelectable(client: { query: (sql: string, values?: unknown[]) => Promise<{ rows: Array<Record<string, unknown>> }> }, generatedTemplateId: string): Promise<void> {
  const result = await client.query(`SELECT template.status,visibility.is_visible FROM public.generated_cafe_templates template
    LEFT JOIN public.platform_template_visibility visibility ON visibility.template_id=template.template_id WHERE template.template_id=$1`, [generatedTemplateId]);
  const row = result.rows[0];
  if (!row) throw new ApiError(404, "GENERATED_TEMPLATE_NOT_FOUND", "The generated template was not found.");
  if (row.is_visible !== true) throw new ApiError(409, "GENERATED_TEMPLATE_HIDDEN", "Show this generated template before selecting it for the homepage demonstration.");
  if (row.status === "archived") throw new ApiError(409, "GENERATED_TEMPLATE_ARCHIVED", "Archived generated templates cannot be selected for the homepage demonstration.");
}

async function assertBuiltInTemplateSelectable(client: { query: (sql: string, values?: unknown[]) => Promise<{ rows: Array<Record<string, unknown>> }> }, templateId: string): Promise<void> {
  const result = await client.query("SELECT is_visible FROM public.platform_template_visibility WHERE template_id=$1", [templateId]);
  if (result.rows[0]?.is_visible === false) throw new ApiError(409, "TEMPLATE_HIDDEN", "Show this template before selecting it for the homepage demonstration.");
}

async function selectHomepageDemo(client: { query: (sql: string, values?: unknown[]) => Promise<{ rows: Array<Record<string, unknown>> }> }, selection: { templateId?: string; generatedTemplateId?: string }, actorId: string, reason: string) {
  const current = await client.query("SELECT setting_value,generated_template_id FROM public.platform_homepage_settings WHERE setting_key='demo_template_id' FOR UPDATE");
  const row = current.rows[0];
  const fallbackTemplateId = selection.templateId ?? "modern-editorial";
  const generatedTemplateId = selection.generatedTemplateId ?? null;
  if (generatedTemplateId) await assertDemoTemplateSelectable(client, generatedTemplateId);
  else if (selection.templateId) await assertBuiltInTemplateSelectable(client, selection.templateId);
  const previousKey = selectionKey(row?.setting_value as string | undefined, row?.generated_template_id as string | null | undefined);
  const nextKey = selectionKey(fallbackTemplateId, generatedTemplateId);
  await client.query(
    `INSERT INTO public.platform_homepage_settings(setting_key,setting_value,generated_template_id,updated_by_user_id)
     VALUES('demo_template_id',$1,$2,$3)
     ON CONFLICT(setting_key) DO UPDATE SET setting_value=EXCLUDED.setting_value,generated_template_id=EXCLUDED.generated_template_id,updated_by_user_id=EXCLUDED.updated_by_user_id,updated_at=clock_timestamp()`,
    [generatedTemplateId ? null : fallbackTemplateId, generatedTemplateId, actorId],
  );
  if (previousKey !== nextKey) await client.query("INSERT INTO public.platform_homepage_setting_audit_events(admin_user_id,previous_value,new_value,reason) VALUES($1,$2,$3,$4)", [actorId, previousKey, nextKey, reason]);
  return { templateId: fallbackTemplateId, ...(generatedTemplateId ? { generatedTemplateId } : {}) };
}

export const homepageExampleInputSchema = HomepageWebsiteExampleInputSchema;
const exampleMediaSchema = z.object({ id:z.uuid(), imageUrl:z.string(), mediaType:z.enum(["image/jpeg","image/png"]) });

export async function readHomepageExampleMedia(assetId:string,storage:MediaStorage,getPool:DatabasePoolProvider) {
  const client=await getPool().connect();let row:{storage_key:string;media_type:"image/jpeg"|"image/png"}|undefined;
  try{const result=await client.query<{storage_key:string;media_type:"image/jpeg"|"image/png"}>("SELECT media.storage_key,media.media_type FROM public.platform_homepage_example_media media WHERE media.id=$1 AND EXISTS(SELECT 1 FROM public.platform_homepage_website_examples example WHERE example.preview_media_id=media.id AND example.enabled)",[assetId]);row=result.rows[0];}finally{client.release();}
  if(!row)throw new ApiError(404,"MEDIA_NOT_FOUND","The requested image was not found.");
  return {bytes:await storage.read(row.storage_key),mediaType:row.media_type};
}

export function createPublicHomepageRouter(getPool: DatabasePoolProvider, storage?:MediaStorage) {
  const router = Router();
  router.get("/content", async (_req, res, next) => {
    const client = await getPool().connect();
    try {
      const result = await client.query<HomepageDemoRow>("SELECT homepage_content,setting_value,generated_template_id FROM public.platform_homepage_settings WHERE setting_key='demo_template_id'");
      const content = setPersistedDemoSelection(result.rows[0]?.homepage_content, result.rows[0] ?? {});
      res.set("Cache-Control", "public, max-age=60, must-revalidate");
      res.status(200).json(makeApiSuccessResponse(content));
    } catch (error) { next(error); } finally { client.release(); }
  });
  router.get("/examples",async(_req,res,next)=>{const client=await getPool().connect();try{const result=await client.query("SELECT example.id,example.display_name AS \"displayName\",example.website_url AS \"websiteUrl\",'/media/'||media.id::text AS \"imageUrl\",example.description,example.display_order AS \"displayOrder\" FROM public.platform_homepage_website_examples example JOIN public.platform_homepage_example_media media ON media.id=example.preview_media_id WHERE example.enabled ORDER BY example.display_order,example.id");res.set("Cache-Control","public, max-age=60, must-revalidate").status(200).json(makeApiSuccessResponse(result.rows));}catch(error){next(error);}finally{client.release();}});
  router.get("/demo-template", async (_req, res, next) => {
    const client = await getPool().connect();
    try {
      const result = await client.query<HomepageDemoRow>(`SELECT settings.setting_value,settings.generated_template_id,generated_template.design_config
        FROM public.platform_homepage_settings settings
        LEFT JOIN public.generated_cafe_templates generated_template ON generated_template.template_id=settings.generated_template_id
        WHERE settings.setting_key='demo_template_id'`);
      const row = result.rows[0] ?? {};
      res.set("Cache-Control", "public, max-age=60, must-revalidate");
      res.status(200).json(makeApiSuccessResponse(publicDemoSelection(row)));
    } catch (error) { next(error); } finally { client.release(); }
  });
  return router;
}

export function createAdminHomepageRouter(getPool: DatabasePoolProvider,storage?:MediaStorage) {
  const router = Router();
  router.use(requireAuthenticatedAdmin(getPool));
  router.get("/content", async (_req, res, next) => {
    const client = await getPool().connect();
    try {
      const result = await client.query<HomepageDemoRow>("SELECT homepage_content,setting_value,generated_template_id FROM public.platform_homepage_settings WHERE setting_key='demo_template_id'");
      res.status(200).json(makeApiSuccessResponse(setPersistedDemoSelection(result.rows[0]?.homepage_content, result.rows[0] ?? {})));
    } catch (error) { next(error); } finally { client.release(); }
  });
  router.get("/examples",async(_req,res,next)=>{const client=await getPool().connect();try{const result=await client.query("SELECT example.id,example.display_name AS \"displayName\",example.website_url AS \"websiteUrl\",example.preview_media_id AS \"previewMediaId\",'/api/v1/admin/homepage/examples/media/'||media.id::text AS \"imageUrl\",example.description,example.display_order AS \"displayOrder\",example.enabled,example.created_at AS \"createdAt\",example.updated_at AS \"updatedAt\" FROM public.platform_homepage_website_examples example JOIN public.platform_homepage_example_media media ON media.id=example.preview_media_id ORDER BY example.display_order,example.id");res.set("Cache-Control","private, no-store").status(200).json(makeApiSuccessResponse(result.rows));}catch(error){next(error);}finally{client.release();}});
  router.get("/examples/media/:id",validateRequest({params:z.object({id:z.uuid()}).strict()}),async(req,res,next)=>{try{if(!storage)throw new ApiError(503,"HOMEPAGE_MEDIA_UNAVAILABLE","Homepage image storage is unavailable.");const {id}=res.locals.validated?.params as {id:string};const client=await getPool().connect();let row:{storage_key:string;media_type:"image/jpeg"|"image/png"}|undefined;try{const result=await client.query<{storage_key:string;media_type:"image/jpeg"|"image/png"}>("SELECT storage_key,media_type FROM public.platform_homepage_example_media WHERE id=$1",[id]);row=result.rows[0];}finally{client.release();}if(!row)throw new ApiError(404,"MEDIA_NOT_FOUND","The image was not found.");const image=await storage.read(row.storage_key);res.type(row.media_type).set("Cache-Control","private, no-store").set("X-Content-Type-Options","nosniff").set("Content-Disposition","inline").send(image);}catch(error){next(error);}});
  router.post("/examples/media",requireSessionCsrf,express.raw({type:()=>true,limit:MAX_MEDIA_FILE_BYTES}),async(req,res,next)=>{let key="";try{if(!storage)throw new ApiError(503,"HOMEPAGE_MEDIA_UNAVAILABLE","Homepage image storage is unavailable.");const type=req.get("content-type")?.split(";",1)[0]?.trim().toLowerCase();if(!type||!["application/octet-stream","image/jpeg","image/png"].includes(type))throw new ApiError(415,"UNSUPPORTED_IMAGE","Upload a JPEG or PNG image as a binary request body.");if(!Buffer.isBuffer(req.body))throw new ApiError(400,"INVALID_IMAGE_BODY","The image upload body is invalid.");const image=inspectImage(req.body);const id=randomUUID();key=`${id}.${image.extension}`;await storage.write(key,req.body);const client=await getPool().connect();try{await client.query("INSERT INTO public.platform_homepage_example_media(id,storage_key,media_type,width,height,size_bytes,created_by_admin_user_id) VALUES($1,$2,$3,$4,$5,$6,$7)",[id,key,image.mediaType,image.width,image.height,req.body.length,req.authenticatedUser!.id]);}finally{client.release();}res.status(201).json(makeApiSuccessResponse({id,imageUrl:`/media/${id}`,mediaType:image.mediaType}));}catch(error){if(key&&storage)await storage.remove(key).catch(()=>undefined);next(error);}});
  router.delete("/examples/media/:id",requireSessionCsrf,validateRequest({params:z.object({id:z.uuid()}).strict()}),async(req,res,next)=>{const client=await getPool().connect();try{const {id}=res.locals.validated?.params as {id:string};const removed=await client.query("DELETE FROM public.platform_homepage_example_media WHERE id=$1 AND NOT EXISTS(SELECT 1 FROM public.platform_homepage_website_examples WHERE preview_media_id=$1) RETURNING storage_key",[id]);if(!removed.rows[0])throw new ApiError(409,"HOMEPAGE_MEDIA_IN_USE","The image is in use or was not found.");if(storage)await storage.remove(String(removed.rows[0].storage_key));res.json(makeApiSuccessResponse({deletedId:id}));}catch(error){next(error);}finally{client.release();}});
  router.post("/examples",requireSessionCsrf,validateRequest({body:homepageExampleInputSchema}),async(req,res,next)=>{const client=await getPool().connect();try{const body=res.locals.validated?.body as z.infer<typeof homepageExampleInputSchema>;const media=await client.query("SELECT id FROM public.platform_homepage_example_media WHERE id=$1",[body.previewMediaId]);if(!media.rows.length)throw new ApiError(422,"INVALID_HOMEPAGE_MEDIA","Upload a homepage preview image first.");const result=await client.query("INSERT INTO public.platform_homepage_website_examples(display_name,website_url,preview_media_id,description,display_order,enabled,created_by_admin_user_id) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id,display_name AS \"displayName\",website_url AS \"websiteUrl\",preview_media_id AS \"previewMediaId\",'/api/v1/admin/homepage/examples/media/'||preview_media_id::text AS \"imageUrl\",description,display_order AS \"displayOrder\",enabled,created_at AS \"createdAt\",updated_at AS \"updatedAt\"",[body.displayName,body.websiteUrl,body.previewMediaId,body.description||null,body.displayOrder,body.enabled,req.authenticatedUser!.id]);res.status(201).json(makeApiSuccessResponse(result.rows[0]));}catch(error){next(error);}finally{client.release();}});
  router.put("/examples/:id",requireSessionCsrf,validateRequest({params:z.object({id:z.uuid()}).strict(),body:homepageExampleInputSchema}),async(req,res,next)=>{const client=await getPool().connect();try{const {id}=res.locals.validated?.params as {id:string};const body=res.locals.validated?.body as z.infer<typeof homepageExampleInputSchema>;const old=await client.query<{preview_media_id:string}>("SELECT preview_media_id FROM public.platform_homepage_website_examples WHERE id=$1",[id]);const result=await client.query("UPDATE public.platform_homepage_website_examples SET display_name=$2,website_url=$3,preview_media_id=$4,description=$5,display_order=$6,enabled=$7,updated_at=clock_timestamp() WHERE id=$1 AND EXISTS(SELECT 1 FROM public.platform_homepage_example_media WHERE id=$4) RETURNING id,display_name AS \"displayName\",website_url AS \"websiteUrl\",preview_media_id AS \"previewMediaId\",'/api/v1/admin/homepage/examples/media/'||preview_media_id::text AS \"imageUrl\",description,display_order AS \"displayOrder\",enabled,created_at AS \"createdAt\",updated_at AS \"updatedAt\"",[id,body.displayName,body.websiteUrl,body.previewMediaId,body.description||null,body.displayOrder,body.enabled]);if(!result.rows[0])throw new ApiError(404,"HOMEPAGE_EXAMPLE_NOT_FOUND","The homepage example was not found.");if(old.rows[0]&&old.rows[0].preview_media_id!==body.previewMediaId){const removed=await client.query("DELETE FROM public.platform_homepage_example_media WHERE id=$1 AND NOT EXISTS(SELECT 1 FROM public.platform_homepage_website_examples WHERE preview_media_id=$1) RETURNING storage_key",[old.rows[0].preview_media_id]);if(removed.rows[0]&&storage)await storage.remove(String(removed.rows[0].storage_key));}res.json(makeApiSuccessResponse(result.rows[0]));}catch(error){next(error);}finally{client.release();}});
  router.delete("/examples/:id",requireSessionCsrf,validateRequest({params:z.object({id:z.uuid()}).strict()}),async(req,res,next)=>{const client=await getPool().connect();try{const {id}=res.locals.validated?.params as {id:string};const removed=await client.query("DELETE FROM public.platform_homepage_website_examples WHERE id=$1 RETURNING preview_media_id",[id]);if(!removed.rows[0])throw new ApiError(404,"HOMEPAGE_EXAMPLE_NOT_FOUND","The homepage example was not found.");const mediaId=removed.rows[0].preview_media_id;const media=await client.query("DELETE FROM public.platform_homepage_example_media WHERE id=$1 AND NOT EXISTS(SELECT 1 FROM public.platform_homepage_website_examples WHERE preview_media_id=$1) RETURNING storage_key",[mediaId]);if(media.rows[0]&&storage)await storage.remove(String(media.rows[0].storage_key));res.json(makeApiSuccessResponse({deletedId:id}));}catch(error){next(error);}finally{client.release();}});
  router.put("/content/:section", requireSessionCsrf, validateRequest({ params: z.object({ section: HomepageSectionSchema }).strict(), body: z.object({ content: z.unknown(), reason: z.string().trim().min(1).max(500) }).strict() }), async (req, res, next) => {
    const section = (res.locals.validated?.params as { section: z.infer<typeof HomepageSectionSchema> }).section;
    const body = res.locals.validated?.body as { content: unknown; reason: string };
    const parsed = HomepageContentSchema.shape[section].safeParse(body.content);
    if (!parsed.success) { next(new ApiError(400, "INVALID_HOMEPAGE_CONTENT", "Check the submitted homepage section fields.", { cause: parsed.error })); return; }
    if (section === "demo" && !homepageDemoContentSchema.safeParse(parsed.data).success) { next(new ApiError(400, "INVALID_HOMEPAGE_CONTENT", "Choose one of the active Café & Bakery templates.")); return; }
    const client = await getPool().connect();
    try {
      await client.query("BEGIN");
      const result = await client.query<HomepageDemoRow>("SELECT homepage_content,setting_value,generated_template_id FROM public.platform_homepage_settings WHERE setting_key='demo_template_id' FOR UPDATE");
      const row = result.rows[0] ?? {};
      const current = setPersistedDemoSelection(row.homepage_content, row);
      const previous = section === "demo" ? selectionKey(row.setting_value, row.generated_template_id) : current[section];
      const updatedContent = { ...current, [section]: parsed.data };
      const selected = section === "demo" ? parsed.data as { templateId: string; generatedTemplateId?: string } : current.demo;
      updatedContent.demo = { ...updatedContent.demo, templateId: selected.templateId as typeof current.demo.templateId, ...(selected.generatedTemplateId ? { generatedTemplateId: selected.generatedTemplateId } : {}) };
      if (!selected.generatedTemplateId) delete updatedContent.demo.generatedTemplateId;
      const templateId = selected.generatedTemplateId ? null : selected.templateId;
      const generatedTemplateId = selected.generatedTemplateId ?? null;
      if (section === "demo" && generatedTemplateId) await assertDemoTemplateSelectable(client, generatedTemplateId);
      else if (section === "demo") await assertBuiltInTemplateSelectable(client, selected.templateId);
      const dbTemplateId = section === "demo" ? templateId : row.setting_value ?? null;
      await client.query("UPDATE public.platform_homepage_settings SET homepage_content=$1::jsonb,setting_value=$2,generated_template_id=$3,updated_by_user_id=$4,updated_at=clock_timestamp() WHERE setting_key='demo_template_id'", [JSON.stringify(updatedContent), dbTemplateId, generatedTemplateId, req.authenticatedUser!.id]);
      const next = section === "demo" ? selectionKey(dbTemplateId, generatedTemplateId) : parsed.data;
      const auditChanged = JSON.stringify(previous) !== JSON.stringify(next);
      if (auditChanged) await client.query("INSERT INTO public.platform_homepage_setting_audit_events(admin_user_id,previous_value,new_value,reason) VALUES($1,$2,$3,$4)", [req.authenticatedUser!.id, JSON.stringify({ section, value: previous }), JSON.stringify({ section, value: next }), body.reason]);
      await client.query("COMMIT");
      res.status(200).json(makeApiSuccessResponse(updatedContent[section], "Homepage section saved."));
    } catch (error) { await client.query("ROLLBACK"); next(error); } finally { client.release(); }
  });
  router.get("/demo-template", async (_req, res, next) => {
    const client = await getPool().connect();
    try {
      const result = await client.query<HomepageDemoRow>("SELECT setting_value,generated_template_id FROM public.platform_homepage_settings WHERE setting_key='demo_template_id'");
      const row = result.rows[0] ?? {};
      res.status(200).json(makeApiSuccessResponse({ templateId: activeDemoTemplateId(row.setting_value), ...(row.generated_template_id ? { generatedTemplateId: row.generated_template_id } : {}) }));
    } catch (error) { next(error); } finally { client.release(); }
  });
  router.put("/demo-template", requireSessionCsrf, validateRequest({ body: updateSchema }), async (req, res, next) => {
    const selection = res.locals.validated?.body as z.infer<typeof updateSchema>;
    const client = await getPool().connect();
    try {
      await client.query("BEGIN");
      const result = "templateId" in selection
        ? await selectHomepageDemo(client, { templateId: selection.templateId }, req.authenticatedUser!.id, selection.reason)
        : await selectHomepageDemo(client, { generatedTemplateId: selection.generatedTemplateId }, req.authenticatedUser!.id, selection.reason);
      await client.query("COMMIT");
      res.status(200).json(makeApiSuccessResponse(result));
    } catch (error) { await client.query("ROLLBACK"); next(error); } finally { client.release(); }
  });
  return router;
}
