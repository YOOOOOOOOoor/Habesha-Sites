import { PlanEntitlementFeatureKeySchema, isRegisteredEntitlementValue, type CustomerTemporaryLimit } from "@habesha/contracts";
import { resolveCustomerEntitlements } from "../entitlements/entitlementService.js";

import type { DatabaseQueryExecutor } from "../database/pool.js";

type Executor = DatabaseQueryExecutor;
type TemporaryRow = { feature_key: string; value: unknown; starts_at: Date | string; expires_at: Date | string; customer_user_id: string | null; status: "active" | "scheduled" };

const iso = (value: Date | string) => new Date(value).toISOString();

/**
 * Temporary changes to a customer's limits and features, for Plans & Billing.
 * Active: only the change that applies now (an account-specific change wins over a plan-wide one, as in entitlement resolution).
 * Scheduled: every change that has not started yet. Reasons and admin details are never returned.
 */
export async function listCustomerTemporaryLimits(executor: Executor, customerId: string, resolve: typeof resolveCustomerEntitlements = resolveCustomerEntitlements): Promise<CustomerTemporaryLimit[]> {
  const resolved = await resolve(customerId, executor);
  const planKey = resolved.planKey === "test_plan" ? "premium" : resolved.planKey;
  const rows = (await executor.query(
    `SELECT feature_key,value,starts_at,expires_at,customer_user_id,
       CASE WHEN starts_at > transaction_timestamp() THEN 'scheduled' ELSE 'active' END AS status
     FROM public.customer_plan_entitlement_overrides
     WHERE ((customer_user_id IS NULL AND plan_key = $1) OR customer_user_id = $2)
       AND cancelled_at IS NULL AND expires_at > transaction_timestamp()
     ORDER BY feature_key, (customer_user_id IS NOT NULL) DESC, starts_at DESC, created_at DESC, id DESC`, [planKey, customerId])) as unknown as { rows: TemporaryRow[] };
  const source = new Map(resolved.features.map((feature) => [feature.key, feature.source]));
  const activeShown = new Set<string>();
  const limits: CustomerTemporaryLimit[] = [];
  for (const row of rows.rows) {
    const key = PlanEntitlementFeatureKeySchema.safeParse(row.feature_key);
    if (!key.success || !isRegisteredEntitlementValue(key.data, row.value)) continue;
    if (row.status === "active") {
      const applied = source.get(key.data);
      const rowSource = row.customer_user_id === null ? "override" : "customer_override";
      if (applied !== rowSource || activeShown.has(key.data)) continue;
      activeShown.add(key.data);
    }
    limits.push({ featureKey: key.data, value: row.value, startsAt: iso(row.starts_at), endsAt: iso(row.expires_at), status: row.status });
  }
  return limits.sort((left, right) => left.status === right.status ? Date.parse(left.status === "active" ? left.endsAt : left.startsAt) - Date.parse(right.status === "active" ? right.endsAt : right.startsAt) : left.status === "active" ? -1 : 1);
}
