import type { CustomerNotification } from "@habesha/contracts";
import type { DatabaseQueryExecutor } from "../database/pool.js";

export async function createCustomerNotificationOnce(tx: DatabaseQueryExecutor, input: {
  userId: string;
  type: CustomerNotification["type"];
  title: string;
  message: string;
  targetPath: string | null;
  sourceEventType: string;
  sourceEventId: string;
}): Promise<boolean> {
  const result = await tx.query(`INSERT INTO public.customer_notifications
    (user_id,notification_type,title,message,target_path,source_event_type,source_event_id)
    VALUES($1,$2,$3,$4,$5,$6,$7)
    ON CONFLICT(user_id,source_event_type,source_event_id) WHERE source_event_id IS NOT NULL DO NOTHING`,
  [input.userId,input.type,input.title,input.message,input.targetPath,input.sourceEventType,input.sourceEventId]);
  return (result.rowCount ?? 0) > 0;
}
