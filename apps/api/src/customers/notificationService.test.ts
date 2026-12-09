import assert from "node:assert/strict";
import { test } from "node:test";
import type { DatabaseClient, ManagedDatabasePool } from "../database/pool.js";
import type { QueryResult } from "pg";
import { ApiError } from "../errors/apiError.js";
import { CustomerNotificationSchema } from "@habesha/contracts";
import { countUnreadCustomerNotifications, listAdminCustomerNotifications, listCustomerNotifications, markAllCustomerNotificationsRead, markCustomerNotificationRead } from "./notificationService.js";

type FakeOptions={rows?:Record<string,unknown>[];total?:number;unread?:number;singleRead?:boolean;bulkUpdated?:number};
function poolFor(options:FakeOptions={}){
  const calls:Array<{sql:string;values?:unknown[]}> = [];
  const client:DatabaseClient={async query<Row extends Record<string,unknown>=Record<string,unknown>>(sql:string,values?:unknown[]){
    const normalized=sql.trim();calls.push({sql:normalized,values});let rows:Record<string,unknown>[]=[];let rowCount=0;
    if(normalized.includes("SELECT notification.id,notification.notification_type"))rows=options.rows??[];
    else if(normalized.includes("count(*)::int AS total"))rows=[{total:options.total??0}];
    else if(normalized.includes("unread_count"))rows=[{unread_count:options.unread??0}];
    else if(normalized.includes("RETURNING notification.id,notification.read_at")&&options.singleRead!==false){rows=[{id:values?.[0]??"notification-id",read_at:new Date("2026-11-02T00:00:00Z")}];rowCount=1;}
    else if(normalized.includes("UPDATE public.customer_notifications AS notification")&&normalized.includes("read_at=clock_timestamp()"))rowCount=options.bulkUpdated??0;
    return {rows,rowCount:rowCount||rows.length} as unknown as QueryResult<Row>;
  },release(){}};
  const pool:ManagedDatabasePool={async connect(){return client;},async end(){}};
  return{getPool:()=>pool,calls};
}

const notice=(id:string,type:string,readAt:Date|null=null,targetPath:string|null="/customer/dashboard")=>({id,notification_type:type,title:"Update",message:"A customer update.",target_path:targetPath,created_at:new Date("2026-11-01T00:00:00Z"),read_at:readAt});
const ownerVisibilitySql=(sql:string)=>{
  assert.match(sql,/owner_account\.is_active=true/u);
  assert.match(sql,/public\.website_memberships linked_owner/u);
  assert.match(sql,/website_team_invitations/u);
  assert.match(sql,/activity_events/u);
  assert.match(sql,/website_versions/u);
  assert.match(sql,/website_publication_approval_requests/u);
  assert.match(sql,/website_owner_invitations/u);
  assert.match(sql,/support_conversations/u);
  assert.match(sql,/customer\/websites/u);
};

test("active owner and active team-member website notifications remain visible with stable pagination",async()=>{
  const rows=[notice("00000000-0000-4000-8000-000000000001","team_invitation_received"),notice("00000000-0000-4000-8000-000000000002","website_published")];
  const fake=poolFor({rows,total:2});
  const result=await listCustomerNotifications("team-member",{limit:20,offset:40},fake.getPool);
  assert.equal(result.total,2);assert.deepEqual(result.notifications.map(item=>item.type),["team_invitation_received","website_published"]);
  assert.deepEqual(fake.calls[0]?.values?.slice(0,1),["team-member"]);assert.deepEqual(fake.calls[0]?.values?.slice(2),[20,40]);
  assert.match(fake.calls[0]?.sql,/ORDER BY notification\.created_at DESC,notification\.id DESC LIMIT \$3 OFFSET \$4/u);
  ownerVisibilitySql(fake.calls[0]!.sql);ownerVisibilitySql(fake.calls[1]!.sql);
});

test("suspended-owner notifications are filtered while unrelated notices remain visible",async()=>{
  const unrelated=notice("00000000-0000-4000-8000-000000000003","account_update");
  const fake=poolFor({rows:[unrelated],total:1,unread:1});
  const listed=await listCustomerNotifications("team-member",{limit:20,offset:0},fake.getPool);
  assert.deepEqual(listed.notifications.map(item=>item.type),["account_update"]);assert.equal(listed.total,1);
  assert.equal((await countUnreadCustomerNotifications("team-member",fake.getPool)).unreadCount,1);
  ownerVisibilitySql(fake.calls[0]!.sql);ownerVisibilitySql(fake.calls[1]!.sql);ownerVisibilitySql(fake.calls[2]!.sql);
  assert.match(fake.calls[2]!.sql,/notification\.read_at IS NULL/u);
});

