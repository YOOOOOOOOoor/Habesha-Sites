import { createHmac, randomBytes, randomUUID } from "node:crypto";
import type { DatabaseQueryExecutor, ManagedDatabasePool } from "../database/pool.js";
import { withTransaction } from "../database/transaction.js";
import { ApiError } from "../errors/apiError.js";
import { resolveCustomerEntitlements, featureValue } from "../entitlements/entitlementService.js";
import { env } from "../config/env.js";
import { createCustomerNotificationOnce } from "./createCustomerNotification.js";

type GetPool = () => Pick<ManagedDatabasePool, "connect">;
const localKey=randomBytes(32);
const hash = (value: string) => createHmac("sha256", env.SESSION_SECRET || localKey).update(value).digest("hex");
const iso = (v: Date | string) => new Date(v).toISOString();

async function notify(tx: DatabaseQueryExecutor, userId: string, type: import("@habesha/contracts").CustomerNotification["type"], title: string, message: string, targetPath: string, sourceEventType: string, sourceEventId: string) {
  await createCustomerNotificationOnce(tx,{userId,type,title,message,targetPath,sourceEventType,sourceEventId});
}
async function activity(tx: DatabaseQueryExecutor, websiteId: string, actorId: string | null, action: string, targetId: string) {
  await tx.query("INSERT INTO public.activity_events(id,website_id,actor_user_id,action_type,target_type,target_id) VALUES($1,$2,$3,$4,'support_conversation',$5)", [randomUUID(), websiteId, actorId, action, targetId]);
}
function validTransition(from: string, to: string) {
  const edges: Record<string, string[]> = { open: ["in_progress", "waiting_for_customer", "resolved", "closed"], in_progress: ["waiting_for_customer", "resolved", "closed"], waiting_for_customer: ["in_progress", "resolved", "closed"], resolved: ["open", "in_progress", "closed"], closed: [] };
  return from === to || edges[from]?.includes(to) === true;
}

export async function createSupportConversation(customerId: string, input: { category: string; subject: string; body: string; websiteId?: string; idempotencyKey?: string }, getPool: GetPool) {
  return withTransaction(async tx => {
    if (input.websiteId) {
      const access = await tx.query(`SELECT 1 FROM public.website_memberships member
        JOIN public.website_memberships owner ON owner.website_id=member.website_id AND owner.role='owner'
        JOIN public.users owner_account ON owner_account.id=owner.user_id AND owner_account.is_active=true
        WHERE member.website_id=$1 AND member.user_id=$2`, [input.websiteId, customerId]);
      if (!access.rows.length) throw new ApiError(404, "WEBSITE_NOT_FOUND", "The requested website was not found.");
    }
    if(input.idempotencyKey){
      const prior=await tx.query<{id:string}>("SELECT id FROM public.support_conversations WHERE customer_user_id=$1 AND idempotency_key=$2",[customerId,input.idempotencyKey]);
      if(prior.rows[0])return {id:prior.rows[0].id};
    }
    const conversation = await tx.query<{ id: string }>(`INSERT INTO public.support_conversations(customer_user_id,website_id,category,subject,idempotency_key) VALUES($1,$2,$3,$4,$5)
      ON CONFLICT(customer_user_id,idempotency_key) WHERE idempotency_key IS NOT NULL DO NOTHING RETURNING id`, [customerId, input.websiteId ?? null, input.category, input.subject,input.idempotencyKey??null]);
    const id = conversation.rows[0]?.id;
    if(!id){const prior=await tx.query<{id:string}>("SELECT id FROM public.support_conversations WHERE customer_user_id=$1 AND idempotency_key=$2",[customerId,input.idempotencyKey]);return {id:prior.rows[0].id};}
    await tx.query("INSERT INTO public.support_messages(conversation_id,sender_user_id,sender_type,body,idempotency_key) VALUES($1,$2,'customer',$3,$4)", [id, customerId, input.body, input.idempotencyKey ?? null]);
    await notifySupportAdmins(tx, id, id);
    if (input.websiteId) await activity(tx, input.websiteId, customerId, "support.conversation_created", id);
    return { id };
  }, getPool);
}

