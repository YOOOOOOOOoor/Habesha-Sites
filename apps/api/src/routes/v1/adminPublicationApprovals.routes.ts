import { Router } from "express";
import { z } from "zod";
import { makeApiSuccessResponse, AdminPublicationApprovalsSchema } from "@habesha/contracts";
import type { ManagedDatabasePool } from "../../database/pool.js";
import { requireAuthenticatedAdmin, requireSessionCsrf } from "../../auth/authMiddleware.js";
import { validateRequest } from "../../middleware/validateRequest.js";
import { listPublicationApprovalRequests, reviewPublicationApproval } from "../../websites/publishingService.js";

type GetPool=()=>Pick<ManagedDatabasePool,"connect">;
const querySchema=z.object({status:z.enum(["pending","approved","rejected"]).optional(),limit:z.coerce.number().int().min(1).max(100).default(25),offset:z.coerce.number().int().min(0).max(100000).default(0)}).strict();
const reviewSchema=z.discriminatedUnion("decision",[z.object({decision:z.literal("approve"),reason:z.string().trim().max(500).optional()}).strict(),z.object({decision:z.literal("reject"),reason:z.string().trim().min(1).max(500)}).strict()]);
export function createAdminPublicationApprovalsRouter(getPool:GetPool){const router=Router();router.use(requireAuthenticatedAdmin(getPool));
 router.get("/",validateRequest({query:querySchema}),async(_req,res,next)=>{try{const q=res.locals.validated?.query as z.infer<typeof querySchema>;res.status(200).json(makeApiSuccessResponse(AdminPublicationApprovalsSchema.parse(await listPublicationApprovalRequests(q,getPool))));}catch(e){next(e);}});
 router.post("/:requestId/review",requireSessionCsrf,validateRequest({params:z.object({requestId:z.uuid()}),body:reviewSchema}),async(req,res,next)=>{try{const {requestId}=res.locals.validated?.params as {requestId:string};const b=res.locals.validated?.body as z.infer<typeof reviewSchema>;res.status(200).json(makeApiSuccessResponse(await reviewPublicationApproval(requestId,req.authenticatedUser!.id,b.decision,b.reason,getPool),b.decision==="approve"?"Publication approved and is now live.":"Publication rejected."));}catch(e){next(e);}});
 return router;}