test("multiple website memberships use each current owner and preserve active-owner plus unrelated notices",async()=>{
  const fake=poolFor({rows:[notice("00000000-0000-4000-8000-000000000004","team_member_role_changed"),notice("00000000-0000-4000-8000-000000000005","account_update")],total:2,unread:2});
  const listed=await listCustomerNotifications("member-of-two-sites",{limit:10,offset:0},fake.getPool);
  assert.deepEqual(listed.notifications.map(item=>item.type),["team_member_role_changed","account_update"]);
  assert.equal((await countUnreadCustomerNotifications("member-of-two-sites",fake.getPool)).unreadCount,2);
  ownerVisibilitySql(fake.calls[0]!.sql);ownerVisibilitySql(fake.calls[1]!.sql);
  assert.match(fake.calls[0]!.sql,/linked_site\.id=COALESCE/u);
});

test("missing website references fail closed for website-linked notification types",async()=>{
  const fake=poolFor({rows:[],total:0,unread:0});
  assert.deepEqual((await listCustomerNotifications("member",{limit:20,offset:0},fake.getPool)).notifications,[]);
  assert.equal((await countUnreadCustomerNotifications("member",fake.getPool)).unreadCount,0);
  ownerVisibilitySql(fake.calls[0]!.sql);ownerVisibilitySql(fake.calls[1]!.sql);
  assert.match(fake.calls[0]!.sql,/OR EXISTS \([\s\S]*linked_site\.id=COALESCE/u);
});

test("single and bulk read operations apply the same owner visibility predicate",async()=>{
  const fake=poolFor({singleRead:false,bulkUpdated:1});
  await assert.rejects(markCustomerNotificationRead("member","suspended-owner-notice",fake.getPool),(error:unknown)=>error instanceof ApiError&&error.statusCode===404);
  assert.deepEqual(await markAllCustomerNotificationsRead("member",fake.getPool),{updated:1});
  const single=fake.calls.find(call=>call.sql.includes("RETURNING notification.id,notification.read_at"))!;
  const bulk=fake.calls.find(call=>call.sql.includes("UPDATE public.customer_notifications AS notification")&&call.sql.includes("read_at=clock_timestamp()"))!;
  ownerVisibilitySql(single.sql);ownerVisibilitySql(bulk.sql);
  assert.match(single.sql,/WHERE notification\.id=\$1 AND notification\.user_id=\$2/u);
  assert.match(bulk.sql,/WHERE notification\.user_id=\$1 AND notification\.read_at IS NULL/u);
});

test("single read of an unrelated notification is supported and recipient-scoped",async()=>{
  const fake=poolFor();
  const result=await markCustomerNotificationRead("customer-a","account-notice",fake.getPool);
  const read=fake.calls.find(call=>call.sql.includes("RETURNING notification.id,notification.read_at"))!;
  assert.equal(result.id,"account-notice");assert.deepEqual(read.values,["account-notice","customer-a"]);
  ownerVisibilitySql(read.sql);
});

test("admin notification history remains scoped and does not apply customer suspension filtering",async()=>{
  const fake=poolFor({rows:[notice("00000000-0000-4000-8000-000000000006","website_published")],total:1});
  const result=await listAdminCustomerNotifications("customer-a",{limit:10,offset:20},fake.getPool);
  assert.equal(result.total,1);assert.equal(result.limit,10);assert.equal(result.offset,20);
  assert.equal(fake.calls[0]?.values?.[0],"customer-a");assert.deepEqual(fake.calls[0]?.values?.slice(2),[10,20]);
  assert.match(fake.calls[0]!.sql,/ORDER BY created_at DESC,id DESC/u);
  assert.doesNotMatch(fake.calls[0]!.sql,/owner_account\.is_active/u);
});

test("empty notification list returns a zero count and no records",async()=>{
  const fake=poolFor();const result=await listCustomerNotifications("customer-a",{limit:20,offset:0},fake.getPool);
  assert.deepEqual(result.notifications,[]);assert.equal(result.total,0);
});

test("customer notification schema accepts every event emitted by Phase 6 services",()=>{
  const types=["team_invitation_received","team_invitation_accepted","team_invitation_expired","team_invitation_revoked","team_member_role_changed","team_member_removed","support_admin_reply","support_status_changed","plan_request_decided","plan_payment_needed","payment_approved","payment_rejected","payment_submitted","website_published","publication_approved","publication_rejected","trial_granted","trial_expired","account_update","account_activation","subscription_activated","subscription_renewed","subscription_expired","subscription_grace_started","subscription_cancellation_scheduled","subscription_reactivated","subscription_downgrade_scheduled","subscription_downgrade_cancelled","subscription_downgrade_applied","business_plus_activated","business_plus_deactivated","business_plus_reactivated"] as const;
  for(const [index,type] of types.entries())CustomerNotificationSchema.parse({id:`00000000-0000-4000-8000-${String(index+1).padStart(12,"0")}`,type,title:"Update",message:"A customer update.",targetPath:"/customer/dashboard",createdAt:"2026-11-12T00:00:00.000Z",readAt:null});
});
