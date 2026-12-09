import { randomUUID } from "node:crypto";
import type { ManagedDatabasePool } from "../database/pool.js";
import { withTransaction } from "../database/transaction.js";
import { ApiError } from "../errors/apiError.js";

type GetPool = () => Pick<ManagedDatabasePool, "connect">;

export async function getPublicationApprovalSetting(getPool: GetPool) {
  const client = await getPool().connect();
  try {
    const result = await client.query<{ setting_value: boolean; updated_at: Date | string }>("SELECT setting_value,updated_at FROM public.platform_settings WHERE setting_key='publication_approval_required'");
    const row = result.rows[0];
    if (!row) throw new ApiError(503, "PLATFORM_SETTING_UNAVAILABLE", "Publication settings are unavailable.");
    return { approvalRequired: row.setting_value, updatedAt: new Date(row.updated_at).toISOString() };
  } finally { client.release(); }
}

export async function setPublicationApprovalSetting(enabled: boolean, adminId: string, reason: string, getPool: GetPool) {
  return withTransaction(async (tx) => {
    const current = await tx.query<{ setting_value: boolean }>("SELECT setting_value FROM public.platform_settings WHERE setting_key='publication_approval_required' FOR UPDATE");
    const previous = current.rows[0]?.setting_value;
    if (previous === undefined) throw new ApiError(503, "PLATFORM_SETTING_UNAVAILABLE", "Publication settings are unavailable.");
    const updated = await tx.query<{ setting_value: boolean; updated_at: Date | string }>("UPDATE public.platform_settings SET setting_value=$1,updated_by_user_id=$2,updated_at=clock_timestamp() WHERE setting_key='publication_approval_required' RETURNING setting_value,updated_at", [enabled,adminId]);
    if (previous !== enabled) await tx.query("INSERT INTO public.platform_setting_audit_events(setting_key,admin_user_id,previous_value,new_value,reason) VALUES('publication_approval_required',$1,$2,$3,$4)", [adminId,previous,enabled,reason.trim()]);
    if (enabled === false) {
      const pending = await tx.query<{ id: string; website_id: string }>(
        `SELECT request.id,request.website_id
         FROM public.website_publication_approval_requests request
         JOIN public.websites site ON site.id=request.website_id
         WHERE request.status='pending'
         ORDER BY site.id,request.id
         FOR UPDATE OF site,request`,
      );
      for (const request of pending.rows) {
        await tx.query(
          `UPDATE public.website_publication_approval_requests
           SET status='rejected',reviewed_by_user_id=$2,reviewed_at=clock_timestamp(),rejection_reason=$3
           WHERE id=$1 AND status='pending'`,
          [request.id,adminId,reason.trim()],
        );
        await tx.query(
          "INSERT INTO public.website_publication_approval_audit_events(request_id,actor_user_id,action,reason) VALUES($1,$2,'rejected',$3)",
          [request.id,adminId,reason.trim()],
        );
        await tx.query(
          `INSERT INTO public.activity_events(id,website_id,actor_user_id,action_type,target_type,target_id,metadata)
           VALUES($1,$2,$3,'publication.approval.rejected','publication_approval_request',$4,$5::jsonb)`,
          [randomUUID(),request.website_id,adminId,request.id,JSON.stringify({ reason: reason.trim(), resolution: "approval_disabled" })],
        );
      }
    }
    return { approvalRequired: updated.rows[0]!.setting_value, updatedAt: new Date(updated.rows[0]!.updated_at).toISOString() };
  }, getPool);
}
