import { z } from "zod";

export const TeamMemberRoleSchema = z.enum(["owner", "editor", "viewer"]);
export const TeamInviteRoleSchema = z.enum(["editor", "viewer"]);
export const TeamInvitationStatusSchema = z.enum(["pending", "accepted", "expired", "revoked"]);

export const TeamMemberSchema = z.object({
  userId: z.uuid(), email: z.email(), displayName: z.string(), role: TeamMemberRoleSchema,
  joinedAt: z.iso.datetime(),
}).strict();
export const TeamMembersResponseSchema = z.object({
  websiteId: z.uuid(), members: z.array(TeamMemberSchema),
  capacity: z.object({ limit: z.number().int().nonnegative().nullable(), members: z.number().int().nonnegative(), pendingInvitations: z.number().int().nonnegative(), used: z.number().int().nonnegative(), available: z.number().int().nonnegative().nullable() }).strict(),
}).strict();

export const CreateTeamInvitationSchema = z.object({ email: z.email().max(254), role: TeamInviteRoleSchema }).strict();
export const TeamInvitationSchema = z.object({
  id: z.uuid(), email: z.email(), role: TeamInviteRoleSchema, status: TeamInvitationStatusSchema,
  createdAt: z.iso.datetime(), expiresAt: z.iso.datetime(), acceptedAt: z.iso.datetime().nullable(),
  invitedUserId: z.uuid().nullable(),
}).strict();
export const TeamInvitationsResponseSchema = z.object({ invitations: z.array(TeamInvitationSchema) }).strict();
export const TeamInvitationLinkResponseSchema = z.object({ invitationId: z.uuid(), invitationUrl: z.url(), expiresAt: z.iso.datetime() }).strict();
export const CreateTeamInvitationResponseSchema = z.object({
  invitation: TeamInvitationSchema, invitationUrl: z.url(), delivery: z.enum(["email_sent", "manual_share"]),
}).strict();
export const ReplaceTeamInvitationResponseSchema = CreateTeamInvitationResponseSchema;
export const TeamInvitationAcceptanceInputSchema = z.object({ token: z.string().regex(/^[A-Za-z0-9_-]{43}$/u) }).strict();
export const UpdateTeamMemberRoleSchema = z.object({ role: TeamInviteRoleSchema }).strict();
export const TeamInvitationAcceptResponseSchema = z.object({ websiteId: z.uuid(), websiteName: z.string(), role: TeamInviteRoleSchema }).strict();

export const CustomerNotificationTypeSchema = z.enum([
    "team_invitation_received", "team_invitation_accepted", "team_invitation_expired", "team_invitation_revoked",
    "team_member_role_changed", "team_member_removed", "support_admin_reply", "support_status_changed",
    "plan_request_decided", "plan_payment_needed", "payment_approved", "payment_rejected", "website_published",
    "publication_approved", "publication_rejected", "trial_granted", "trial_expired", "account_update", "account_activation",
    "subscription_activated", "subscription_renewed", "subscription_expired", "subscription_grace_started", "business_plus_activated",
    "business_plus_deactivated", "business_plus_reactivated", "payment_submitted",
    "subscription_cancellation_scheduled", "subscription_reactivated",
    "subscription_downgrade_scheduled", "subscription_downgrade_cancelled", "subscription_downgrade_applied",
    "subscription_billing_period_changed",
    "subscription_expiring_7_days", "subscription_expiring_1_day",
  ]);
export const CustomerNotificationSchema = z.object({
  id: z.uuid(), type: CustomerNotificationTypeSchema,
  title: z.string(), message: z.string(), targetPath: z.string().startsWith("/customer/").nullable(),
  createdAt: z.iso.datetime(), readAt: z.iso.datetime().nullable(),
}).strict();
export const CustomerNotificationListQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).max(100000).default(0),
}).strict();
export const CustomerNotificationsResponseSchema = z.object({ notifications: z.array(CustomerNotificationSchema), total: z.number().int().nonnegative(), limit: z.number().int(), offset: z.number().int() }).strict();
export const CustomerNotificationCountSchema = z.object({ unreadCount: z.number().int().nonnegative() }).strict();
export const CustomerNotificationReadSchema = z.object({ id: z.uuid(), readAt: z.iso.datetime() }).strict();
export const CustomerNotificationReadAllSchema = z.object({ updated: z.number().int().nonnegative() }).strict();
export const AdminCustomerNotificationSchema = CustomerNotificationSchema;
export const AdminCustomerNotificationsResponseSchema = z.object({
  notifications: z.array(AdminCustomerNotificationSchema), total: z.number().int().nonnegative(), limit: z.number().int(), offset: z.number().int(),
}).strict();

export type TeamMember = z.infer<typeof TeamMemberSchema>;
export type TeamInvitation = z.infer<typeof TeamInvitationSchema>;
export type CustomerNotification = z.infer<typeof CustomerNotificationSchema>;
