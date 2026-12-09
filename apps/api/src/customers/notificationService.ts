import type { ManagedDatabasePool } from "../database/pool.js";
import { withTransaction } from "../database/transaction.js";
import { ApiError } from "../errors/apiError.js";
import { CustomerNotificationSchema, CustomerNotificationTypeSchema } from "@habesha/contracts";

type GetPool=()=>Pick<ManagedDatabasePool,"connect">;
const mapNotification=(row:Record<string,unknown>)=>({
  id:String(row.id),type:row.notification_type,title:String(row.title),message:String(row.message),
  targetPath:row.target_path===null?null:String(row.target_path),createdAt:new Date(row.created_at as Date|string).toISOString(),
  readAt:row.read_at===null?null:new Date(row.read_at as Date|string).toISOString(),
});
const supportedTypes=[...CustomerNotificationTypeSchema.options];
function parseNotification(row:Record<string,unknown>){
  try{
    const parsed=CustomerNotificationSchema.safeParse(mapNotification(row));
    if(parsed.success)return parsed.data;
  }catch{/* Invalid timestamps or malformed stored values are isolated to this row. */}
  console.warn(JSON.stringify({operation:"customer_notification_skipped",reason:"invalid_record"}));
  return undefined;
}
const validNotificationFilter=`notification_type=ANY($2::text[]) AND (target_path IS NULL OR target_path LIKE '/customer/%')`;

// Resolve website-linked notifications through their source record, rather than
// assuming the notification recipient owns the website. These source types are
// emitted by team, publication, owner-assignment, and support services.
const notificationWebsiteId=`COALESCE(
  CASE
    WHEN notification.source_event_type IN ('team.invitation_received','team.invitation_expired','team.invitation_revoked','team.invitation_accepted','team.member_joined')
      THEN (SELECT invitation.website_id FROM public.website_team_invitations invitation WHERE invitation.id=notification.source_event_id)
    WHEN notification.source_event_type IN ('team.member_role_changed','team.member_removed')
      THEN (SELECT event.website_id FROM public.activity_events event WHERE event.id=notification.source_event_id)
    WHEN notification.source_event_type='website.published'
      THEN (SELECT version.website_id FROM public.website_versions version WHERE version.id=notification.source_event_id)
    WHEN notification.source_event_type IN ('publication.approved','publication.rejected')
      THEN (SELECT request.website_id FROM public.website_publication_approval_requests request WHERE request.id=notification.source_event_id)
    WHEN notification.source_event_type='website.owner_assigned'
      THEN (SELECT invitation.website_id FROM public.website_owner_invitations invitation WHERE invitation.id=notification.source_event_id)
    WHEN notification.source_event_type='support.admin_reply'
      THEN (SELECT conversation.website_id FROM public.support_messages message JOIN public.support_conversations conversation ON conversation.id=message.conversation_id WHERE message.id=notification.source_event_id)
    WHEN notification.source_event_type='support.status_changed'
      THEN (SELECT conversation.website_id FROM public.support_conversations conversation WHERE conversation.id=CASE WHEN notification.target_path ~ '^/customer/support/[0-9a-fA-F-]{36}$' THEN split_part(notification.target_path,'/',4)::uuid ELSE NULL END)
    ELSE NULL
  END,
  CASE WHEN notification.target_path ~ '^/customer/websites/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}(/.*)?$'
    THEN split_part(notification.target_path,'/',4)::uuid ELSE NULL END
)`;

const customerWebsiteOwnerVisibilityFilter=`AND (
  NOT (
    notification.notification_type IN (
      'team_invitation_received','team_invitation_accepted','team_invitation_expired','team_invitation_revoked',
      'team_member_role_changed','team_member_removed','website_published','publication_approved','publication_rejected'
    )
    OR notification.source_event_type='website.owner_assigned'
    OR notification.target_path LIKE '/customer/websites/%'
    OR (notification.notification_type IN ('support_admin_reply','support_status_changed') AND EXISTS (
      SELECT 1 FROM public.support_conversations linked_support
      WHERE linked_support.id=CASE WHEN notification.target_path ~ '^/customer/support/[0-9a-fA-F-]{36}$' THEN split_part(notification.target_path,'/',4)::uuid ELSE NULL END
        AND linked_support.website_id IS NOT NULL
    ))
  )
  OR EXISTS (
    SELECT 1 FROM public.websites linked_site
    JOIN public.website_memberships linked_owner ON linked_owner.website_id=linked_site.id AND linked_owner.role='owner'
    JOIN public.users owner_account ON owner_account.id=linked_owner.user_id AND owner_account.is_active=true
    WHERE linked_site.id=${notificationWebsiteId}
  )
)`;

