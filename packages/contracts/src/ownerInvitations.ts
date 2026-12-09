import { z } from "zod";
import { AdminPasswordSchema, normalizeEmailAddress } from "./auth.js";

const invitationEmail = z.string().trim().transform(normalizeEmailAddress).pipe(z.email().max(254));
export const OwnerInvitationStatusSchema = z.enum(["pending", "accepted", "expired", "revoked"]);
export const CreateOwnerInvitationSchema = z.object({ displayName: z.string().trim().min(1).max(120), email: invitationEmail }).strict();
export const OwnerInvitationSchema = z.object({
  id: z.uuid(), email: z.email(), displayName: z.string(), status: OwnerInvitationStatusSchema,
  createdAt: z.iso.datetime(), expiresAt: z.iso.datetime(), acceptedAt: z.iso.datetime().nullable(), acceptedByUserId: z.uuid().nullable(),
}).strict();
export const WebsiteOwnerAssignmentSchema = z.object({
  customerId: z.uuid(), displayName: z.string(), email: z.email(), assignedAt: z.iso.datetime(),
}).strict();
export const AdminWebsiteOwnershipSchema = z.object({
  websiteId: z.uuid(), assignment: WebsiteOwnerAssignmentSchema.nullable(), invitations: z.array(OwnerInvitationSchema),
}).strict();
export const CreateOwnerInvitationResponseSchema = z.object({
  invitation: OwnerInvitationSchema, delivery: z.enum(["email_sent", "manual_share"]), invitationUrl: z.url().optional(),
}).strict();
export const WebsiteOwnerInvitationLinkSchema = z.object({ invitationId: z.uuid(), invitationUrl: z.url(), expiresAt: z.iso.datetime() }).strict();
export const InspectOwnerInvitationInputSchema = z.object({ token: z.string().regex(/^[A-Za-z0-9_-]{43}$/u) }).strict();
export const InspectOwnerInvitationResponseSchema = z.object({
  email: z.email(), displayName: z.string(), websiteName: z.string(), websiteSlug: z.string(), expiresAt: z.iso.datetime(), accountExists: z.boolean(),
}).strict();
export const AcceptNewOwnerInvitationInputSchema = z.object({
  token: z.string().regex(/^[A-Za-z0-9_-]{43}$/u),
  password: AdminPasswordSchema,
  confirmPassword: z.string(),
}).strict().refine((value) => value.password === value.confirmPassword, { path: ["confirmPassword"], message: "Passwords do not match." });
export const AcceptOwnerInvitationResponseSchema = z.object({ websiteId: z.uuid(), websiteName: z.string(), accepted: z.literal(true) }).strict();

export type OwnerInvitation = z.infer<typeof OwnerInvitationSchema>;
