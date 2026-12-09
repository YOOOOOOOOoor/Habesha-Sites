import { AcceptNewOwnerInvitationInputSchema, AcceptOwnerInvitationResponseSchema, CustomerSessionResponseDataSchema, InspectOwnerInvitationInputSchema, InspectOwnerInvitationResponseSchema } from "@habesha/contracts";
import { apiClient } from "@/lib/apiClient";
import { apiSuccessDataOf } from "@/features/customer/customerApiResponse";

export async function inspectOwnerInvitation(token:string){
  const response=await apiClient.post("/public/website-owner-invitations/inspect",InspectOwnerInvitationInputSchema.parse({token}));
  return InspectOwnerInvitationResponseSchema.parse(apiSuccessDataOf(response.data));
}
export async function acceptOwnerInvitationAsNewCustomer(input:{token:string;password:string;confirmPassword:string}){
  const response=await apiClient.post("/customer/website-owner-invitations/accept",AcceptNewOwnerInvitationInputSchema.parse(input));
  const data=apiSuccessDataOf(response.data) as Record<string,unknown>;
  return {session:CustomerSessionResponseDataSchema.parse({customer:data.customer,csrfToken:data.csrfToken,expiresAt:data.expiresAt}), invitation:AcceptOwnerInvitationResponseSchema.parse({websiteId:data.websiteId,websiteName:data.websiteName,accepted:data.accepted})};
}
export async function acceptOwnerInvitationAsExistingCustomer(token:string){
  const response=await apiClient.post("/customer/website-owner-invitations/accept-authenticated",InspectOwnerInvitationInputSchema.parse({token}));
  return AcceptOwnerInvitationResponseSchema.parse(apiSuccessDataOf(response.data));
}
