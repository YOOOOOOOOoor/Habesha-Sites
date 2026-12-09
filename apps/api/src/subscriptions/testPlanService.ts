import { randomUUID } from "node:crypto";
import type { QueryResultRow } from "pg";
import type { DatabaseQueryExecutor, ManagedDatabasePool } from "../database/pool.js";
import { withTransaction } from "../database/transaction.js";
import { TransactionRollbackError } from "../database/transactionErrors.js";
import { ApiError } from "../errors/apiError.js";
import { enforceCustomerLifecycle } from "../customers/customerLifecycleService.js";
import { recordCanonicalSubscriptionPeriod } from "./subscriptionPeriodService.js";
import { env } from "../config/env.js";

type GetPool = () => Pick<ManagedDatabasePool, "connect">;

function safeDiagnosticText(value: string): string {
  return value
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/giu, "[redacted email]")
    .replace(/\b[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\b/giu, "[redacted id]")
    .replace(/\bBearer\s+\S+/giu, "Bearer [redacted]")
    .replace(/\b(password|secret|token|key)\s*[:=]\s*[^\s,;]+/giu, "$1=[redacted]")
    .slice(0, 2_000);
}

function logActivationFailure(error: unknown, requestId: string | undefined, stage: string, sql?: string, values?: unknown[]): void {
  if (env.HABESHA_RUNTIME_MODE !== "qa") return;
  const exception = error instanceof Error ? error : undefined;
  const postgres = error as { code?: unknown; position?: unknown } | null;
  try {
    console.error(JSON.stringify({
      requestId: requestId ?? null,
      operation: "test_plan_activation_failure",
      stage,
      errorName: exception?.name ?? "NonErrorThrownValue",
      errorMessage: exception ? safeDiagnosticText(exception.message) : "A non-Error value was thrown.",
      ...(typeof postgres?.code === "string" && /^[0-9A-Z]{5}$/u.test(postgres.code) ? { sqlState: postgres.code } : {}),
      ...(typeof postgres?.position === "string" ? { position: postgres.position } : {}),
      ...(sql ? {
        sql,
        parameterTypes: (values ?? []).map((value) => value === null || value === undefined
          ? "null"
          : value instanceof Date ? "Date" : Buffer.isBuffer(value) ? "Buffer" : typeof value),
      } : {}),
      ...(exception?.stack ? { stack: safeDiagnosticText(exception.stack.split("\n").slice(0, 16).join("\n")) } : {}),
    }));
  } catch {
    // A diagnostic failure must not replace the activation error.
  }
}

