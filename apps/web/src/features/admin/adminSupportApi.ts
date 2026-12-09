import { SupportConversationSchema, SupportStatusCountsSchema, SupportStatusSchema } from "@habesha/contracts";
import { z } from "zod";
import { apiClient } from "@/lib/apiClient";
import { apiSuccessDataOf } from "@/features/customer/customerApiResponse";
import { notifyAdminWorkQueueUpdated } from "@/features/admin/adminApi";

const AdminSupportListSchema = z.object({ conversations: z.array(SupportConversationSchema), hasNext: z.boolean(), limit: z.number().int(), offset: z.number().int(), statusCounts: SupportStatusCountsSchema }).strict();
const AdminSupportAssigneesSchema = z.object({ admins: z.array(z.object({ id: z.uuid(), name: z.string() }).strict()) }).strict();
const SupportMutationSchema = z.object({ id: z.uuid(), status: SupportStatusSchema.optional(), adminId: z.uuid().nullable().optional() }).passthrough();
export type AdminSupportConversation = z.infer<typeof SupportConversationSchema>;
export type AdminSupportStatus = z.infer<typeof SupportStatusSchema>;
export type AdminSupportFilters = { status?: AdminSupportStatus; category?: string; priority?: boolean; customerId?: string; search?: string; limit?: number; offset?: number };
export type AdminSupportStatusCounts = z.infer<typeof SupportStatusCountsSchema>;

export const adminSupportStatusLabels: Record<AdminSupportStatus, string> = {
  open: "Open", in_progress: "In progress", waiting_for_customer: "Waiting for customer", resolved: "Resolved", closed: "Closed",
};
export const adminSupportStatusStyles: Record<AdminSupportStatus, string> = {
  open: "bg-amber-100 text-amber-900 dark:bg-amber-950/50 dark:text-amber-200",
  in_progress: "bg-primary/10 text-primary",
  waiting_for_customer: "bg-amber-100 text-amber-900 dark:bg-amber-950/50 dark:text-amber-200",
  resolved: "bg-emerald-100 text-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-200",
  closed: "bg-muted text-muted-foreground",
};

export async function fetchAdminSupport(filters: AdminSupportFilters = {}) {
  const response = await apiClient.get("/admin/support", { params: filters });
  return AdminSupportListSchema.parse(apiSuccessDataOf(response.data));
}
export async function fetchAdminSupportUnreadCount() {
  const response = await apiClient.get("/admin/support/unread-count");
  return z.object({ count: z.number().int().nonnegative() }).strict().parse(apiSuccessDataOf(response.data)).count;
}
export async function fetchAdminSupportConversation(id: string) {
  const response = await apiClient.get(`/admin/support/${encodeURIComponent(id)}`);
  return SupportConversationSchema.parse(apiSuccessDataOf(response.data));
}
export async function fetchAdminSupportAssignees() {
  const response = await apiClient.get("/admin/support/assignees");
  return AdminSupportAssigneesSchema.parse(apiSuccessDataOf(response.data)).admins;
}
export async function sendAdminSupportReply(id: string, body: string, idempotencyKey: string) {
  const response = await apiClient.post(`/admin/support/${encodeURIComponent(id)}/messages`, { body: body.trim(), idempotencyKey });
  const result = SupportMutationSchema.parse(apiSuccessDataOf(response.data));
  notifyAdminWorkQueueUpdated();
  return result;
}
export async function updateAdminSupportStatus(id: string, status: AdminSupportStatus) {
  const response = await apiClient.patch(`/admin/support/${encodeURIComponent(id)}/status`, { status });
  const result = SupportMutationSchema.parse(apiSuccessDataOf(response.data));
  notifyAdminWorkQueueUpdated();
  return result;
}
export async function assignAdminSupportConversation(id: string, adminId: string | null) {
  const response = await apiClient.patch(`/admin/support/${encodeURIComponent(id)}/assignment`, { adminId });
  return SupportMutationSchema.parse(apiSuccessDataOf(response.data));
}