export async function listCustomerNotifications(userId:string,filters:{limit:number;offset:number},getPool:GetPool){
  const client=await getPool().connect();
  try{
    const rows=await client.query<Record<string,unknown>>(`SELECT notification.id,notification.notification_type,notification.title,notification.message,notification.target_path,notification.created_at,notification.read_at
      FROM public.customer_notifications notification WHERE notification.user_id=$1 AND ${validNotificationFilter} ${customerWebsiteOwnerVisibilityFilter} ORDER BY notification.created_at DESC,notification.id DESC LIMIT $3 OFFSET $4`,[userId,supportedTypes,filters.limit,filters.offset]);
    const total=await client.query<{total:number|string}>(`SELECT count(*)::int AS total FROM public.customer_notifications notification WHERE notification.user_id=$1 AND ${validNotificationFilter} ${customerWebsiteOwnerVisibilityFilter}`,[userId,supportedTypes]);
    return {notifications:rows.rows.flatMap((row)=>{const parsed=parseNotification(row);return parsed?[parsed]:[];}),total:Number(total.rows[0]?.total??0),limit:filters.limit,offset:filters.offset};
  }finally{client.release();}
}

/** Admin visibility is read-only and still scoped to the requested customer. */
export async function listAdminCustomerNotifications(userId:string,filters:{limit:number;offset:number},getPool:GetPool){
  const client=await getPool().connect();
  try{
    const rows=await client.query<Record<string,unknown>>(`SELECT id,notification_type,title,message,target_path,created_at,read_at
      FROM public.customer_notifications WHERE user_id=$1 AND ${validNotificationFilter} ORDER BY created_at DESC,id DESC LIMIT $3 OFFSET $4`,[userId,supportedTypes,filters.limit,filters.offset]);
    const total=await client.query<{total:number|string}>(`SELECT count(*)::int AS total FROM public.customer_notifications WHERE user_id=$1 AND ${validNotificationFilter}`,[userId,supportedTypes]);
    return {notifications:rows.rows.flatMap((row)=>{const parsed=parseNotification(row);return parsed?[parsed]:[];}),total:Number(total.rows[0]?.total??0),limit:filters.limit,offset:filters.offset};
  }finally{client.release();}
}

export async function countUnreadCustomerNotifications(userId:string,getPool:GetPool){
  const client=await getPool().connect();
  try{const result=await client.query<{unread_count:number|string}>(`SELECT count(*)::int AS unread_count FROM public.customer_notifications notification WHERE notification.user_id=$1 AND notification.read_at IS NULL AND ${validNotificationFilter} ${customerWebsiteOwnerVisibilityFilter}`,[userId,supportedTypes]);return {unreadCount:Number(result.rows[0]?.unread_count??0)};}
  finally{client.release();}
}

export async function markCustomerNotificationRead(userId:string,notificationId:string,getPool:GetPool){
  return withTransaction(async(tx)=>{
    const result=await tx.query<{id:string;read_at:Date|string}>(`UPDATE public.customer_notifications AS notification SET read_at=COALESCE(notification.read_at,clock_timestamp())
      WHERE notification.id=$1 AND notification.user_id=$2 ${customerWebsiteOwnerVisibilityFilter} RETURNING notification.id,notification.read_at`,[notificationId,userId]);
    if(!result.rows[0])throw new ApiError(404,"NOTIFICATION_NOT_FOUND","The notification was not found.");
    return {id:result.rows[0].id,readAt:new Date(result.rows[0].read_at).toISOString()};
  },getPool);
}

export async function markAllCustomerNotificationsRead(userId:string,getPool:GetPool){
  return withTransaction(async(tx)=>{
    const result=await tx.query(`UPDATE public.customer_notifications AS notification SET read_at=clock_timestamp()
      WHERE notification.user_id=$1 AND notification.read_at IS NULL ${customerWebsiteOwnerVisibilityFilter}`,[userId]);
    return {updated:result.rowCount??0};
  },getPool);
}
