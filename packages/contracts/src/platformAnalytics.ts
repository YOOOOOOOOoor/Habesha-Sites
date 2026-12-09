import { z } from "zod";

export const PlatformAnalyticsRangeSchema = z.enum(["7d", "30d", "90d", "year", "all", "custom"]);
export const PlatformAnalyticsQuerySchema = z.object({
  range: PlatformAnalyticsRangeSchema.default("30d"),
  startDate: z.iso.date().optional(),
  endDate: z.iso.date().optional(),
}).strict().superRefine((query, context) => {
  if (query.range === "custom") {
    if (!query.startDate) context.addIssue({ code: "custom", path: ["startDate"], message: "A start date is required for a custom range." });
    if (!query.endDate) context.addIssue({ code: "custom", path: ["endDate"], message: "An end date is required for a custom range." });
    if (query.startDate && query.endDate && query.endDate < query.startDate) {
      context.addIssue({ code: "custom", path: ["endDate"], message: "The end date cannot be earlier than the start date." });
    }
  } else if (query.startDate !== undefined || query.endDate !== undefined) {
    context.addIssue({ code: "custom", path: ["range"], message: "Custom dates are only valid for a custom range." });
  }
});
const countSchema = z.number().int().nonnegative();
const trendSchema = z.object({ date: z.string(), customers: countSchema, websites: countSchema, revenue: z.array(z.object({ currency: z.string().length(3), amount: z.number().nonnegative() })) });
export const PlatformAnalyticsSchema = z.object({
  range: PlatformAnalyticsRangeSchema,
  period: z.object({ start: z.iso.datetime().nullable(), end: z.iso.datetime(), timezone: z.literal("UTC"), bucket: z.enum(["day", "month"]) }),
  customers: z.object({ total: countSchema, active: countSchema, invited: countSchema, newInPeriod: countSchema, trend: z.array(trendSchema) }),
  websites: z.object({ total: countSchema, published: countSchema, unpublished: countSchema, suspended: countSchema, createdInPeriod: countSchema, trend: z.array(trendSchema) }),
  subscriptions: z.object({ essential: countSchema, professional: countSchema, businessPlus: countSchema, inGrace: countSchema, expiredAnnual: countSchema, manuallyDeactivatedBusinessPlus: countSchema, approachingExpiration: countSchema, pendingPlanChanges: countSchema, activationsInPeriod: countSchema, renewalsInPeriod: countSchema, cancellationsInPeriod: countSchema, distribution: z.array(z.object({ plan: z.string(), customers: countSchema })) }),
  revenue: z.object({ verifiedPayments: countSchema, averageByCurrency: z.array(z.object({ currency: z.string().length(3), amount: z.number().nonnegative() })), trend: z.array(z.object({ date: z.string(), currency: z.string().length(3), amount: z.number().nonnegative() })), byPlan: z.array(z.object({ plan: z.string(), currency: z.string().length(3), amount: z.number().nonnegative(), payments: countSchema })), byMethod: z.array(z.object({ method: z.string(), currency: z.string().length(3), amount: z.number().nonnegative(), payments: countSchema })), totalByCurrency: z.array(z.object({ currency: z.string().length(3), amount: z.number().nonnegative() })), comparisonByCurrency: z.array(z.object({ currency: z.string().length(3), current: z.number().nonnegative(), previous: z.number().nonnegative(), changePercent: z.number().nullable() })) }),
  paymentPerformance: z.object({ pending: countSchema, approved: countSchema, rejected: countSchema, approvalRate: z.number().min(0).max(100).nullable() }),
  activity: z.array(z.object({ id: z.string(), actor: z.string().nullable(), action: z.string(), resource: z.string(), resourceId: z.string(), occurredAt: z.iso.datetime() })),
});
export type PlatformAnalytics = z.infer<typeof PlatformAnalyticsSchema>;
