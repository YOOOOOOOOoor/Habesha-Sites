import { AdminCustomerAccountAuditEventsSchema, AdminCustomerAccountTransitionInputSchema } from "@habesha/contracts";
import type { ManagedDatabasePool } from "../database/pool.js";
import { withTransaction } from "../database/transaction.js";
import { ApiError } from "../errors/apiError.js";

type GetPool = () => Pick<ManagedDatabasePool, "connect">;
export type CustomerAccountEventType = "suspended" | "restored";

/** Change the existing account access flag and append its audit record atomically. */
export async function transitionCustomerAccount(
  customerId: string,
  adminId: string,
  eventType: CustomerAccountEventType,
  input: unknown,
  getPool: GetPool,
) {
  const { reason } = AdminCustomerAccountTransitionInputSchema.parse(input);
  const isActive = eventType === "restored";
  return withTransaction(async (tx) => {
    const admin = await tx.query("SELECT id FROM public.users WHERE id=$1 AND platform_role='admin' AND is_active FOR SHARE", [adminId]);
    if (!admin.rowCount) throw new ApiError(403, "ADMIN_ACCOUNT_REQUIRED", "An active platform administrator is required.");

    const result = await tx.query<{ id: string; is_active: boolean }>(
      "SELECT id,is_active FROM public.users WHERE id=$1 AND platform_role='client' FOR UPDATE", [customerId]);
    const customer = result.rows[0];
    if (!customer) throw new ApiError(404, "CUSTOMER_NOT_FOUND", "The customer account was not found.");
    if (customer.is_active === isActive) {
      throw new ApiError(409, isActive ? "CUSTOMER_ACCOUNT_ALREADY_ACTIVE" : "CUSTOMER_ACCOUNT_ALREADY_SUSPENDED",
        isActive ? "The customer account is already active." : "The customer account is already suspended.");
    }

    await tx.query("UPDATE public.users SET is_active=$2,updated_at=clock_timestamp() WHERE id=$1 AND platform_role='client'", [customerId, isActive]);
    const audit = await tx.query<{ id: string; occurred_at: Date | string }>(
      `INSERT INTO public.customer_account_audit_events(customer_id,actor_user_id,event_type,reason)
       VALUES($1,$2,$3,$4) RETURNING id,occurred_at`, [customerId, adminId, eventType, reason]);
    const event = audit.rows[0];
    if (!event) throw new Error("The customer account audit event was not returned.");
    return {
      customerId, isActive,
      event: { id: event.id, eventType, reason, actorId: adminId, occurredAt: new Date(event.occurred_at).toISOString() },
    };
  }, getPool);
}

export async function listCustomerAccountAuditEvents(customerId: string, input: { limit: number; offset: number }, getPool: GetPool) {
  const client = await getPool().connect();
  try {
    const result = await client.query<Record<string, unknown>>(
      `SELECT event.id,event.customer_id,customer.display_name AS customer_name,event.event_type,event.reason,
         event.actor_user_id,actor.display_name AS actor_name,event.occurred_at
       FROM public.customer_account_audit_events event
       JOIN public.users customer ON customer.id=event.customer_id
       LEFT JOIN public.users actor ON actor.id=event.actor_user_id
       WHERE event.customer_id=$1 ORDER BY event.occurred_at DESC,event.id DESC LIMIT $2 OFFSET $3`,
      [customerId, input.limit + 1, input.offset],
    );
    const hasNext = result.rows.length > input.limit;
    const events = result.rows.slice(0, input.limit).map((row) => ({
      id: String(row.id), customerId: String(row.customer_id), customerName: String(row.customer_name),
      eventType: String(row.event_type), reason: String(row.reason), actorId: String(row.actor_user_id),
      actorName: row.actor_name === null ? null : String(row.actor_name), occurredAt: new Date(row.occurred_at as Date | string).toISOString(),
    }));
    return AdminCustomerAccountAuditEventsSchema.parse({ events, hasNext, limit: input.limit, offset: input.offset });
  } finally { client.release(); }
}
