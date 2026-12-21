import { Router } from "express";
import { z } from "zod";
import { AnalyticsEventInputSchema, AnalyticsQuerySchema, AnalyticsReportSchema, PublicRatingSummariesSchema, PublicReviewInputSchema, ReviewModerationInputSchema, SupportAssignmentSchema, SupportConversationCreateSchema, SupportListQuerySchema, SupportMessageInputSchema, SupportStatusUpdateSchema, makeApiSuccessResponse, parseMenuItemRouteKey } from "@habesha/contracts";
import type { ManagedDatabasePool } from "../../database/pool.js";
import { requireAuthenticatedAdmin, requireAuthenticatedUser, requireSessionCsrf } from "../../auth/authMiddleware.js";
import { env } from "../../config/env.js";
import { ApiError } from "../../errors/apiError.js";
import { validateRequest } from "../../middleware/validateRequest.js";
import { assignSupport, createSupportConversation, enforceEngagementRateLimit, getSupportUnreadCount, listSupport, listSupportAssignees, readSupport, replySupport, setSupportStatus } from "../../customers/engagementService.js";
import { getAnalytics, listOwnerReviews, listPublicRatingSummaries, listPublicReviews, moderateReview, submitReview, trackPublicView } from "../../publicSites/analyticsReviewService.js";
import { randomUUID } from "node:crypto";

type GetPool=()=>Pick<ManagedDatabasePool,"connect">;
/** A referrer from the platform itself: the host the request reached or the public origin's host (behind Vercel, Host is the API's own host name). */
function isOwnHost(referrerHost:string,requestHost:string|undefined):boolean{return referrerHost===requestHost||referrerHost===new URL(env.CORS_ORIGIN).host;}
const slugParams=z.object({slug:z.string().max(63).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/u)}).strict();
const websiteParams=z.object({websiteId:z.uuid()}).strict();

