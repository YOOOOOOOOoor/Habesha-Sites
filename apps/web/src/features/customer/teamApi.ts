import {
  CreateTeamInvitationResponseSchema, CreateTeamInvitationSchema, TeamInvitationAcceptResponseSchema,
  TeamInvitationLinkResponseSchema, TeamInvitationsResponseSchema, TeamMembersResponseSchema, UpdateTeamMemberRoleSchema,
} from "@habesha/contracts";
import { apiClient } from "@/lib/apiClient";
import { apiSuccessDataOf } from "@/features/customer/customerApiResponse";

export async function fetchWebsiteTeam(websiteId:string){
  const response=await apiClient.get(`/websites/${encodeURIComponent(websiteId)}/team`);
  return TeamMembersResponseSchema.parse(apiSuccessDataOf(response.data));
}
export async function fetchWebsiteInvitations(websiteId:string){
  const response=await apiClient.get(`/websites/${encodeURIComponent(websiteId)}/team/invitations`);
  return TeamInvitationsResponseSchema.parse(apiSuccessDataOf(response.data));
}
export async function fetchWebsiteInvitationLink(websiteId:string,invitationId:string){
  const response=await apiClient.get(`/websites/${encodeURIComponent(websiteId)}/team/invitations/${encodeURIComponent(invitationId)}/link`);
  return TeamInvitationLinkResponseSchema.parse(apiSuccessDataOf(response.data));
}
export async function createWebsiteInvitation(websiteId:string,input:{email:string;role:"editor"|"viewer"}){
  const response=await apiClient.post(`/websites/${encodeURIComponent(websiteId)}/team/invitations`,CreateTeamInvitationSchema.parse(input));
  return CreateTeamInvitationResponseSchema.parse(apiSuccessDataOf(response.data));
}
export async function replaceWebsiteInvitation(websiteId:string,invitationId:string){
  const response=await apiClient.post(`/websites/${encodeURIComponent(websiteId)}/team/invitations/${encodeURIComponent(invitationId)}/replace`);
  return CreateTeamInvitationResponseSchema.parse(apiSuccessDataOf(response.data));
}
export async function revokeWebsiteInvitation(websiteId:string,invitationId:string){
  const response=await apiClient.post(`/websites/${encodeURIComponent(websiteId)}/team/invitations/${encodeURIComponent(invitationId)}/revoke`);
  return apiSuccessDataOf(response.data) as {id:string;status:string};
}
export async function updateWebsiteMemberRole(websiteId:string,memberId:string,role:"editor"|"viewer"){
  const response=await apiClient.patch(`/websites/${encodeURIComponent(websiteId)}/team/members/${encodeURIComponent(memberId)}`,UpdateTeamMemberRoleSchema.parse({role}));
  return apiSuccessDataOf(response.data) as {userId:string;role:"editor"|"viewer"};
}
export async function removeWebsiteMember(websiteId:string,memberId:string){
  const response=await apiClient.delete(`/websites/${encodeURIComponent(websiteId)}/team/members/${encodeURIComponent(memberId)}`);
  return apiSuccessDataOf(response.data) as {userId:string;removed:true};
}
export async function acceptTeamInvitation(token:string){
  const response=await apiClient.post("/customer/team-invitations/accept",{token});
  return TeamInvitationAcceptResponseSchema.parse(apiSuccessDataOf(response.data));
}