/** Customer-initiated, permanently once-only Test Plan activation. */
export async function activateTestPlan(customerId: string, getPool: GetPool, requestId?: string) {
  let stage = "transaction_begin";
  try {
    return await withTransaction(async (executor) => {
    // withTransaction deliberately freezes its executor. Compose a QA-only
    // wrapper instead of mutating it, and pass that same wrapper to shared
    // lifecycle/period helpers so their SQL errors are covered too.
    stage = "initialize_query_diagnostics";
    const tx: DatabaseQueryExecutor = env.HABESHA_RUNTIME_MODE === "qa"
      ? Object.freeze({
        async query<Row extends QueryResultRow = QueryResultRow>(sql: string, values?: unknown[]) {
          try {
            return await executor.query<Row>(sql, values);
          } catch (error) {
            logActivationFailure(error, requestId, stage, sql, values);
            throw error;
          }
        },
      })
      : executor;
    // Serialize same-account activations before checking the durable once-only ledger.
    stage = "lock_customer_and_check_one_time_grant";
    const owner = await tx.query<{ is_active: boolean }>("SELECT is_active FROM public.users WHERE id=$1 AND platform_role='client' FOR UPDATE", [customerId]);
    if (!owner.rowCount) throw new ApiError(404, "CUSTOMER_NOT_FOUND", "The customer account was not found.");
    if (!owner.rows[0]!.is_active) throw new ApiError(409, "TEST_PLAN_ACCOUNT_INACTIVE", "Restore your customer account before activating Test Plan.");

    const priorGrant = await tx.query("SELECT customer_id FROM public.customer_test_plan_grants WHERE customer_id=$1", [customerId]);
    if (priorGrant.rowCount) throw new ApiError(409, "TEST_PLAN_ALREADY_USED", "Test Plan can only be activated once per customer account.");

    // Reconcile any elapsed paid term before deciding whether this customer is eligible.
    stage = "reconcile_lifecycle";
    const lifecycle = await enforceCustomerLifecycle(customerId, tx);
    stage = "lock_subscription_and_check_eligibility";
    const account = await tx.query<{ plan_key: string; subscription_status: string; lifecycle_state: string; trial_active: boolean }>(
      `SELECT assignment.plan_key,subscription.status AS subscription_status,
              lifecycle.subscription_state AS lifecycle_state,
              (lifecycle.trial_state='active' AND lifecycle.trial_expires_at>clock_timestamp()) AS trial_active
       FROM public.users customer
       JOIN public.customer_plan_assignments assignment ON assignment.user_id=customer.id
       JOIN public.customer_subscriptions subscription ON subscription.customer_id=customer.id
       JOIN public.customer_lifecycles lifecycle ON lifecycle.customer_id=customer.id
       WHERE customer.id=$1 AND customer.platform_role='client'
       FOR UPDATE OF customer,assignment,subscription,lifecycle`, [customerId]);
    const current = account.rows[0];
    if (!current) throw new ApiError(404, "CUSTOMER_NOT_FOUND", "The customer account was not found.");
    if (current.subscription_status === "active" || current.subscription_status === "grace") {
      throw new ApiError(409, "TEST_PLAN_SUBSCRIPTION_ACTIVE", "Test Plan is unavailable while your subscription is active. Your current plan and access have not changed.");
    }
    if (current.trial_active) {
      throw new ApiError(409, "TEST_PLAN_TRIAL_ACTIVE", "Test Plan is unavailable while your administrator-granted trial is active.");
    }
    if (current.lifecycle_state === "active" || current.lifecycle_state === "grace" || lifecycle.subscriptionState === "active" || lifecycle.subscriptionState === "grace") {
      throw new ApiError(409, "TEST_PLAN_SUBSCRIPTION_ACTIVE", "Test Plan is unavailable while your subscription is active. Your current plan and access have not changed.");
    }

    stage = "check_subscription_history_and_open_requests";
    const history = await tx.query(`SELECT EXISTS(SELECT 1 FROM public.customer_subscription_periods WHERE customer_id=$1 AND plan_key='test_plan')
      OR EXISTS(SELECT 1 FROM public.customer_subscription_events WHERE customer_id=$1 AND plan_key='test_plan') AS exists`, [customerId]);
    if (history.rows[0]?.exists) throw new ApiError(409, "TEST_PLAN_ALREADY_USED", "Test Plan history shows it has already been activated for this account.");
    const openRequest = await tx.query("SELECT id FROM public.customer_plan_change_requests WHERE customer_id=$1 AND status IN ('pending','awaiting_payment') FOR UPDATE", [customerId]);
    if (openRequest.rowCount) throw new ApiError(409, "TEST_PLAN_OPEN_REQUEST", "Resolve your outstanding payment request before activating Test Plan.");

    // Snapshot the current Business Plus configuration into a new immutable Test Plan version.
    stage = "read_plan_configuration_and_create_snapshot";
    const businessConfig = await tx.query<{ website_limit: number | null; feature_snapshot: unknown }>(
      `SELECT configuration.website_limit,configuration.feature_snapshot
       FROM public.customer_plans plan
       JOIN public.customer_plan_configuration_versions configuration
         ON configuration.id=plan.current_configuration_version_id AND configuration.plan_key='premium'
       WHERE plan.plan_key='premium' FOR SHARE OF plan,configuration`);
    if (!businessConfig.rows[0]) throw new ApiError(503, "TEST_PLAN_CONFIGURATION_UNAVAILABLE", "Business Plus entitlements are not configured.");
    const testPlan = await tx.query("SELECT plan_key FROM public.customer_plans WHERE plan_key='test_plan' AND is_active AND NOT is_public FOR UPDATE");
    if (!testPlan.rowCount) throw new ApiError(503, "TEST_PLAN_UNAVAILABLE", "Test Plan is not configured as an active private plan.");
    const version = await tx.query<{ version_number: number }>(
      "SELECT coalesce(max(version_number),0)+1 AS version_number FROM public.customer_plan_configuration_versions WHERE plan_key='test_plan'");
    const configurationId = randomUUID();
    await tx.query(
      `INSERT INTO public.customer_plan_configuration_versions
        (id,plan_key,version_number,display_name,website_limit,feature_snapshot,provenance,created_by_user_id,reason)
       VALUES($1,'test_plan',$2,'Test Plan',$3::integer,$4::jsonb,'customer_activation',$5,$6)`,
      [configurationId, version.rows[0]!.version_number, businessConfig.rows[0].website_limit,
        JSON.stringify(businessConfig.rows[0].feature_snapshot), customerId, "Snapshot of Business Plus entitlements for one-time Test Plan activation."]);
    await tx.query("UPDATE public.customer_plans SET current_configuration_version_id=$1 WHERE plan_key='test_plan'", [configurationId]);

    // Capture the activation instant after eligibility/configuration work and
    // immediately before writes that expose Test Plan as active.
    stage = "write_activation_records";
    const times = await tx.query<{ started_at: Date | string; expires_at: Date | string }>(
      "WITH activation AS (SELECT clock_timestamp() AS started_at) SELECT started_at,started_at+interval '10 minutes' AS expires_at FROM activation");
    const startedAt = times.rows[0]!.started_at;
    const expiresAt = times.rows[0]!.expires_at;
    const auditReason = "Customer activated the one-time Test Plan; no payment or administrator approval required.";
    const assignment = await tx.query(
      "UPDATE public.customer_plan_assignments SET plan_key='test_plan',assigned_at=$2,updated_at=clock_timestamp() WHERE user_id=$1 AND plan_key=$3",
      [customerId, startedAt, current.plan_key]);
    if (!assignment.rowCount) throw new ApiError(409, "TEST_PLAN_ASSIGNMENT_CHANGED", "The customer plan changed while Test Plan was being granted.");
    await tx.query(
      `UPDATE public.customer_lifecycles SET subscription_state='active',subscription_started_at=$2,
        subscription_expires_at=$3,updated_at=clock_timestamp() WHERE customer_id=$1`, [customerId, startedAt, expiresAt]);
    const event = await tx.query<{ id: string }>(
      `INSERT INTO public.customer_subscription_events
        (customer_id,plan_key,event_type,started_at,expires_at,actor_customer_user_id,reason)
       VALUES($1,'test_plan','test_plan_granted',$2,$3,$1,$4) RETURNING id`,
      [customerId, startedAt, expiresAt, auditReason]);
    await tx.query(
      `INSERT INTO public.customer_plan_assignment_events
        (customer_id,previous_plan_key,new_plan_key,actor_customer_user_id,reason,subscription_event_id)
       VALUES($1,$2,'test_plan',$1,$3,$4)`, [customerId, current.plan_key, auditReason, event.rows[0]!.id]);
    const canonical = await recordCanonicalSubscriptionPeriod(tx, {
      customerId, planKey: "test_plan", eventId: event.rows[0]!.id, startedAt, endsAt: expiresAt,
    });
    await tx.query(
      `UPDATE public.customer_subscriptions SET renewal_billing_period=NULL,cancel_at_period_end=false,
        cancellation_requested_at=NULL,scheduled_downgrade_plan_key=NULL,
        scheduled_downgrade_configuration_version_id=NULL,scheduled_downgrade_effective_at=NULL,
        scheduled_downgrade_applied_at=NULL,updated_at=clock_timestamp() WHERE customer_id=$1`, [customerId]);
    await tx.query(
      `INSERT INTO public.customer_test_plan_grants
        (customer_id,activated_by_customer_user_id,subscription_event_id,subscription_period_id,granted_at,expires_at)
       VALUES($1,$1,$2,$3,$4,$5)`, [customerId, event.rows[0]!.id, canonical.periodId, startedAt, expiresAt]);

    stage = "transaction_commit";
    return { customerId, planKey: "test_plan" as const, status: "active" as const,
      grantedAt: new Date(startedAt).toISOString(), expiresAt: new Date(expiresAt).toISOString() };
    }, getPool);
  } catch (error) {
    if (error instanceof TransactionRollbackError) {
      logActivationFailure(error.rollbackError, requestId, "transaction_rollback", "ROLLBACK", []);
    }
    const transactionSql = stage === "transaction_begin" ? "BEGIN" : stage === "transaction_commit" ? "COMMIT" : undefined;
    logActivationFailure(error, requestId, stage, transactionSql, transactionSql ? [] : undefined);
    throw error;
  }
}