export function createCustomerSupportRouter(getPool:GetPool){
 const r=Router();r.use(requireAuthenticatedUser(getPool));r.use((req,_res,next)=>req.authenticatedUser?.platformRole==="client"?next():next(new ApiError(403,"CUSTOMER_ACCOUNT_REQUIRED","A customer account is required.")));
 r.get("/",validateRequest({query:SupportListQuerySchema}),async(req,res,next)=>{try{res.json(makeApiSuccessResponse(await listSupport(req.authenticatedUser!.id,res.locals.validated!.query as z.infer<typeof SupportListQuerySchema>,getPool)));}catch(e){next(e);}});
 r.post("/",requireSessionCsrf,validateRequest({body:SupportConversationCreateSchema}),async(req,res,next)=>{try{await enforceEngagementRateLimit(req.ip??"unknown","support_create",getPool);res.status(201).json(makeApiSuccessResponse(await createSupportConversation(req.authenticatedUser!.id,res.locals.validated!.body as z.infer<typeof SupportConversationCreateSchema>,getPool),"Your support request has been submitted."));}catch(e){next(e);}});
 r.get("/:conversationId",validateRequest({params:z.object({conversationId:z.uuid()})}),async(req,res,next)=>{try{res.json(makeApiSuccessResponse(await readSupport(req.authenticatedUser!.id,(res.locals.validated!.params as {conversationId:string}).conversationId,getPool)));}catch(e){next(e);}});
 r.post("/:conversationId/messages",requireSessionCsrf,validateRequest({params:z.object({conversationId:z.uuid()}),body:SupportMessageInputSchema}),async(req,res,next)=>{try{const p=res.locals.validated!.params as {conversationId:string};const b=res.locals.validated!.body as z.infer<typeof SupportMessageInputSchema>;await enforceEngagementRateLimit(req.ip??"unknown","support_reply",getPool);res.status(201).json(makeApiSuccessResponse(await replySupport(req.authenticatedUser!.id,false,p.conversationId,b.body,b.idempotencyKey,getPool)));}catch(e){next(e);}});
 return r;
}
export function createAdminSupportRouter(getPool:GetPool){
 const r=Router();r.use(requireAuthenticatedAdmin(getPool));
 r.get("/assignees",async(_req,res,next)=>{try{res.json(makeApiSuccessResponse({admins:await listSupportAssignees(getPool)}));}catch(e){next(e);}});
 r.get("/unread-count",async(req,res,next)=>{try{res.set("Cache-Control","private, no-store").json(makeApiSuccessResponse(await getSupportUnreadCount(req.authenticatedUser!.id,getPool)));}catch(e){next(e);}});
 r.get("/",validateRequest({query:SupportListQuerySchema}),async(req,res,next)=>{try{res.json(makeApiSuccessResponse(await listSupport(null,res.locals.validated!.query as z.infer<typeof SupportListQuerySchema>,getPool,req.authenticatedUser!.id)));}catch(e){next(e);}});
 r.get("/:conversationId",validateRequest({params:z.object({conversationId:z.uuid()})}),async(req,res,next)=>{try{res.json(makeApiSuccessResponse(await readSupport(null,(res.locals.validated!.params as {conversationId:string}).conversationId,getPool,req.authenticatedUser!.id)));}catch(e){next(e);}});
 r.post("/:conversationId/messages",requireSessionCsrf,validateRequest({params:z.object({conversationId:z.uuid()}),body:SupportMessageInputSchema}),async(req,res,next)=>{try{const p=res.locals.validated!.params as {conversationId:string};const b=res.locals.validated!.body as z.infer<typeof SupportMessageInputSchema>;res.status(201).json(makeApiSuccessResponse(await replySupport(req.authenticatedUser!.id,true,p.conversationId,b.body,b.idempotencyKey,getPool)));}catch(e){next(e);}});
 r.patch("/:conversationId/status",requireSessionCsrf,validateRequest({params:z.object({conversationId:z.uuid()}),body:SupportStatusUpdateSchema}),async(req,res,next)=>{try{const p=res.locals.validated!.params as {conversationId:string};const b=res.locals.validated!.body as z.infer<typeof SupportStatusUpdateSchema>;res.json(makeApiSuccessResponse(await setSupportStatus(req.authenticatedUser!.id,p.conversationId,b.status,getPool)));}catch(e){next(e);}});
 r.patch("/:conversationId/assignment",requireSessionCsrf,validateRequest({params:z.object({conversationId:z.uuid()}),body:SupportAssignmentSchema}),async(req,res,next)=>{try{const p=res.locals.validated!.params as {conversationId:string};const b=res.locals.validated!.body as z.infer<typeof SupportAssignmentSchema>;res.json(makeApiSuccessResponse(await assignSupport(req.authenticatedUser!.id,p.conversationId,b.adminId,getPool)));}catch(e){next(e);}});
 return r;
}
export function createAnalyticsRouter(getPool:GetPool){
 const r=Router();
 r.post("/:slug/track",validateRequest({params:slugParams,body:AnalyticsEventInputSchema}),async(req,res,next)=>{try{
  const {slug}=res.locals.validated!.params as z.infer<typeof slugParams>;const b=res.locals.validated!.body as z.infer<typeof AnalyticsEventInputSchema>;
  const bot=/bot|crawler|spider|headless|healthcheck|uptime/i.test(req.get("user-agent")??"");if(bot){res.status(204).end();return;}
  const visitorCookie=`hs_analytics_${slug}`;let visitor=req.cookies?.[visitorCookie] as string|undefined;let session=req.cookies?.[`${visitorCookie}_session`] as string|undefined;
  const parseCookie=(n:string)=>req.get("cookie")?.split(";").map(x=>x.trim()).find(x=>x.startsWith(`${n}=`))?.slice(n.length+1);
  visitor=visitor??parseCookie(visitorCookie);session=session??parseCookie(`${visitorCookie}_session`);
  if(!visitor||!/^[a-f0-9-]{36}$/iu.test(visitor))visitor=randomUUID();
  if(!session||!/^[a-f0-9-]{36}$/iu.test(session))session=randomUUID();
  res.cookie(visitorCookie,visitor,{httpOnly:true,sameSite:"lax",secure:req.secure,path:"/",maxAge:30*86400000});
  res.cookie(`${visitorCookie}_session`,session,{httpOnly:true,sameSite:"lax",secure:req.secure,path:"/",maxAge:30*60*1000});
  const ua=req.get("user-agent")??"";const device=/ipad|tablet|kindle|playbook/iu.test(ua)?"tablet":/mobile|iphone|android/iu.test(ua)?"mobile":ua?"desktop":"unknown";
  const segments=b.path.split("/").filter(Boolean);
  const safeSlug=/^[a-z0-9]+(?:-[a-z0-9]+)*$/u;
  const aggregatePath=b.path==="/"||b.path==="/menu"||b.path==="/products"?b.path
    :segments[0]==="menu"?"/menu/item"
      :segments[0]==="products"&&segments[1]&&safeSlug.test(segments[1])?`/products/${segments[1]}`
        :segments.length>0&&segments.at(-1)&&safeSlug.test(segments.at(-1)!)?`/page/${segments.at(-1)}`:"/page";
  let externalReferrer=b.referrer;try{if(externalReferrer&&isOwnHost(new URL(externalReferrer).host,req.get("host")))externalReferrer=undefined;}catch{externalReferrer=undefined;}
  const menuRoute = b.path.startsWith("/menu/") ? parseMenuItemRouteKey(b.path.slice("/menu/".length)) : undefined;
  const item = menuRoute && b.menuCategoryId === menuRoute[0] && b.menuItemId === menuRoute[1] && b.menuItemName
    ? { categoryId: menuRoute[0], itemId: menuRoute[1], name: b.menuItemName }
    : undefined;
  await trackPublicView(slug,aggregatePath,externalReferrer,device,visitor,session,req.ip??"unknown",getPool,item);res.status(204).end();
 }catch(e){if(e instanceof ApiError&&e.statusCode===404){res.status(204).end();return;}next(e);}});
 r.get("/:slug/ratings",validateRequest({params:slugParams}),async(req,res,next)=>{try{const {slug}=res.locals.validated!.params as {slug:string};res.json(makeApiSuccessResponse(PublicRatingSummariesSchema.parse(await listPublicRatingSummaries(slug,getPool))));}catch(e){next(e);}});
 const reviewTarget=z.object({productId:z.uuid().optional(),menuCategoryId:z.string().trim().min(1).max(120).optional(),menuItemId:z.string().trim().min(1).max(120).optional()}).strict().refine((value)=>(value.menuCategoryId===undefined)===(value.menuItemId===undefined)&&!(value.productId&&value.menuCategoryId),"Choose exactly one review target.");
 r.get("/:slug/reviews",validateRequest({params:slugParams,query:reviewTarget}),async(req,res,next)=>{try{const slug=(res.locals.validated!.params as {slug:string}).slug;const target=res.locals.validated!.query as z.infer<typeof reviewTarget>;res.json(makeApiSuccessResponse(await listPublicReviews(slug,getPool,target)));}catch(e){next(e);}});
 r.post("/:slug/reviews",validateRequest({params:slugParams,body:PublicReviewInputSchema}),async(req,res,next)=>{try{const {slug}=res.locals.validated!.params as {slug:string};res.status(201).json(makeApiSuccessResponse(await submitReview(slug,res.locals.validated!.body as z.infer<typeof PublicReviewInputSchema>,req.ip??"unknown",getPool),"Thank you. Your review is now published."));}catch(e){next(e);}});
 return r;
}
export function createWebsiteReviewsRouter(getPool:GetPool){
 const r=Router();r.use(requireAuthenticatedUser(getPool));r.use((req,_res,next)=>req.authenticatedUser?.platformRole==="client"?next():next(new ApiError(403,"CUSTOMER_ACCOUNT_REQUIRED","A customer account is required.")));
 r.get("/:websiteId/reviews",validateRequest({params:websiteParams,query:z.object({status:z.enum(["approved","rejected","hidden"]).optional()}).strict()}),async(req,res,next)=>{try{const p=res.locals.validated!.params as {websiteId:string};const q=res.locals.validated!.query as {status?:string};res.json(makeApiSuccessResponse({reviews:await listOwnerReviews(req.authenticatedUser!.id,p.websiteId,q.status,getPool)}));}catch(e){next(e);}});
 r.patch("/:websiteId/reviews/:reviewId",requireSessionCsrf,validateRequest({params:z.object({websiteId:z.uuid(),reviewId:z.uuid()}),body:ReviewModerationInputSchema}),async(req,res,next)=>{try{const p=res.locals.validated!.params as {websiteId:string;reviewId:string};const b=res.locals.validated!.body as z.infer<typeof ReviewModerationInputSchema>;res.json(makeApiSuccessResponse(await moderateReview(req.authenticatedUser!.id,p.websiteId,p.reviewId,b.status,getPool)));}catch(e){next(e);}});
 return r;
}
export function createWebsiteAnalyticsRouter(getPool:GetPool){
 const r=Router();r.use(requireAuthenticatedUser(getPool));r.get("/:websiteId/analytics",validateRequest({params:websiteParams,query:AnalyticsQuerySchema}),async(req,res,next)=>{try{const p=res.locals.validated!.params as {websiteId:string};const q=res.locals.validated!.query as z.infer<typeof AnalyticsQuerySchema>;const report=AnalyticsReportSchema.parse(await getAnalytics(req.authenticatedUser!.id,p.websiteId,q.range,getPool,new Date(),q.mode));res.set("Cache-Control","private, no-store").json(makeApiSuccessResponse(report));}catch(e){next(e);}});return r;
}
