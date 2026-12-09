import assert from "node:assert/strict";
import test from "node:test";
import { PLAN_ENTITLEMENT_FEATURES } from "@habesha/contracts";
import type { DatabaseClient, ManagedDatabasePool } from "../database/pool.js";
import { createSupportConversation, getSupportUnreadCount, listSupport, replySupport, setSupportStatus, readSupport } from "./engagementService.js";

const customer="00000000-0000-4000-8000-000000000001", conversation="00000000-0000-4000-8000-000000000002", website="00000000-0000-4000-8000-000000000003";
function fixture(ownerActive=true){const sqls:string[]=[];const args:unknown[][]=[];const client:DatabaseClient={async query(sql:string,values?:unknown[]){sqls.push(sql);args.push(values??[]);let rows:Record<string,unknown>[]=[];
 if(sql.startsWith("SELECT 1 FROM public.website_memberships member"))rows=ownerActive?[{exists:1}]:[];
 if(sql.startsWith("INSERT INTO public.support_conversations"))rows=[{id:conversation}];
 if(sql.startsWith("INSERT INTO public.support_messages"))rows=[{id:"00000000-0000-4000-8000-000000000005"}];
 if(sql.startsWith("SELECT DISTINCT owner.user_id"))rows=[];
 else if(sql.includes("FROM public.support_conversations c"))rows=ownerActive||values?.[0]===null?[{id:conversation,customer_user_id:customer,website_id:website,category:"website",subject:"Site help",status:"open",created_at:new Date(),updated_at:new Date(),last_message_at:new Date(),customer_name:"Customer",customer_email:"customer@example.test",website_slug:"site",website_owner:null}]:[];
 if(sql.startsWith("SELECT id,sender_type"))rows=[];
 return {rows,rowCount:rows.length} as never;},release(){}};const pool={connect:async()=>client} as unknown as ManagedDatabasePool;return {sqls,args,getPool:()=>pool};}

test("customer support creation persists a source-identified message notification while preserving unread coalescing",async()=>{const f=fixture();await createSupportConversation(customer,{category:"website",subject:"Site help",body:"Please help",websiteId:website},f.getPool);const i=f.sqls.findIndex(s=>s.includes("INSERT INTO public.support_messages"));assert.ok(i>=0);assert.equal(f.args[i]?.[1],customer);assert.ok(f.sqls.some(s=>s.includes("INSERT INTO public.activity_events")));const notify=f.sqls.findIndex(s=>s.includes("support_customer_message"));assert.ok(notify>=0);assert.match(f.sqls[notify]!,/platform_role='admin' AND is_active=true/u);assert.match(f.sqls[notify]!,/source_event_type,source_event_id/u);assert.match(f.sqls[notify]!,/ON CONFLICT DO NOTHING/u);});
test("team members cannot create website-linked support requests for a suspended owner's site",async()=>{const f=fixture(false);await assert.rejects(createSupportConversation(customer,{category:"website",subject:"Site help",body:"Please help",websiteId:website},f.getPool),/requested website was not found/u);assert.equal(f.sqls.some(s=>s.startsWith("INSERT INTO public.support_conversations")),false);});
test("website-linked customer support threads are hidden while their website owner is suspended",async()=>{const f=fixture(false);const page=await listSupport(customer,{limit:10,offset:0},f.getPool);assert.deepEqual(page.conversations,[]);await assert.rejects(readSupport(customer,conversation,f.getPool),/conversation was not found/u);await assert.rejects(replySupport(customer,false,conversation,"Follow-up",undefined,f.getPool),/conversation was not found/u);});
test("customer conversation lookup is scoped to the authenticated owner",async()=>{const f=fixture();await readSupport(customer,conversation,f.getPool);assert.ok(f.sqls.some(s=>s.includes("c.customer_user_id=$2")));});
test("administrator replies create a customer notification and status updates validate lifecycle",async()=>{const f=fixture();await replySupport("00000000-0000-4000-8000-000000000004",true,conversation,"We can help",undefined,f.getPool);assert.ok(f.sqls.some(s=>s.includes("INSERT INTO public.customer_notifications")));await assert.rejects(setSupportStatus("00000000-0000-4000-8000-000000000004",conversation,"invalid",f.getPool),/status change is not allowed/u);});

test("customer follow-up increments attention while administrator replies do not",async()=>{const customerReply=fixture();await replySupport(customer,false,conversation,"More details",undefined,customerReply.getPool);assert.ok(customerReply.sqls.some(s=>s.includes("support_customer_message")));const adminReply=fixture();await replySupport("00000000-0000-4000-8000-000000000004",true,conversation,"We can help",undefined,adminReply.getPool);assert.equal(adminReply.sqls.some(s=>s.includes("support_customer_message")),false);});