async function notifySupportAdmins(tx: DatabaseQueryExecutor, conversationId: string, sourceEventId: string) {
  await tx.query(`INSERT INTO public.customer_notifications(user_id,notification_type,title,message,target_path,source_event_type,source_event_id)
    SELECT id,'support_customer_message','New customer support message','A customer sent a message to the support inbox.','/admin/support/'||$1::text,'support.customer_message',$2
    FROM public.users WHERE platform_role='admin' AND is_active=true
    ON CONFLICT DO NOTHING`, [conversationId,sourceEventId]);
}

async function getConversation(tx: DatabaseQueryExecutor, id: string, owner?: string, lock = false) {
  const r = await tx.query<Record<string, unknown>>(`SELECT c.*,u.display_name customer_name,u.email customer_email,site.slug website_slug,owner.user_id website_owner,assigned.display_name assigned_admin_name
    FROM public.support_conversations c JOIN public.users u ON u.id=c.customer_user_id
    LEFT JOIN public.websites site ON site.id=c.website_id
    LEFT JOIN public.website_memberships owner ON owner.website_id=c.website_id AND owner.role='owner'
    LEFT JOIN public.users owner_account ON owner_account.id=owner.user_id
    LEFT JOIN public.users assigned ON assigned.id=c.assigned_admin_user_id
    WHERE c.id=$1 AND ($2::uuid IS NULL OR c.customer_user_id=$2)
      AND ($2::uuid IS NULL OR c.website_id IS NULL OR owner_account.is_active=true)${lock ? " FOR UPDATE OF c" : ""}`, [id, owner ?? null]);
  const row = r.rows[0];
  if (!row) throw new ApiError(404, "SUPPORT_CONVERSATION_NOT_FOUND", "The conversation was not found.");
  return row;
}
async function mapped(tx: DatabaseQueryExecutor, row: Record<string, unknown>, includeMessages: boolean, priority?: boolean) {
  const messages = includeMessages ? await tx.query<Record<string, unknown>>("SELECT id,sender_type,body,created_at FROM public.support_messages WHERE conversation_id=$1 ORDER BY created_at,id", [row.id]) : undefined;
  return { id: String(row.id), category: row.category, subject: row.subject, status: row.status, websiteId: row.website_id ? String(row.website_id) : null, websiteSlug: row.website_slug ? String(row.website_slug) : null,
    customerId: String(row.customer_user_id), customerName: String(row.customer_name), customerEmail: String(row.customer_email), ...(row.unread_for_admin !== undefined ? { unreadForAdmin: row.unread_for_admin === true } : {}), ...(priority !== undefined ? { priority, assignedAdminId: row.assigned_admin_user_id ? String(row.assigned_admin_user_id) : null, assignedAdminName: row.assigned_admin_name === null || row.assigned_admin_name === undefined ? null : String(row.assigned_admin_name) } : {}),
    createdAt: iso(row.created_at as Date | string), updatedAt: iso(row.updated_at as Date | string), lastMessageAt: iso(row.last_message_at as Date | string),
    ...(messages ? { messages: messages.rows.map(m => ({ id: String(m.id), senderType: m.sender_type as "customer" | "admin", body: String(m.body), createdAt: iso(m.created_at as Date | string) })) } : {}) };
}
export async function listSupport(customerId: string | null, filters: { status?: string; category?: string; priority?: boolean; customerId?: string; search?: string; limit: number; offset: number }, getPool: GetPool, adminId?: string) {
  const c = await getPool().connect();
  try {
    const priorityOwners: string[] = [];
    if (customerId === null) {
      const owners = await c.query<{ user_id: string }>(`SELECT DISTINCT owner.user_id
        FROM public.support_conversations c JOIN public.users u ON u.id=c.customer_user_id
        JOIN public.website_memberships owner ON owner.website_id=c.website_id AND owner.role='owner'
        WHERE ($1::text IS NULL OR c.category=$1)
          AND ($2::text IS NULL OR (c.subject ILIKE '%'||$2||'%' OR u.email ILIKE '%'||$2||'%' OR u.display_name ILIKE '%'||$2||'%'))
          AND ($3::uuid IS NULL OR c.customer_user_id=$3)`,
        [filters.category ?? null, filters.search ?? null, filters.customerId ?? null]);
      for (const owner of owners.rows) {
        const entitlement = await resolveCustomerEntitlements(String(owner.user_id), c);
        if (featureValue(entitlement, "priority_support") === true) priorityOwners.push(String(owner.user_id));
      }
    }
    const rows = await c.query<Record<string, unknown>>(`SELECT c.*,u.display_name customer_name,u.email customer_email,site.slug website_slug,owner.user_id website_owner,assigned.display_name assigned_admin_name,unread_note.unread,
       (owner.user_id = ANY($10::uuid[])) AS resolved_priority
      FROM public.support_conversations c JOIN public.users u ON u.id=c.customer_user_id LEFT JOIN public.websites site ON site.id=c.website_id
      LEFT JOIN public.website_memberships owner ON owner.website_id=c.website_id AND owner.role='owner'
      LEFT JOIN public.users owner_account ON owner_account.id=owner.user_id
      LEFT JOIN public.users assigned ON assigned.id=c.assigned_admin_user_id
      LEFT JOIN LATERAL (SELECT true AS unread FROM public.customer_notifications n WHERE n.user_id=$9::uuid AND n.notification_type='support_customer_message' AND n.target_path='/admin/support/'||c.id::text AND n.read_at IS NULL LIMIT 1) unread_note ON true
      WHERE ($1::uuid IS NULL OR c.customer_user_id=$1) AND ($2::text IS NULL OR c.status=$2) AND ($3::text IS NULL OR c.category=$3)
      AND ($4::text IS NULL OR (c.subject ILIKE '%'||$4||'%' OR u.email ILIKE '%'||$4||'%' OR u.display_name ILIKE '%'||$4||'%'))
      AND ($1::uuid IS NOT NULL OR $2::text IS NOT NULL OR c.status NOT IN ('resolved','closed'))
      AND ($1::uuid IS NOT NULL OR $7::uuid IS NULL OR c.customer_user_id=$7)
      AND ($1::uuid IS NOT NULL OR $8::boolean IS NULL OR (owner.user_id = ANY($10::uuid[]))=$8)
      AND ($1::uuid IS NULL OR c.website_id IS NULL OR owner_account.is_active=true)
      ORDER BY CASE WHEN c.status NOT IN ('resolved','closed') AND owner.user_id = ANY($10::uuid[]) THEN 0 ELSE 1 END,
        c.created_at ASC,c.id ASC LIMIT $5 OFFSET $6`, [customerId, filters.status ?? null, filters.category ?? null, filters.search ?? null, filters.limit + 1, filters.offset, customerId===null?filters.customerId??null:null, customerId===null?filters.priority??null:null, customerId===null?adminId??null:null, priorityOwners]);
    if(customerId===null) for(const row of rows.rows) row.unread_for_admin = row.unread === true;
    const items = await Promise.all(rows.rows.map(async row => {
      const resolvedPriority=customerId===null ? row.website_owner ? priorityOwners.includes(String(row.website_owner)) : false : undefined;
      if(resolvedPriority!==undefined && resolvedPriority!==(row.resolved_priority===true))throw new ApiError(503,"ENTITLEMENT_UNAVAILABLE","Priority support eligibility could not be verified.");
      return mapped(c,row,false,resolvedPriority);
    }));
    const count = customerId === null ? await c.query<Record<string, unknown>>(`SELECT count(*) FILTER(WHERE c.status='open')::int AS open,count(*) FILTER(WHERE c.status='in_progress')::int AS in_progress,
      count(*) FILTER(WHERE c.status='waiting_for_customer')::int AS waiting_for_customer,count(*) FILTER(WHERE c.status='resolved')::int AS resolved
      FROM public.support_conversations c JOIN public.users u ON u.id=c.customer_user_id LEFT JOIN public.website_memberships owner ON owner.website_id=c.website_id AND owner.role='owner'
      WHERE ($1::text IS NULL OR c.category=$1) AND ($2::text IS NULL OR (c.subject ILIKE '%'||$2||'%' OR u.email ILIKE '%'||$2||'%' OR u.display_name ILIKE '%'||$2||'%'))
      AND ($3::uuid IS NULL OR c.customer_user_id=$3) AND ($4::boolean IS NULL OR (owner.user_id = ANY($5::uuid[]))=$4)`, [filters.category??null,filters.search??null,filters.customerId??null,filters.priority??null,priorityOwners]) : undefined;
    return { conversations: items.slice(0, filters.limit), hasNext: items.length > filters.limit, limit: filters.limit, offset: filters.offset, ...(count ? { statusCounts: count.rows[0] } : {}) };
  } finally { c.release(); }
}
export async function readSupport(customerId: string | null, id: string, getPool: GetPool, adminId?: string) {
  const c = await getPool().connect(); try { const row = await getConversation(c, id, customerId ?? undefined); if(customerId===null&&adminId) await c.query("UPDATE public.customer_notifications SET read_at=clock_timestamp() WHERE user_id=$1 AND notification_type='support_customer_message' AND target_path=$2 AND read_at IS NULL",[adminId,"/admin/support/"+id]); const priority=customerId===null&&row.website_owner?featureValue(await resolveCustomerEntitlements(String(row.website_owner),c),"priority_support")===true:customerId===null?false:undefined; return await mapped(c, row, true, priority); } finally { c.release(); }
}
export async function getSupportUnreadCount(adminId:string,getPool:GetPool){const c=await getPool().connect();try{const result=await c.query<{count:number}>("SELECT count(DISTINCT target_path)::int AS count FROM public.customer_notifications WHERE user_id=$1 AND notification_type='support_customer_message' AND read_at IS NULL",[adminId]);return {count:result.rows[0]?.count??0};}finally{c.release();}}
export async function replySupport(actorId: string, isAdmin: boolean, id: string, body: string, key: string | undefined, getPool: GetPool) {
  return withTransaction(async tx => {
    const row = await getConversation(tx, id, isAdmin ? undefined : actorId, true);
    if (row.status === "closed") throw new ApiError(409, "SUPPORT_CONVERSATION_CLOSED", "This conversation is closed.");
    const inserted=await tx.query<{id:string}>("INSERT INTO public.support_messages(conversation_id,sender_user_id,sender_type,body,idempotency_key) VALUES($1,$2,$3,$4,$5) ON CONFLICT(conversation_id,idempotency_key) DO NOTHING RETURNING id", [id, actorId, isAdmin ? "admin" : "customer", body, key ?? null]);
    if(!inserted.rows[0])return {id};
    await tx.query("UPDATE public.support_conversations SET status=CASE WHEN $2='admin' AND status IN ('open','in_progress','resolved') THEN 'waiting_for_customer' WHEN $2='customer' AND status='resolved' THEN 'open' WHEN $2='customer' AND status='waiting_for_customer' THEN 'in_progress' ELSE status END,last_message_at=clock_timestamp(),updated_at=clock_timestamp() WHERE id=$1", [id, isAdmin ? "admin" : "customer"]);
    if (!isAdmin) await notifySupportAdmins(tx, id, inserted.rows[0].id);
    if (isAdmin) await notify(tx, String(row.customer_user_id), "support_admin_reply", "Support replied", "There is a new reply to your support request.", "/customer/support/" + id,"support.admin_reply",inserted.rows[0].id);
    if (row.website_id) await activity(tx, String(row.website_id), actorId, "support.message_added", id);
    return { id };
  }, getPool);
}
export async function setSupportStatus(adminId: string, id: string, status: string, getPool: GetPool) {
  return withTransaction(async tx => {
    const row = await getConversation(tx, id, undefined, true);
    if (!validTransition(String(row.status), status)) throw new ApiError(409, "SUPPORT_STATUS_TRANSITION_INVALID", "The status change is not allowed.");
    if(String(row.status)===status)return {id,status};
    await tx.query("UPDATE public.support_conversations SET status=$2,updated_at=clock_timestamp() WHERE id=$1", [id,status]);
    const eventId=randomUUID();
    await notify(tx, String(row.customer_user_id), "support_status_changed", "Support request updated", "The status of your support request changed.", "/customer/support/" + id,"support.status_changed",eventId);
    if (row.website_id) await activity(tx, String(row.website_id), adminId, "support.status_changed", id);
    return { id, status };
  }, getPool);
}
export async function listSupportAssignees(getPool:GetPool){
 const c=await getPool().connect();try{const r=await c.query<{id:string;display_name:string}>("SELECT id,display_name FROM public.users WHERE platform_role='admin' AND is_active=true ORDER BY display_name,id");return r.rows.map(x=>({id:x.id,name:x.display_name}));}finally{c.release();}
}
export async function assignSupport(adminId:string,id:string,assigneeId:string|null,getPool:GetPool){
 return withTransaction(async tx=>{
  const row=await getConversation(tx,id,undefined,true);
  if((row.assigned_admin_user_id ? String(row.assigned_admin_user_id) : null)===assigneeId)return {id,adminId:assigneeId};
  if(assigneeId){const assignee=await tx.query("SELECT 1 FROM public.users WHERE id=$1 AND platform_role='admin' AND is_active=true",[assigneeId]);if(!assignee.rows.length)throw new ApiError(400,"SUPPORT_ASSIGNEE_INVALID","Choose an active platform administrator.");}
  await tx.query("UPDATE public.support_conversations SET assigned_admin_user_id=$2,updated_at=clock_timestamp() WHERE id=$1",[id,assigneeId]);
  if(row.website_id)await activity(tx,String(row.website_id),adminId,"support.assigned",id);
  return {id,adminId:assigneeId};
 },getPool);
}

