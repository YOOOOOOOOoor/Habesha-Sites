import assert from "node:assert/strict";
import { test } from "node:test";
import type { DatabaseClient, ManagedDatabasePool } from "../database/pool.js";
import type { QueryResult } from "pg";
import { PLAN_ENTITLEMENT_FEATURES } from "@habesha/contracts";
import { ApiError } from "../errors/apiError.js";
import type { TeamInvitationMailer } from "./teamInvitationMailer.js";
import { acceptWebsiteInvitation, createWebsiteInvitation, getWebsiteInvitationLink, listWebsiteTeam } from "./teamService.js";

const websiteId="0e8bcedc-32eb-48d0-a8bb-5427c73acc0d",ownerId="b7d9e515-e03e-4eaf-a273-e29590a6fa91",memberId="f389cc64-fab3-4fb2-9774-cd34e3cb9554";
const instant=new Date("2026-11-12T00:00:00Z");
function featureSnapshot(teamLimit:number|null){return Object.fromEntries(PLAN_ENTITLEMENT_FEATURES.map((feature)=>[feature.key,feature.key==="team_member_limit"?teamLimit:feature.valueType==="boolean"?false:null]));}
function poolFor(options:{owner?:boolean;ownerActive?:boolean;limit?:number|null;override?:number|null;members?:number;pending?:number;userEmail?:string;invitee?:boolean;invitationStatus?:string;invitationUnexpired?:boolean;tokenStored?:boolean}={}){
  const calls:Array<{sql:string;values?:unknown[]}> = [];
  const invitation:{id:string;email_normalized:string;invited_role:string;status:string;created_at:Date;expires_at:Date;accepted_at:null;invited_user_id:null;token_hash?:string;token_ciphertext?:Buffer;token_iv?:Buffer;token_auth_tag?:Buffer}={id:"00000000-0000-4000-8000-000000000010",email_normalized:"editor@example.test",invited_role:"editor",status:options.invitationStatus??"pending",created_at:instant,expires_at:new Date(instant.getTime()+7*86400000),accepted_at:null,invited_user_id:null};
  const client:DatabaseClient={async query<Row extends Record<string,unknown>=Record<string,unknown>>(sql:string,values?:unknown[]){calls.push({sql:sql.trim(),values});let rows:Record<string,unknown>[]=[];
    if(sql.startsWith("SELECT website_id FROM public.website_team_invitations WHERE token_hash=$1"))rows=invitation.token_hash===undefined||invitation.token_hash===values?.[0]?[{website_id:websiteId}]:[];
    else if(sql.includes("SELECT membership.user_id FROM public.website_memberships"))rows=options.ownerActive===false?[]:[{user_id:ownerId}];
    else if(sql.includes("SELECT user_id FROM public.website_memberships WHERE website_id=$1 AND role='owner'"))rows=[{user_id:ownerId}];
    else if(sql.includes("SELECT site.id,site.slug,COALESCE(draft.content->>'businessName'"))rows=[{id:websiteId,slug:"luna-cafe",name:"Luna Cafe",status:"active",accepting_invites:true,expires_at:null}];
    else if(sql.includes("ORDER BY CASE member.role"))rows=[{user_id:ownerId,email:"owner@example.test",display_name:"Website Owner",role:"owner",created_at:instant}];
    else if(sql.includes("SELECT 1 FROM public.website_memberships membership JOIN public.users owner_account"))rows=options.owner===false||options.ownerActive===false?[]:[{one:1}];
    else if(sql.includes("FROM public.website_memberships WHERE website_id=$1 AND user_id=$2 AND role='owner'"))rows=options.owner===false?[]:[{user_id:ownerId}];
    else if(sql.includes("SELECT user_id FROM public.website_memberships WHERE website_id=$1 AND user_id=$2 AND role='owner'"))rows=options.owner===false?[]:[{user_id:ownerId}];
    else if(sql.includes("FROM public.website_memberships WHERE website_id=$1 AND role='owner' FOR UPDATE"))rows=[{user_id:ownerId}];
    else if(sql.includes("SELECT id FROM public.users WHERE id=$1 AND platform_role='client' AND is_active=true"))rows=options.ownerActive===false?[]:[{id:values?.[0]}];
    else if(sql.includes("SELECT id FROM public.users WHERE id=$1"))rows=[{id:values?.[0]}];
    else if(sql.startsWith("SELECT chosen.plan_key"))rows=values?.[0]===websiteId&&values?.[1]===ownerId?[{plan_key:"free",display_name:"Free",customer_id:ownerId,feature_snapshot:featureSnapshot(options.limit??null)}]:[];
    else if(sql.includes("FROM public.customer_plan_entitlement_overrides"))rows=options.override===undefined?[]:[{feature_key:"team_member_limit",value:options.override,customer_user_id:null}];
    else if(sql.includes("SELECT count(*)::int FROM public.website_memberships"))rows=[{members:options.members??0,pending:options.pending??0}];
    else if(sql.includes("SELECT id FROM public.users WHERE lower(btrim(email))"))rows=options.invitee?[{id:memberId}]:[];
    else if(sql.startsWith("INSERT INTO public.website_team_invitations")){Object.assign(invitation,{id:String(values?.[0]),email_normalized:String(values?.[2]),invited_role:values?.[3],token_hash:String(values?.[4]),...(options.tokenStored===false?{}:{token_ciphertext:values?.[5],token_iv:values?.[6],token_auth_tag:values?.[7]}),created_at:instant,expires_at:new Date(instant.getTime()+7*86400000)});rows=[{...invitation}];}
    else if(sql.includes("SELECT id,token_hash,token_ciphertext,token_iv,token_auth_tag,expires_at"))rows=invitation.id===values?.[0]&&invitation.status==="pending"&&options.invitationUnexpired!==false?[{id:invitation.id,token_hash:invitation.token_hash,token_ciphertext:invitation.token_ciphertext??null,token_iv:invitation.token_iv??null,token_auth_tag:invitation.token_auth_tag??null,expires_at:invitation.expires_at}]:[];
    else if(sql.includes("SELECT id,email_normalized,invited_role,status,expires_at>transaction_timestamp()"))rows=[{id:invitation.id,email_normalized:invitation.email_normalized,invited_role:invitation.invited_role,status:options.invitationStatus??"pending",unexpired:options.invitationUnexpired??true,created_by_user_id:ownerId,invited_user_id:null}];
    else if(sql.includes("SELECT email,platform_role,is_active FROM public.users"))rows=[{email:options.userEmail??"editor@example.test",platform_role:"client",is_active:true}];
    else if(sql.includes("SELECT id FROM public.website_memberships WHERE website_id=$1 AND user_id=$2 FOR UPDATE"))rows=[];
    else if(sql.startsWith("UPDATE public.website_team_invitations SET status='accepted'")){invitation.status="accepted";invitation.token_ciphertext=undefined;invitation.token_iv=undefined;invitation.token_auth_tag=undefined;}
    else if(sql.startsWith("UPDATE public.website_team_invitations SET status='expired'"))rows=[];
    return {rows,rowCount:rows.length} as unknown as QueryResult<Row>;
  },release(){}};
  const pool:ManagedDatabasePool={async connect(){return client;},async end(){}};
  return {getPool:()=>pool,calls};
}
const mailer:TeamInvitationMailer={configured:false,async sendInvitation(){throw new Error("not configured");}};