test("opening a support conversation marks the current administrator's unread item read",async()=>{const f=fixture();await readSupport(null,conversation,f.getPool,"00000000-0000-4000-8000-000000000004");const read=f.sqls.findIndex(s=>s.includes("UPDATE public.customer_notifications SET read_at"));assert.ok(read>=0);assert.deepEqual(f.args[read], ["00000000-0000-4000-8000-000000000004",`/admin/support/${conversation}`]);});

test("unread count is authoritative and status totals are independent of the requested page",async()=>{
 const sqls:string[]=[];const args:unknown[][]=[];let countFilters:unknown[]=[];const client:DatabaseClient={async query(sql:string,values?:unknown[]){sqls.push(sql);args.push(values??[]);if(sql.includes("count(DISTINCT target_path)"))return {rows:[{count:2}],rowCount:1} as never;if(sql.includes("count(*) FILTER(WHERE c.status='open')")){countFilters=values??[];return {rows:[{open:12,in_progress:3,waiting_for_customer:4,resolved:7}],rowCount:1} as never;}return {rows:[],rowCount:0} as never;},release(){}};const pool={connect:async()=>client} as unknown as ManagedDatabasePool;
 assert.deepEqual(await getSupportUnreadCount("00000000-0000-4000-8000-000000000004",()=>pool),{count:2});
 const result=await listSupport(null,{category:"billing",limit:1,offset:50},()=>pool,"00000000-0000-4000-8000-000000000004");assert.equal(result.conversations.length,0);assert.deepEqual(result.statusCounts,{open:12,in_progress:3,waiting_for_customer:4,resolved:7});assert.equal(countFilters[0],"billing");assert.ok(sqls.some(sql=>sql.includes("count(*) FILTER(WHERE c.status='open')")));
});

test("customer support pagination reports no next page for exactly 25 returned rows",async()=>{
 const rows=Array.from({length:25},(_,index)=>({id:`00000000-0000-4000-8000-${String(index+100).padStart(12,"0")}`,customer_user_id:customer,website_id:null,category:"account",subject:`Request ${index}`,status:"open",created_at:new Date(),updated_at:new Date(),last_message_at:new Date(),customer_name:"Customer",customer_email:"customer@example.test",website_slug:null,website_owner:null,resolved_priority:false}));
 let queryValues:unknown[]=[];
 const client:DatabaseClient={async query(sql:string,values?:unknown[]){if(sql.includes("FROM public.support_conversations c")){queryValues=values??[];return {rows,rowCount:rows.length} as never;}return {rows:[],rowCount:0} as never;},release(){}};
 const pool={connect:async()=>client} as unknown as ManagedDatabasePool;
 const result=await listSupport(customer,{limit:25,offset:0},()=>pool);
 assert.equal(queryValues[4],26,"the service fetches one extra ordered row to detect a following page");
 assert.equal(result.conversations.length,25);
 assert.equal(result.hasNext,false);
});

test("administrator support priority filters use centrally resolved customer overrides",async()=>{
 const owner="00000000-0000-4000-8000-000000000006";const sqls:string[]=[];const client:DatabaseClient={async query(sql:string,values?:unknown[]){sqls.push(sql);let rows:Record<string,unknown>[]=[];
  if(sql.startsWith("SELECT DISTINCT owner.user_id"))rows=[{user_id:owner}];
  else if(sql.includes("FROM public.customer_plan_assignments"))rows=[{plan_key:"free",display_name:"Free"}];
  else if(sql.includes("FROM public.customer_subscriptions subscription"))rows=[];
  else if(sql.includes("FROM public.customer_lifecycles lifecycle"))rows=[];
  else if(sql.includes("FROM public.customer_plan_entitlements"))rows=PLAN_ENTITLEMENT_FEATURES.map(({key,valueType})=>({feature_key:key,value:key==="priority_support"?false:valueType==="boolean"?true:null}));
  else if(sql.includes("FROM public.customer_plan_entitlement_overrides"))rows=[{feature_key:"priority_support",value:true,customer_user_id:owner}];
  else if(sql.includes("count(*) FILTER(WHERE c.status='open')"))rows=[{open:1,in_progress:0,waiting_for_customer:0,resolved:0}];
  else if(sql.includes("FROM public.support_conversations c"))rows=[{id:conversation,customer_user_id:customer,website_id:website,category:"website",subject:"Site help",status:"open",created_at:new Date(),updated_at:new Date(),last_message_at:new Date(),customer_name:"Customer",customer_email:"customer@example.test",website_slug:"site",website_owner:owner,resolved_priority:true}];
  return {rows,rowCount:rows.length} as never;},release(){}};const pool={connect:async()=>client} as unknown as ManagedDatabasePool;
 const result=await listSupport(null,{priority:true,limit:10,offset:0},()=>pool,"00000000-0000-4000-8000-000000000004");
 assert.equal(result.conversations[0]?.priority,true);
 const supportQuery=sqls.find(sql=>sql.includes("FROM public.support_conversations c")&&!sql.startsWith("SELECT DISTINCT"))??"";
 assert.doesNotMatch(supportQuery,/customer_plan_entitlements|customer_plan_entitlement_overrides/u);
});
