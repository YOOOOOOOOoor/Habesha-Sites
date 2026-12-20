import { CustomerGuideProgressSchema, type CustomerGuideKey, type CustomerGuideOutcome, type CustomerGuideProgress } from "@habesha/contracts";
import type { ManagedDatabasePool } from "../database/pool.js";

type GetPool = () => Pick<ManagedDatabasePool, "connect">;
type Row = { outcome: CustomerGuideOutcome | null; step: string | null; updated_at: Date | string };

const toProgress = (guideKey: CustomerGuideKey, row: Row | undefined): CustomerGuideProgress => CustomerGuideProgressSchema.parse({
  guideKey,
  outcome: row?.outcome ?? null,
  step: row?.step ?? null,
  updatedAt: row ? new Date(row.updated_at).toISOString() : null,
});

/** Where the customer is in a guide (finished, skipped, hidden, or the step they are on), on any device. */
export async function getCustomerGuideProgress(customerId: string, guideKey: CustomerGuideKey, getPool: GetPool): Promise<CustomerGuideProgress> {
  const client = await getPool().connect();
  try {
    const result = await client.query<Row>(
      "SELECT outcome, step, updated_at FROM public.customer_guide_progress WHERE customer_id = $1 AND guide_key = $2",
      [customerId, guideKey]);
    return toProgress(guideKey, result.rows[0]);
  } finally { client.release(); }
}

/** Saves the guide's whole state for the customer; later saves replace it. */
export async function saveCustomerGuideProgress(
  customerId: string,
  guideKey: CustomerGuideKey,
  state: { outcome: CustomerGuideOutcome | null; step?: string | null },
  getPool: GetPool,
): Promise<CustomerGuideProgress> {
  const client = await getPool().connect();
  try {
    const result = await client.query<Row>(
      `INSERT INTO public.customer_guide_progress (customer_id, guide_key, outcome, step)
       SELECT id, $2, $3, $4 FROM public.users WHERE id = $1 AND platform_role = 'client' AND is_active = true
       ON CONFLICT (customer_id, guide_key) DO UPDATE SET outcome = EXCLUDED.outcome, step = EXCLUDED.step, updated_at = clock_timestamp()
       RETURNING outcome, step, updated_at`,
      [customerId, guideKey, state.outcome, state.step ?? null]);
    return toProgress(guideKey, result.rows[0]);
  } finally { client.release(); }
}
