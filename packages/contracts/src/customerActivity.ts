import { z } from "zod";

export const AdminCustomerActivityQuerySchema = z.object({
  q: z.string().trim().max(200).optional(),
  category: z.string().trim().min(1).max(80).optional(),
  from: z.iso.datetime().optional(),
  to: z.iso.datetime().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(10),
  offset: z.coerce.number().int().min(0).max(100000).default(0),
}).strict();

export const AdminCustomerActivityEventSchema = z.object({
  id: z.string().min(1),
  source: z.enum(["activity", "editing_access", "cash_payment", "payment_submission", "payment_review", "plan_request", "plan_decision", "account_created", "account_audit", "subscription_event", "plan_assignment", "subscription_period", "trial_audit"]),
  category: z.string().min(1),
  label: z.string().min(1),
  actor: z.string().nullable(),
  reason: z.string().nullable(),
  occurredAt: z.iso.datetime(),
  website: z.object({ id: z.uuid(), slug: z.string().min(1) }).nullable().optional(),
}).strict();

export const AdminCustomerActivityResponseSchema = z.object({
  events: z.array(AdminCustomerActivityEventSchema),
  categories: z.array(z.string().min(1)),
  page: z.number().int().positive(),
  pageSize: z.number().int().positive(),
  totalItems: z.number().int().nonnegative(),
  totalPages: z.number().int().nonnegative(),
  hasNext: z.boolean(),
  hasPrevious: z.boolean(),
}).strict();

export type AdminCustomerActivityQuery = z.infer<typeof AdminCustomerActivityQuerySchema>;
export type AdminCustomerActivityResponse = z.infer<typeof AdminCustomerActivityResponseSchema>;
