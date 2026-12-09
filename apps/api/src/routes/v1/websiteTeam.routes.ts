import { Router } from "express";
import { z } from "zod";
import {
  CreateTeamInvitationResponseSchema, CreateTeamInvitationSchema, makeApiSuccessResponse, TeamInvitationLinkResponseSchema,
  ReplaceTeamInvitationResponseSchema, TeamInvitationsResponseSchema, TeamMembersResponseSchema,
  UpdateTeamMemberRoleSchema,
} from "@habesha/contracts";
import { ApiError } from "../../errors/apiError.js";
import { requireSessionCsrf } from "../../auth/authMiddleware.js";
import type { ManagedDatabasePool } from "../../database/pool.js";
import { validateRequest } from "../../middleware/validateRequest.js";
import { createTeamInvitationMailer, type TeamInvitationMailer } from "../../websites/teamInvitationMailer.js";
import {
  changeWebsiteMemberRole, createWebsiteInvitation, getWebsiteInvitationLink, listWebsiteInvitations, listWebsiteTeam,
  removeWebsiteMember, replaceWebsiteInvitation, reserveTeamOperationRateLimit, revokeWebsiteInvitation,
} from "../../websites/teamService.js";

type GetPool=()=>Pick<ManagedDatabasePool,"connect">;
const websiteParams=z.object({websiteId:z.uuid()}).strict();
const invitationParams=z.object({websiteId:z.uuid(),invitationId:z.uuid()}).strict();
const memberParams=z.object({websiteId:z.uuid(),memberId:z.uuid()}).strict();

export function createWebsiteTeamRouter(getPool:GetPool,mailer:TeamInvitationMailer=createTeamInvitationMailer(),origin="http://localhost:5173"){
  const router=Router();
  const customerOwner=(request:Parameters<typeof requireSessionCsrf>[0],next:(error?:unknown)=>void)=>{
    if(request.authenticatedUser?.platformRole!=="client"){
      next(new ApiError(403,"TEAM_OWNER_REQUIRED","Only the website customer owner can manage this team."));
      return false;
    }
    return true;
  };

  router.get("/:websiteId/team",validateRequest({params:websiteParams}),async(request,response,next)=>{
    try{const {websiteId}=response.locals.validated?.params as z.infer<typeof websiteParams>;const user=request.authenticatedUser!;
      response.status(200).json(makeApiSuccessResponse(TeamMembersResponseSchema.parse(await listWebsiteTeam(websiteId,user.id,user.platformRole==="admin"?"admin":"client",getPool))));
    }catch(error){next(error);}
  });
  router.get("/:websiteId/team/invitations",validateRequest({params:websiteParams}),async(request,response,next)=>{
    try{const {websiteId}=response.locals.validated?.params as z.infer<typeof websiteParams>;const user=request.authenticatedUser!;
      response.status(200).json(makeApiSuccessResponse(TeamInvitationsResponseSchema.parse(await listWebsiteInvitations(websiteId,user.id,getPool))));
    }catch(error){next(error);}
  });
  router.get("/:websiteId/team/invitations/:invitationId/link",validateRequest({params:invitationParams}),async(request,response,next)=>{
    try{
      const {websiteId,invitationId}=response.locals.validated?.params as z.infer<typeof invitationParams>;
      const user=request.authenticatedUser!;
      const link=TeamInvitationLinkResponseSchema.parse(await getWebsiteInvitationLink(websiteId,invitationId,user.id,user.platformRole==="admin"?"admin":"client",origin,getPool));
      response.set("Cache-Control","no-store").status(200).json(makeApiSuccessResponse(link));
    }catch(error){next(error);}
  });
  router.post("/:websiteId/team/invitations",requireSessionCsrf,validateRequest({params:websiteParams,body:CreateTeamInvitationSchema}),async(request,response,next)=>{
    try{if(!customerOwner(request,next))return;const {websiteId}=response.locals.validated?.params as z.infer<typeof websiteParams>;const body=response.locals.validated?.body as z.infer<typeof CreateTeamInvitationSchema>;
      await reserveTeamOperationRateLimit(request.ip??request.socket.remoteAddress??"unknown","invitation_create",getPool);
      const result=CreateTeamInvitationResponseSchema.parse(await createWebsiteInvitation({websiteId,...body},request.authenticatedUser!.id,mailer,origin,getPool));
      response.status(201).json(makeApiSuccessResponse(result,result.delivery==="email_sent"?"Invitation created and emailed.":"Invitation created. Share the link with the invited person."));
    }catch(error){next(error);}
  });
  router.post("/:websiteId/team/invitations/:invitationId/revoke",requireSessionCsrf,validateRequest({params:invitationParams}),async(request,response,next)=>{
    try{if(!customerOwner(request,next))return;const {websiteId,invitationId}=response.locals.validated?.params as z.infer<typeof invitationParams>;
      response.status(200).json(makeApiSuccessResponse(await revokeWebsiteInvitation(websiteId,invitationId,request.authenticatedUser!.id,getPool),"Invitation revoked."));
    }catch(error){next(error);}
  });
  router.post("/:websiteId/team/invitations/:invitationId/replace",requireSessionCsrf,validateRequest({params:invitationParams}),async(request,response,next)=>{
    try{if(!customerOwner(request,next))return;const {websiteId,invitationId}=response.locals.validated?.params as z.infer<typeof invitationParams>;
      await reserveTeamOperationRateLimit(request.ip??request.socket.remoteAddress??"unknown","invitation_create",getPool);
      const result=ReplaceTeamInvitationResponseSchema.parse(await replaceWebsiteInvitation(websiteId,invitationId,request.authenticatedUser!.id,mailer,origin,getPool));
      response.status(201).json(makeApiSuccessResponse(result,result.delivery==="email_sent"?"Replacement invitation emailed.":"Replacement invitation created. Share the link with the invited person."));
    }catch(error){next(error);}
  });
  router.patch("/:websiteId/team/members/:memberId",requireSessionCsrf,validateRequest({params:memberParams,body:UpdateTeamMemberRoleSchema}),async(request,response,next)=>{
    try{if(!customerOwner(request,next))return;const {websiteId,memberId}=response.locals.validated?.params as z.infer<typeof memberParams>;const {role}=response.locals.validated?.body as z.infer<typeof UpdateTeamMemberRoleSchema>;
      response.status(200).json(makeApiSuccessResponse(await changeWebsiteMemberRole(websiteId,memberId,request.authenticatedUser!.id,role,getPool),"Team member role updated."));
    }catch(error){next(error);}
  });
  router.delete("/:websiteId/team/members/:memberId",requireSessionCsrf,validateRequest({params:memberParams}),async(request,response,next)=>{
    try{if(!customerOwner(request,next))return;const {websiteId,memberId}=response.locals.validated?.params as z.infer<typeof memberParams>;
      response.status(200).json(makeApiSuccessResponse(await removeWebsiteMember(websiteId,memberId,request.authenticatedUser!.id,getPool),"Team member removed."));
    }catch(error){next(error);}
  });
  return router;
}
