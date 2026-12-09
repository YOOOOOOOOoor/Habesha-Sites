import { z } from "zod";
import { CafeTemplateDesignIdSchema } from "./templateDesign.js";

export const AdminWebsiteSubscriptionStateSchema = z.enum([
  "awaiting_payment",
  "active",
  "grace",
  "expired",
  "cancelled",
  "manually_deactivated",
]);

export const AdminWebsitesSchema = z.object({
  items: z.array(z.object({
    id: z.uuid(), slug: z.string(), businessName: z.string().nullable(),
    status: z.enum(["active", "suspended"]), lifecycleState: z.enum(["active", "suspended", "expired"]),
    expiresAt: z.iso.datetime().nullable(), createdAt: z.iso.datetime(), updatedAt: z.iso.datetime(), revision: z.number().nullable(),
    templateId: CafeTemplateDesignIdSchema.optional(), published: z.boolean(), ownerId: z.uuid().nullable(), ownerName: z.string().nullable(), ownerEmail: z.email().nullable(),
    acquisitionType: z.enum(["self_service", "admin_created"]).nullable().optional(),
    subscriptionState: AdminWebsiteSubscriptionStateSchema.nullable().optional(),
    publicationState: z.enum(["unpublished", "pending_approval", "published", "suspended"]).optional(),
  })),
  pagination: z.object({ page: z.number(), pageSize: z.number(), totalItems: z.number(), totalPages: z.number() }),
  summary: z.object({ total: z.number(), suspended: z.number(), expired: z.number(), active: z.number() }),
});
