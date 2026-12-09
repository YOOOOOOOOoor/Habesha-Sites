import { SupportCategorySchema, SupportConversationSchema, SupportStatusSchema } from "@habesha/contracts";
import { z } from "zod";
import { apiClient } from "@/lib/apiClient";
import { apiSuccessDataOf } from "@/features/customer/customerApiResponse";

const SupportListResponseSchema = z.object({ conversations: z.array(SupportConversationSchema), hasNext: z.boolean(), limit: z.number().int(), offset: z.number().int() }).strict();
const SupportCreatedSchema = z.object({ id: z.uuid() }).strict();
export type SupportConversation = z.infer<typeof SupportConversationSchema>;
export type SupportCategory = z.infer<typeof SupportCategorySchema>;
export type SupportStatus = z.infer<typeof SupportStatusSchema>;
export const supportCategories: { value: SupportCategory; label: string }[] = [
  { value: "account", label: "Account" }, { value: "website", label: "Website" },
  { value: "billing", label: "Billing" }, { value: "technical", label: "Technical issue" }, { value: "other", label: "Other" },
];
export const supportStatusPresentation: Record<SupportStatus, { label: string; className: string }> = {
  open: { label: "Open", className: "border border-border bg-muted text-secondary-foreground" },
  in_progress: { label: "In progress", className: "bg-[#e9f0f5] text-[#456579]" },
  waiting_for_customer: { label: "Waiting for you", className: "bg-[#f8f0dd] text-[#826b2f]" },
  resolved: { label: "Resolved", className: "bg-[#edf0e9] text-[#66736a]" },
  closed: { label: "Closed", className: "bg-[#f0eeea] text-[#77736b]" },
};
export function canReplyToSupport(status: SupportStatus): boolean { return status !== "closed"; }
export function prepareSupportMessage(body: string): { body: string } {
  const clean = body.trim();
  if (!clean) throw new Error("Enter a message before sending.");
  if (clean.length > 10000) throw new Error("Messages must be 10,000 characters or fewer.");
  return { body: clean };
}

export async function fetchCustomerSupport(limit = 25, offset = 0) {
  const response = await apiClient.get("/customer/support", { params: { limit, offset } });
  return SupportListResponseSchema.parse(apiSuccessDataOf(response.data));
}
export async function fetchCustomerSupportConversation(id: string) {
  const response = await apiClient.get(`/customer/support/${encodeURIComponent(id)}`);
  return SupportConversationSchema.parse(apiSuccessDataOf(response.data));
}
export async function createCustomerSupportRequest(input: { category: SupportCategory; subject: string; body: string; idempotencyKey: string; websiteId?: string }) {
  const response = await apiClient.post("/customer/support", input);
  return SupportCreatedSchema.parse(apiSuccessDataOf(response.data));
}
export async function replyToCustomerSupport(id: string, body: string, idempotencyKey: string) {
  const response = await apiClient.post(`/customer/support/${encodeURIComponent(id)}/messages`, { ...prepareSupportMessage(body), idempotencyKey });
  return SupportCreatedSchema.parse(apiSuccessDataOf(response.data));
}
