import type { ManagedDatabasePool } from "../database/pool.js";
import { GENERATED_TEMPLATE_MODELS } from "./geminiModelRegistry.js";
import type { GeneratedTemplateOperationRecord, GeneratedTemplateProviderCallRecord } from "./generatedTemplateService.js";

const RETIRED_MODEL_IDS = ["gemini-3.1-pro-preview"] as const;

type GetPool = () => Pick<ManagedDatabasePool, "connect">;

interface OperationRow {
  model_id: string;
  successful_generations: string | number;
  failed_generations: string | number;
  last_successful_generation_at: Date | string | null;
  last_attempted_generation_at: Date | string | null;
}

interface ProviderCallRow {
  model_id: string;
  total_provider_calls: string | number;
  successful_provider_calls: string | number;
  failed_provider_calls: string | number;
  input_tokens: string | number | null;
  input_tokens_reported_calls: string | number;
  output_tokens: string | number | null;
  output_tokens_reported_calls: string | number;
  thinking_tokens: string | number | null;
  thinking_tokens_reported_calls: string | number;
  total_tokens: string | number | null;
  total_tokens_reported_calls: string | number;
  requests_today: string | number;
  input_tokens_today: string | number | null;
  input_tokens_today_reported_calls: string | number;
  daily_usage_date: string;
}

function count(value: string | number | null): number {
  return value === null ? 0 : Number(value);
}

function timestamp(value: Date | string | null): string | null {
  return value === null ? null : new Date(value).toISOString();
}

function dateInTimeZone(value: Date, timeZone: string): string {
  const parts = new Map(new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(value).map(({ type, value: part }) => [type, part]));
  return `${parts.get("year")}-${parts.get("month")}-${parts.get("day")}`;
}

function tokenStatistic(sum: string | number | null, reported: string | number, totalCalls: number) {
  const reportedCalls = count(reported);
  const status = totalCalls === 0 || reportedCalls === 0 ? "unavailable" : reportedCalls === totalCalls ? "complete" : "partial";
  return { reportedTokens: reportedCalls === 0 ? null : count(sum), reportedCalls, status } as const;
}

export async function recordGeneratedTemplateOperation(record: GeneratedTemplateOperationRecord, getPool: GetPool): Promise<void> {
  const client = await getPool().connect();
  try {
    await client.query(
      `INSERT INTO public.generated_template_model_usage (provider, model_id, succeeded, attempted_at, succeeded_at)
       VALUES ($1, $2, $3, $4, $5)`,
      [record.provider, record.modelId, record.succeeded, record.attemptedAt, record.succeededAt],
    );
  } finally { client.release(); }
}