test("Owner can invite an Editor and receives the only shareable, fragment-based token URL",async()=>{
  const fake=poolFor();
  const result=await createWebsiteInvitation({websiteId,email:" Editor@Example.Test ",role:"editor"},ownerId,mailer,"https://habesha.test",fake.getPool);
  assert.equal(result.invitation.email,"editor@example.test");assert.equal(result.invitation.role,"editor");assert.equal(result.delivery,"manual_share");
  const link=new URL(result.invitationUrl);assert.equal(link.pathname,"/customer/invitations");assert.match(link.hash,/^#[A-Za-z0-9_-]{43}$/u);
  const insert=fake.calls.find((call)=>call.sql.startsWith("INSERT INTO public.website_team_invitations"));assert.equal(String(insert?.values?.[4]).length,64);assert.notEqual(insert?.values?.[4],link.hash.slice(1));
  assert.match(fake.calls.find((call)=>call.sql.includes("lower(btrim(account.email))"))?.sql??"",/JOIN public\.users AS account/u);
  assert.equal(fake.calls.some((call)=>call.sql.includes("customer_notifications")),false);
});

test("owner retrieves the same encrypted original invitation link repeatedly and it remains acceptable",async()=>{
  const fake=poolFor();
  const created=await createWebsiteInvitation({websiteId,email:"editor@example.test",role:"editor"},ownerId,mailer,"https://habesha.test",fake.getPool);
  const first=await getWebsiteInvitationLink(websiteId,created.invitation.id,ownerId,"client","https://habesha.test",fake.getPool);
  const second=await getWebsiteInvitationLink(websiteId,created.invitation.id,ownerId,"client","https://habesha.test",fake.getPool);
  assert.equal(first.invitationUrl,created.invitationUrl);assert.equal(second.invitationUrl,first.invitationUrl);assert.equal(first.expiresAt,created.invitation.expiresAt);
  assert.deepEqual(await acceptWebsiteInvitation(new URL(first.invitationUrl).hash.slice(1),memberId,fake.getPool),{websiteId,websiteName:"Luna Cafe",role:"editor"});
  await assert.rejects(getWebsiteInvitationLink(websiteId,created.invitation.id,ownerId,"client","https://habesha.test",fake.getPool),(error:unknown)=>error instanceof ApiError&&error.statusCode===404);
  const insert=fake.calls.find((call)=>call.sql.startsWith("INSERT INTO public.website_team_invitations"));
  assert.ok(Buffer.isBuffer(insert?.values?.[5]));assert.notEqual((insert?.values?.[5] as Buffer).toString(),new URL(created.invitationUrl).hash.slice(1));
});

test("invitation links cannot be retrieved by a non-owner or from an expired or legacy record",async()=>{
  const unauthorized=poolFor({owner:false});
  await assert.rejects(getWebsiteInvitationLink(websiteId,"00000000-0000-4000-8000-000000000010",ownerId,"client","https://habesha.test",unauthorized.getPool),(error:unknown)=>error instanceof ApiError&&error.statusCode===404);
  const expired=poolFor({invitationUnexpired:false});
  await assert.rejects(getWebsiteInvitationLink(websiteId,"00000000-0000-4000-8000-000000000010",ownerId,"client","https://habesha.test",expired.getPool),(error:unknown)=>error instanceof ApiError&&error.statusCode===404);
  const revoked=poolFor({invitationStatus:"revoked"});
  await assert.rejects(getWebsiteInvitationLink(websiteId,"00000000-0000-4000-8000-000000000010",ownerId,"client","https://habesha.test",revoked.getPool),(error:unknown)=>error instanceof ApiError&&error.statusCode===404);
  const legacy=poolFor({tokenStored:false});
  await assert.rejects(getWebsiteInvitationLink(websiteId,"00000000-0000-4000-8000-000000000010",ownerId,"client","https://habesha.test",legacy.getPool),(error:unknown)=>error instanceof ApiError&&error.code==="TEAM_INVITATION_LINK_UNAVAILABLE");
});

test("Owner team listing composes valid account joins and returns capacity",async()=>{
  const fake=poolFor();
  const result=await listWebsiteTeam(websiteId,ownerId,"client",fake.getPool);
  assert.equal(result.websiteId,websiteId);
  assert.equal(result.members[0]?.role,"owner");
  assert.deepEqual(result.capacity,{members:0,pendingInvitations:0,used:0,limit:null,available:null});
  const memberListSql=fake.calls.find((call)=>call.sql.includes("ORDER BY CASE member.role"))?.sql??"";
  assert.match(memberListSql,/SELECT member\.user_id,account\.email,account\.display_name/u);
  assert.match(memberListSql,/JOIN public\.users AS account/u);
  assert.doesNotMatch(memberListSql,/\buser\./u);
});

test("non-owner cannot create invitations and team capacity includes reserved invitations",async()=>{
  const unauthorized=poolFor({owner:false});
  await assert.rejects(createWebsiteInvitation({websiteId,email:"editor@example.test",role:"viewer"},ownerId,mailer,"https://habesha.test",unauthorized.getPool),(error:unknown)=>error instanceof ApiError&&error.statusCode===404);
  const full=poolFor({limit:1,members:1});
  await assert.rejects(createWebsiteInvitation({websiteId,email:"new@example.test",role:"viewer"},ownerId,mailer,"https://habesha.test",full.getPool),(error:unknown)=>error instanceof ApiError&&error.code==="PLAN_LIMIT_REACHED");
  const pendingReservation=poolFor({limit:1,pending:1});
  await assert.rejects(createWebsiteInvitation({websiteId,email:"new@example.test",role:"viewer"},ownerId,mailer,"https://habesha.test",pendingReservation.getPool),(error:unknown)=>error instanceof ApiError&&error.code==="PLAN_LIMIT_REACHED");
});

test("suspended owners cannot create or accept website team invitations",async()=>{
  const ownerSuspended=poolFor({ownerActive:false});
  await assert.rejects(createWebsiteInvitation({websiteId,email:"editor@example.test",role:"editor"},ownerId,mailer,"https://habesha.test",ownerSuspended.getPool),(error:unknown)=>error instanceof ApiError&&error.statusCode===404);
  assert.equal(ownerSuspended.calls.some(call=>call.sql.startsWith("INSERT INTO public.website_team_invitations")),false);
  const acceptance=poolFor({ownerActive:false,userEmail:"editor@example.test"});
  await assert.rejects(acceptWebsiteInvitation("A".repeat(43),memberId,acceptance.getPool),(error:unknown)=>error instanceof ApiError&&error.code==="TEAM_INVITATION_INVALID");
  assert.equal(acceptance.calls.some(call=>call.sql.startsWith("INSERT INTO public.website_memberships")),false);
});

test("configured plan entitlement governs invitation capacity",async()=>{
  const fake=poolFor({limit:2,members:0});
  const result=await createWebsiteInvitation({websiteId,email:"viewer@example.test",role:"viewer"},ownerId,mailer,"https://habesha.test",fake.getPool);
  assert.equal(result.invitation.role,"viewer");
});

test("active team entitlement override replaces the plan limit",async()=>{
  const fake=poolFor({limit:null,override:0,members:0});
  await assert.rejects(createWebsiteInvitation({websiteId,email:"viewer@example.test",role:"viewer"},ownerId,mailer,"https://habesha.test",fake.getPool),(error:unknown)=>error instanceof ApiError&&error.code==="PLAN_LIMIT_REACHED");
});

test("invitation acceptance rejects a different authenticated email without creating membership",async()=>{
  const fake=poolFor({userEmail:"someone-else@example.test"});
  await assert.rejects(acceptWebsiteInvitation("A".repeat(43),memberId,fake.getPool),(error:unknown)=>error instanceof ApiError&&error.code==="TEAM_INVITATION_INVALID");
  assert.equal(fake.calls.some((call)=>call.sql.startsWith("INSERT INTO public.website_memberships")),false);
});

test("matching invitee accepts once and expired invitations do not create membership",async()=>{
  const accepted=poolFor({userEmail:" Editor@Example.Test "});
  assert.deepEqual(await acceptWebsiteInvitation("A".repeat(43),memberId,accepted.getPool),{websiteId,websiteName:"Luna Cafe",role:"editor"});
  assert.ok(accepted.calls.some((call)=>call.sql.startsWith("INSERT INTO public.website_memberships")));
  assert.ok(accepted.calls.some((call)=>call.sql.startsWith("UPDATE public.website_team_invitations SET status='accepted'")));
  const expired=poolFor({userEmail:"editor@example.test",invitationUnexpired:false});
  await assert.rejects(acceptWebsiteInvitation("A".repeat(43),memberId,expired.getPool),(error:unknown)=>error instanceof ApiError&&error.code==="TEAM_INVITATION_INVALID");
  assert.equal(expired.calls.some((call)=>call.sql.startsWith("INSERT INTO public.website_memberships")),false);
});