export async function enforceEngagementRateLimit(source: string, operation: "analytics_track" | "review_submit" | "support_create" | "support_reply" | "order_create", getPool: GetPool) {
  const count = await withTransaction(async tx => {
    const digest = hash(source);
    await tx.query("DELETE FROM public.engagement_operation_limits WHERE window_started_at < clock_timestamp() - interval '2 days'");
    const r = await tx.query<{attempt_count:number}>(`INSERT INTO public.engagement_operation_limits(source_hash,operation,window_started_at,attempt_count) VALUES($1,$2,clock_timestamp(),1)
      ON CONFLICT(source_hash,operation) DO UPDATE SET attempt_count=CASE WHEN public.engagement_operation_limits.window_started_at < clock_timestamp()-interval '1 hour' THEN 1 ELSE public.engagement_operation_limits.attempt_count+1 END, window_started_at=CASE WHEN public.engagement_operation_limits.window_started_at < clock_timestamp()-interval '1 hour' THEN clock_timestamp() ELSE public.engagement_operation_limits.window_started_at END RETURNING attempt_count`, [digest,operation]);
    return r.rows[0].attempt_count;
  }, getPool);
  const threshold=operation==="review_submit"?5:operation==="support_create"?10:operation==="support_reply"?60:operation==="order_create"?10:600;
  if (count > threshold) throw new ApiError(429,"ENGAGEMENT_RATE_LIMITED","Too many requests. Try again later.");
}