export async function recordGeneratedTemplateProviderCall(record: GeneratedTemplateProviderCallRecord, getPool: GetPool): Promise<void> {
  const client = await getPool().connect();
  try {
    await client.query(
      `INSERT INTO public.generated_template_model_api_calls
        (provider, model_id, succeeded, input_tokens, output_tokens, thinking_tokens, total_tokens, attempted_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [record.provider, record.modelId, record.succeeded, record.inputTokens, record.outputTokens, record.thinkingTokens, record.totalTokens, record.attemptedAt],
    );
  } finally { client.release(); }
}

export async function getGeneratedTemplateModelUsage(getPool: GetPool, recordingFailureObserved = false) {
  const client = await getPool().connect();
  try {
    const [operations, providerCalls] = await Promise.all([
      client.query<OperationRow>(
        `SELECT model_id,
            COUNT(*) FILTER (WHERE succeeded)::bigint AS successful_generations,
            COUNT(*) FILTER (WHERE NOT succeeded)::bigint AS failed_generations,
            MAX(succeeded_at) AS last_successful_generation_at,
            MAX(attempted_at) AS last_attempted_generation_at
         FROM public.generated_template_model_usage
         WHERE provider = 'gemini'
         GROUP BY model_id`,
      ),
      client.query<ProviderCallRow>(
        `WITH local_day AS (
           SELECT date_trunc('day', CURRENT_TIMESTAMP AT TIME ZONE 'Africa/Addis_Ababa') AS start_local
         ), day_bounds AS (
           SELECT start_local AT TIME ZONE 'Africa/Addis_Ababa' AS start_at,
             start_local::date::text AS usage_date,
             (start_local + INTERVAL '1 day') AT TIME ZONE 'Africa/Addis_Ababa' AS end_at
           FROM local_day
         )
         SELECT model_id,
            day_bounds.usage_date AS daily_usage_date,
            COUNT(*)::bigint AS total_provider_calls,
            COUNT(*) FILTER (WHERE succeeded)::bigint AS successful_provider_calls,
            COUNT(*) FILTER (WHERE NOT succeeded)::bigint AS failed_provider_calls,
            SUM(input_tokens)::bigint AS input_tokens,
            COUNT(input_tokens)::bigint AS input_tokens_reported_calls,
            SUM(output_tokens)::bigint AS output_tokens,
            COUNT(output_tokens)::bigint AS output_tokens_reported_calls,
            SUM(thinking_tokens)::bigint AS thinking_tokens,
            COUNT(thinking_tokens)::bigint AS thinking_tokens_reported_calls,
            SUM(total_tokens)::bigint AS total_tokens,
            COUNT(total_tokens)::bigint AS total_tokens_reported_calls,
            COUNT(*) FILTER (WHERE attempted_at >= day_bounds.start_at AND attempted_at < day_bounds.end_at)::bigint AS requests_today,
            SUM(input_tokens) FILTER (WHERE attempted_at >= day_bounds.start_at AND attempted_at < day_bounds.end_at)::bigint AS input_tokens_today,
            COUNT(input_tokens) FILTER (WHERE attempted_at >= day_bounds.start_at AND attempted_at < day_bounds.end_at)::bigint AS input_tokens_today_reported_calls
         FROM public.generated_template_model_api_calls
         CROSS JOIN day_bounds
         WHERE provider = 'gemini'
         GROUP BY model_id, day_bounds.usage_date, day_bounds.start_at, day_bounds.end_at`,
      ),
    ]);
    const operationByModel = new Map(operations.rows.map((row) => [row.model_id, row]));
    const callsByModel = new Map(providerCalls.rows.map((row) => [row.model_id, row]));
    const modelIds = [
      ...GENERATED_TEMPLATE_MODELS.map((model) => model.id),
      ...RETIRED_MODEL_IDS.filter((modelId) => operationByModel.has(modelId) || callsByModel.has(modelId)),
    ];
    const dailyUsage = providerCalls.rows.map((row) => {
      const requestsToday = count(row.requests_today);
      const inputTokensReportedCalls = count(row.input_tokens_today_reported_calls);
      const inputTokensComplete = !recordingFailureObserved && inputTokensReportedCalls === requestsToday;
      return {
        modelId: row.model_id,
        requestsToday,
        requestsComplete: !recordingFailureObserved,
        inputTokensToday: inputTokensComplete ? count(row.input_tokens_today) : null,
        inputTokensComplete,
      };
    });
    return {
      dailyUsageDate: providerCalls.rows[0]?.daily_usage_date ?? dateInTimeZone(new Date(), "Africa/Addis_Ababa"),
      dailyUsage,
      models: modelIds.map((modelId) => {
        const operation = operationByModel.get(modelId);
        const calls = callsByModel.get(modelId);
        const totalProviderCalls = count(calls?.total_provider_calls ?? 0);
        return {
          provider: "gemini" as const,
          modelId,
          retired: RETIRED_MODEL_IDS.includes(modelId as typeof RETIRED_MODEL_IDS[number]),
          successfulGenerations: count(operation?.successful_generations ?? 0),
          failedGenerations: count(operation?.failed_generations ?? 0),
          totalProviderCalls,
          successfulProviderCalls: count(calls?.successful_provider_calls ?? 0),
          failedProviderCalls: count(calls?.failed_provider_calls ?? 0),
          inputTokens: tokenStatistic(calls?.input_tokens ?? null, calls?.input_tokens_reported_calls ?? 0, totalProviderCalls),
          outputTokens: tokenStatistic(calls?.output_tokens ?? null, calls?.output_tokens_reported_calls ?? 0, totalProviderCalls),
          thinkingTokens: tokenStatistic(calls?.thinking_tokens ?? null, calls?.thinking_tokens_reported_calls ?? 0, totalProviderCalls),
          totalTokens: tokenStatistic(calls?.total_tokens ?? null, calls?.total_tokens_reported_calls ?? 0, totalProviderCalls),
          lastSuccessfulGenerationAt: timestamp(operation?.last_successful_generation_at ?? null),
          lastAttemptedGenerationAt: timestamp(operation?.last_attempted_generation_at ?? null),
        };
      }),
      trackingMayBeIncomplete: true as const,
      recordingFailureObserved,
    };
  } finally { client.release(); }
}
