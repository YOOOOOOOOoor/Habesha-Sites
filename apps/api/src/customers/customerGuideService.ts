import { CustomerGuideProgressSchema, type CustomerGuideKey, type CustomerGuideProgress } from "@habesha/contracts";
import type { ManagedDatabasePool } from "../database/pool.js";

type GetPool = () => Pick<ManagedDatabasePool, "connect">;
type Row = { outcome: "completed" | "skipped"; updated_at: Date | string };

const toProgress = (guideKey: CustomerGuideKey, row: Row | undefined): CustomerGuideProgress => CustomerGuideProgressSchema.parse({
  guideKey,
  outcome: row?.outcome ?? null,
  updatedAt: row ? new Date(row.updated_at).toISOString() : null,
});

/** Whether the customer has already finished or skipped a guided tour, on any device. */
export async function getCustomerGuideProgress(customerId: string, guideKey: CustomerGuideKey, getPool: GetPool): Promise<CustomerGuideProgress> {
  const client = await getPool().connect();
  try {
    const result = await client.query<Row>(
      "SELECT outcome, updated_at FROM public.customer_guide_progress WHERE customer_id = $1 AND guide_key = $2",
      [customerId, guideKey]);
    return toProgress(guideKey, result.rows[0]);
  } finally { client.release(); }
}

/** Records that the customer finished or skipped a guided tour; taking it again updates the same row. */
export async function saveCustomerGuideProgress(customerId: string, guideKey: CustomerGuideKey, outcome: "completed" | "skipped", getPool: GetPool): Promise<CustomerGuideProgress> {
  const client = await getPool().connect();
  try {
    const result = await client.query<Row>(
      `INSERT INTO public.customer_guide_progress (customer_id, guide_key, outcome)
       SELECT id, $2, $3 FROM public.users WHERE id = $1 AND platform_role = 'client' AND is_active = true
       ON CONFLICT (customer_id, guide_key) DO UPDATE SET outcome = EXCLUDED.outcome, updated_at = clock_timestamp()
       RETURNING outcome, updated_at`,
      [customerId, guideKey, outcome]);
    return toProgress(guideKey, result.rows[0]);
  } finally { client.release(); }
}
