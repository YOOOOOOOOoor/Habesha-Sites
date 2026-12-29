import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { normalizeEmailAddress } from "@habesha/contracts";
import type { DatabaseQueryExecutor, ManagedDatabasePool } from "../database/pool.js";
import { withTransaction } from "../database/transaction.js";
import { ApiError } from "../errors/apiError.js";
import { env } from "../config/env.js";
import { decryptCustomerActivationToken, encryptCustomerActivationToken } from "../auth/customerActivationTokenCrypto.js";
import { createCustomerNotificationOnce } from "../customers/createCustomerNotification.js";
import type { CustomerNotification } from "@habesha/contracts";
import { enforceAdditionalLimit, featureValue, resolveWebsiteEntitlements } from "../entitlements/entitlementService.js";
import type { TeamInvitationMailer } from "./teamInvitationMailer.js";

type GetPool = () => Pick<ManagedDatabasePool, "connect">;
const INVITATION_LIFETIME_DAYS = 7;
const invitationHash = (token: string) => createHash("sha256").update(token, "utf8").digest("hex");
const invitationError = () => new ApiError(404, "TEAM_INVITATION_INVALID", "This invitation is invalid, expired, revoked, or intended for another account.");
const memberPath = (websiteId: string) => `/customer/websites/${websiteId}/team`;
const localRateSecret=randomBytes(32);

export async function reserveTeamOperationRateLimit(sourceAddress:string,operation:"invitation_create"|"invitation_accept",getPool:GetPool){
  const secret=env.SESSION_SECRET?Buffer.from(env.SESSION_SECRET,"utf8"):localRateSecret;
  const sourceHash=createHmac("sha256",secret).update(`habesha-sites:team-rate:${sourceAddress}`,"utf8").digest("hex");
  const limit=operation==="invitation_create"?10:20;
  const count=await withTransaction(async(tx)=>{
    await tx.query("DELETE FROM public.website_team_operation_limits WHERE window_started_at<clock_timestamp()-interval '24 hours'");
    const result=await tx.query<{attempt_count:number}>(`INSERT INTO public.website_team_operation_limits(source_hash,operation,window_started_at,attempt_count)
      VALUES($1,$2,clock_timestamp(),1)
      ON CONFLICT(source_hash,operation) DO UPDATE SET
        attempt_count=CASE WHEN public.website_team_operation_limits.window_started_at<=clock_timestamp()-interval '15 minutes' THEN 1 ELSE public.website_team_operation_limits.attempt_count+1 END,
        window_started_at=CASE WHEN public.website_team_operation_limits.window_started_at<=clock_timestamp()-interval '15 minutes' THEN clock_timestamp() ELSE public.website_team_operation_limits.window_started_at END
      RETURNING attempt_count`,[sourceHash,operation]);
    return Number(result.rows[0]?.attempt_count??limit+1);
  },getPool);
  if(count>limit)throw new ApiError(429,"TEAM_OPERATION_RATE_LIMITED","Too many team invitation attempts. Try again later.");
}

function mappedInvitation(row: Record<string, unknown>) {
  return {
    id: String(row.id), email: String(row.email_normalized), role: row.invited_role,
    status: row.effective_status ?? row.status,
    createdAt: new Date(row.created_at as Date | string).toISOString(),
    expiresAt: new Date(row.expires_at as Date | string).toISOString(),
    acceptedAt: row.accepted_at === null ? null : new Date(row.accepted_at as Date | string).toISOString(),
    invitedUserId: row.invited_user_id === null ? null : String(row.invited_user_id),
  };
}

async function requireOwner(tx: DatabaseQueryExecutor, websiteId: string, ownerId: string) {
  const site = await tx.query<{ id: string; slug: string; name: string | null; status: string; expires_at: Date | string | null }>(
    `SELECT site.id,site.slug,COALESCE(draft.content->>'businessName',draft.content->'identity'->>'name') AS name,site.status,site.expires_at
     FROM public.websites site LEFT JOIN public.website_drafts draft ON draft.website_id=site.id
     WHERE site.id=$1 FOR UPDATE OF site`, [websiteId]);
  const website = site.rows[0];
  if (!website) throw new ApiError(404, "WEBSITE_NOT_FOUND", "The requested website was not found.");
  const membership = await tx.query<{ user_id: string }>(
    "SELECT user_id FROM public.website_memberships WHERE website_id=$1 AND user_id=$2 AND role='owner' FOR UPDATE", [websiteId,ownerId]);
  if (!membership.rows[0]) throw new ApiError(404, "WEBSITE_NOT_FOUND", "The requested website was not found.");
  const account = await tx.query("SELECT id FROM public.users WHERE id=$1 AND platform_role='client' AND is_active=true FOR UPDATE", [ownerId]);
  if (!account.rows[0]) throw new ApiError(404,"WEBSITE_NOT_FOUND","The requested website was not found.");
  return website;
}

async function requireInvitationManager(tx:DatabaseQueryExecutor,websiteId:string,actorId:string,platformRole:"client"|"admin"){
  if(platformRole==="client"){
    await requireOwner(tx,websiteId,actorId);
    return;
  }
  const admin=await tx.query("SELECT id FROM public.users WHERE id=$1 AND platform_role='admin' AND is_active=true FOR SHARE",[actorId]);
  const site=await tx.query("SELECT id FROM public.websites WHERE id=$1 FOR SHARE",[websiteId]);
  if(!admin.rows[0]||!site.rows[0])throw new ApiError(404,"WEBSITE_NOT_FOUND","The requested website was not found.");
}

async function recordActivity(tx: DatabaseQueryExecutor, websiteId: string, actorId: string | null, action: string, targetId: string, metadata: Record<string, unknown> = {}) {
  const id=randomUUID();
  await tx.query(
    `INSERT INTO public.activity_events(id,website_id,actor_user_id,action_type,target_type,target_id,metadata)
     VALUES($1,$2,$3,$4,'website_team',$5,$6::jsonb)`,
    [id,websiteId,actorId,action,targetId,JSON.stringify(metadata)]);
  return id;
}

async function notify(tx: DatabaseQueryExecutor, userId: string | null | undefined, type: CustomerNotification["type"], title: string, message: string, targetPath: string | null, sourceEventType: string, sourceEventId: string) {
  if (!userId) return;
  await createCustomerNotificationOnce(tx,{userId,type,title,message,targetPath,sourceEventType,sourceEventId});
}

async function expireInvitations(tx: DatabaseQueryExecutor, websiteId: string, email?: string) {
  const rows = await tx.query<{ id: string; invited_user_id: string | null; email_normalized: string }>(
    `UPDATE public.website_team_invitations
     SET status='expired',expired_at=clock_timestamp(),token_ciphertext=NULL,token_iv=NULL,token_auth_tag=NULL
     WHERE website_id=$1 AND status='pending' AND expires_at<=clock_timestamp()
       AND ($2::text IS NULL OR email_normalized=$2)
     RETURNING id,invited_user_id,email_normalized`, [websiteId,email ?? null]);
  for (const row of rows.rows) {
    await notify(tx,row.invited_user_id,"team_invitation_expired","Team invitation expired","A website team invitation has expired.","/customer/notifications","team.invitation_expired",row.id);
    await recordActivity(tx,websiteId,null,"website.team.invitation_expired",row.id);
  }
}

async function capacity(tx: DatabaseQueryExecutor, websiteId: string, ownerId: string, excludedInvitationId?: string) {
  const counts = await tx.query<{ members: number | string; pending: number | string }>(
    `SELECT
       (SELECT count(*)::int FROM public.website_memberships WHERE website_id=$1 AND role IN ('editor','viewer')) AS members,
       (SELECT count(*)::int FROM public.website_team_invitations WHERE website_id=$1 AND status='pending'
          AND expires_at>clock_timestamp() AND ($2::uuid IS NULL OR id<>$2)) AS pending`, [websiteId,excludedInvitationId ?? null]);
  const members = Number(counts.rows[0]?.members ?? 0);
  const pendingInvitations = Number(counts.rows[0]?.pending ?? 0);
  const entitlements = await resolveWebsiteEntitlements(ownerId,websiteId,tx);
  const limitValue = featureValue(entitlements,"team_member_limit");
  const limit = limitValue === null ? null : Number(limitValue);
  return { members,pendingInvitations,used:members+pendingInvitations,limit,available:limit===null?null:Math.max(0,limit-members-pendingInvitations) };
}

/** Uses the same membership, pending-invitation, and effective-entitlement calculation as team mutations. */
export async function getWebsiteTeamCapacity(websiteId: string, ownerId: string, executor: DatabaseQueryExecutor) {
  return capacity(executor, websiteId, ownerId);
}

async function reserveTeamSlot(tx: DatabaseQueryExecutor, websiteId: string, ownerId: string, excludedInvitationId?: string) {
  const current = await capacity(tx,websiteId,ownerId,excludedInvitationId);
  await enforceAdditionalLimit(tx,ownerId,"team_member_limit",current.used,current.used+1,websiteId);
  return current;
}

export async function listWebsiteTeam(websiteId: string, actorId: string, platformRole: "admin"|"client", getPool: GetPool) {
  const client=await getPool().connect();
  try {
    const owner=await client.query<{user_id:string}>("SELECT user_id FROM public.website_memberships WHERE website_id=$1 AND role='owner'",[websiteId]);
    const ownerId=owner.rows[0]?.user_id;
    if(platformRole!=="admin"){
      const authorized=await client.query(`SELECT 1 FROM public.website_memberships membership JOIN public.users owner_account
        ON owner_account.id=membership.user_id AND owner_account.is_active=true
        WHERE membership.website_id=$1 AND membership.user_id=$2 AND membership.role='owner'`,[websiteId,actorId]);
      if(!authorized.rows[0])throw new ApiError(404,"WEBSITE_NOT_FOUND","The requested website was not found.");
    }
    const members=await client.query<Record<string,unknown>>(`SELECT member.user_id,account.email,account.display_name,member.role,member.created_at
        FROM public.website_memberships member JOIN public.users AS account ON account.id=member.user_id
        WHERE member.website_id=$1 ORDER BY CASE member.role WHEN 'owner' THEN 0 ELSE 1 END,account.email,member.user_id`,[websiteId]);
    const nonOwners=members.rows.filter((row)=>row.role!=="owner").length;
    const teamCapacity=ownerId?await capacity(client,websiteId,ownerId):{members:nonOwners,pendingInvitations:0,used:nonOwners,limit:null,available:null};
    return {websiteId,members:members.rows.map((row)=>({userId:String(row.user_id),email:String(row.email),displayName:String(row.display_name),role:row.role,joinedAt:new Date(row.created_at as Date|string).toISOString()})),capacity:teamCapacity};
  }finally{client.release();}
}

export async function listWebsiteInvitations(websiteId:string,ownerId:string,getPool:GetPool){
  await withTransaction(async(tx)=>{await requireOwner(tx,websiteId,ownerId);await expireInvitations(tx,websiteId);},getPool);
  const client=await getPool().connect();
  try{
    const result=await client.query<Record<string,unknown>>(`SELECT id,email_normalized,invited_role,status,created_at,expires_at,accepted_at,invited_user_id,
      CASE WHEN status='pending' AND expires_at<=clock_timestamp() THEN 'expired' ELSE status END effective_status
      FROM public.website_team_invitations WHERE website_id=$1 ORDER BY created_at DESC,id DESC LIMIT 100`,[websiteId]);
    return {invitations:result.rows.map(mappedInvitation)};
  }finally{client.release();}
}

async function insertInvitation(tx:DatabaseQueryExecutor,websiteId:string,ownerId:string,emailNormalized:string,role:"editor"|"viewer",invitationId:string,token:string){
  await expireInvitations(tx,websiteId,emailNormalized);
  const duplicate=await tx.query("SELECT id FROM public.website_team_invitations WHERE website_id=$1 AND email_normalized=$2 AND status='pending' AND expires_at>clock_timestamp() FOR UPDATE",[websiteId,emailNormalized]);
  if(duplicate.rows[0])throw new ApiError(409,"TEAM_INVITATION_ALREADY_PENDING","An active invitation already exists for this email address.");
  const existingMember=await tx.query("SELECT 1 FROM public.website_memberships member JOIN public.users AS account ON account.id=member.user_id WHERE member.website_id=$1 AND lower(btrim(account.email))=$2",[websiteId,emailNormalized]);
  if(existingMember.rows[0])throw new ApiError(409,"TEAM_MEMBER_ALREADY_EXISTS","This customer is already a member of the website.");
  await reserveTeamSlot(tx,websiteId,ownerId);
  const invited=await tx.query<{id:string}>("SELECT id FROM public.users WHERE lower(btrim(email))=$1 AND platform_role='client' AND is_active=true",[emailNormalized]);
  let encryptedToken:{ciphertext:Buffer;iv:Buffer;authTag:Buffer};
  try{encryptedToken=encryptCustomerActivationToken(token);}
  catch(cause){throw new ApiError(503,"TEAM_INVITATION_ENCRYPTION_UNAVAILABLE","Secure team invitation links cannot be created because token encryption is unavailable.",{cause});}
  const result=await tx.query<Record<string,unknown>>(`INSERT INTO public.website_team_invitations
    (id,website_id,email_normalized,invited_role,token_hash,token_ciphertext,token_iv,token_auth_tag,created_by_user_id,invited_user_id,expires_at)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,clock_timestamp()+($11::int*interval '1 day'))
    RETURNING id,email_normalized,invited_role,status,created_at,expires_at,accepted_at,invited_user_id`,
    [invitationId,websiteId,emailNormalized,role,invitationHash(token),encryptedToken.ciphertext,encryptedToken.iv,encryptedToken.authTag,ownerId,invited.rows[0]?.id??null,INVITATION_LIFETIME_DAYS]);
  const row=result.rows[0]!;
  if(invited.rows[0])await notify(tx,invited.rows[0].id,"team_invitation_received","Website team invitation","You have been invited to join a website team. Open the link shared by the website owner to accept.","/customer/dashboard","team.invitation_received",String(row.id));
  await recordActivity(tx,websiteId,ownerId,"website.team.invitation_created",invitationId,{role});
  return row;
}

async function deliverInvitation(row:Record<string,unknown>,token:string,mailer:TeamInvitationMailer,origin:string){
  const invitationUrl=new URL("/customer/invitations",origin);
  invitationUrl.hash=token;
  const url=invitationUrl.toString();
  let delivery:"email_sent"|"manual_share"="manual_share";
  if(mailer.configured){try{await mailer.sendInvitation(String(row.email_normalized),url);delivery="email_sent";}catch{/* Keep the owner-provided link available when delivery fails. */}}
  return {invitation:mappedInvitation(row),invitationUrl:url,delivery};
}

export async function createWebsiteInvitation(input:{websiteId:string;email:string;role:"editor"|"viewer"},ownerId:string,mailer:TeamInvitationMailer,origin:string,getPool:GetPool){
  const emailNormalized=normalizeEmailAddress(input.email),token=randomBytes(32).toString("base64url"),id=randomUUID();
  const row=await withTransaction(async(tx)=>{await requireOwner(tx,input.websiteId,ownerId);return insertInvitation(tx,input.websiteId,ownerId,emailNormalized,input.role,id,token);},getPool);
  return deliverInvitation(row,token,mailer,origin);
}

/** Returns only the original pending token to an authorized website owner/admin. */
export async function getWebsiteInvitationLink(websiteId:string,invitationId:string,actorId:string,platformRole:"client"|"admin",origin:string,getPool:GetPool){
  return withTransaction(async(tx)=>{
    await requireInvitationManager(tx,websiteId,actorId,platformRole);
    await expireInvitations(tx,websiteId);
    const result=await tx.query<{id:string;token_hash:string;token_ciphertext:Buffer|null;token_iv:Buffer|null;token_auth_tag:Buffer|null;expires_at:Date|string}>(
      `SELECT id,token_hash,token_ciphertext,token_iv,token_auth_tag,expires_at
       FROM public.website_team_invitations
       WHERE id=$1 AND website_id=$2 AND status='pending' AND expires_at>transaction_timestamp() FOR UPDATE`,[invitationId,websiteId]);
    const invitation=result.rows[0];
    if(!invitation)throw new ApiError(404,"TEAM_INVITATION_LINK_UNAVAILABLE","This invitation link is no longer available.");
    if(!invitation.token_ciphertext||!invitation.token_iv||!invitation.token_auth_tag)throw new ApiError(409,"TEAM_INVITATION_LINK_UNAVAILABLE","This older pending invitation remains valid, but its original link cannot be recovered. Revoke it, then use Replace link to create a fresh invitation.");
    let token:string;
    try{token=decryptCustomerActivationToken(invitation.token_ciphertext,invitation.token_iv,invitation.token_auth_tag);}
    catch(cause){throw new ApiError(503,"TEAM_INVITATION_LINK_UNAVAILABLE","This invitation link cannot be recovered securely.",{cause});}
    const expected=Buffer.from(invitation.token_hash.trim(),"hex"),actual=createHash("sha256").update(token,"utf8").digest();
    if(expected.length!==actual.length||!timingSafeEqual(expected,actual))throw new ApiError(503,"TEAM_INVITATION_LINK_UNAVAILABLE","This invitation link cannot be recovered securely.");
    const invitationUrl=new URL("/customer/invitations",origin);invitationUrl.hash=token;
    return{invitationId:String(invitation.id),invitationUrl:invitationUrl.toString(),expiresAt:new Date(invitation.expires_at).toISOString()};
  },getPool);
}

export async function replaceWebsiteInvitation(websiteId:string,invitationId:string,ownerId:string,mailer:TeamInvitationMailer,origin:string,getPool:GetPool){
  const token=randomBytes(32).toString("base64url"),replacementId=randomUUID();
  const row=await withTransaction(async(tx)=>{
    await requireOwner(tx,websiteId,ownerId);await expireInvitations(tx,websiteId);
    const prior=await tx.query<{email_normalized:string;invited_role:"editor"|"viewer";status:string;expires_at:Date|string}>("SELECT email_normalized,invited_role,status,expires_at FROM public.website_team_invitations WHERE id=$1 AND website_id=$2 FOR UPDATE",[invitationId,websiteId]);
    const invitation=prior.rows[0];
    if(!invitation||!(invitation.status==="expired"||invitation.status==="revoked"))throw new ApiError(409,"TEAM_INVITATION_NOT_REPLACEABLE","Only an expired or revoked invitation can be replaced.");
    return insertInvitation(tx,websiteId,ownerId,invitation.email_normalized,invitation.invited_role,replacementId,token);
  },getPool);
  return deliverInvitation(row,token,mailer,origin);
}

export async function revokeWebsiteInvitation(websiteId:string,invitationId:string,ownerId:string,getPool:GetPool){
  return withTransaction(async(tx)=>{
    await requireOwner(tx,websiteId,ownerId);await expireInvitations(tx,websiteId);
    const result=await tx.query<{id:string;email_normalized:string;invited_user_id:string|null;status:string}>("SELECT id,email_normalized,invited_user_id,status FROM public.website_team_invitations WHERE id=$1 AND website_id=$2 FOR UPDATE",[invitationId,websiteId]);
    const invitation=result.rows[0];if(!invitation)throw new ApiError(404,"TEAM_INVITATION_NOT_FOUND","The invitation was not found.");
    if(invitation.status!=="pending")throw new ApiError(409,"TEAM_INVITATION_NOT_PENDING","Only a pending invitation can be revoked.");
    await tx.query("UPDATE public.website_team_invitations SET status='revoked',revoked_by_user_id=$2,revoked_at=clock_timestamp(),token_ciphertext=NULL,token_iv=NULL,token_auth_tag=NULL WHERE id=$1",[invitationId,ownerId]);
    await notify(tx,invitation.invited_user_id,"team_invitation_revoked","Website invitation revoked","A website team invitation has been revoked.","/customer/notifications","team.invitation_revoked",invitation.id);
    await recordActivity(tx,websiteId,ownerId,"website.team.invitation_revoked",invitationId);
    return {id:invitationId,status:"revoked" as const};
  },getPool);
}

export async function acceptWebsiteInvitation(token:string,userId:string,getPool:GetPool){
  const tokenHash=invitationHash(token);
  const websiteIdLookup=await getPool().connect();let websiteId:string|undefined;
  try{const result=await websiteIdLookup.query<{website_id:string}>("SELECT website_id FROM public.website_team_invitations WHERE token_hash=$1",[tokenHash]);websiteId=result.rows[0]?.website_id;}finally{websiteIdLookup.release();}
  if(!websiteId)throw invitationError();
  const result=await withTransaction(async(tx)=>{
    const websiteResult=await tx.query<{id:string;slug:string;name:string|null;status:string;accepting_invites:boolean}>(`SELECT site.id,site.slug,COALESCE(draft.content->>'businessName',draft.content->'identity'->>'name') name,site.status,
      (site.expires_at IS NULL OR site.expires_at>transaction_timestamp()) AS accepting_invites
      FROM public.websites site LEFT JOIN public.website_drafts draft ON draft.website_id=site.id WHERE site.id=$1 FOR UPDATE OF site`,[websiteId]);
    const website=websiteResult.rows[0];if(!website||website.status!=="active"||!website.accepting_invites)throw invitationError();
    const request=await tx.query<{id:string;email_normalized:string;invited_role:"editor"|"viewer";status:string;unexpired:boolean;created_by_user_id:string;invited_user_id:string|null}>("SELECT id,email_normalized,invited_role,status,expires_at>transaction_timestamp() AS unexpired,created_by_user_id,invited_user_id FROM public.website_team_invitations WHERE token_hash=$1 AND website_id=$2 FOR UPDATE",[tokenHash,websiteId]);
    const invitation=request.rows[0];
    const customer=await tx.query<{email:string;platform_role:string;is_active:boolean}>("SELECT email,platform_role,is_active FROM public.users WHERE id=$1 FOR SHARE",[userId]);
    const user=customer.rows[0];
    if(!invitation||invitation.status!=="pending"||!invitation.unexpired||!user||user.platform_role!=="client"||!user.is_active||normalizeEmailAddress(user.email)!==invitation.email_normalized)throw invitationError();
    const owner=await tx.query<{user_id:string}>(`SELECT membership.user_id FROM public.website_memberships membership
      JOIN public.users account ON account.id=membership.user_id AND account.platform_role='client' AND account.is_active=true
      WHERE membership.website_id=$1 AND membership.role='owner' FOR UPDATE OF membership,account`,[websiteId]);
    const ownerId=owner.rows[0]?.user_id;if(!ownerId)throw invitationError();
    const member=await tx.query("SELECT id FROM public.website_memberships WHERE website_id=$1 AND user_id=$2 FOR UPDATE",[websiteId,userId]);
    if(member.rows[0])throw new ApiError(409,"TEAM_MEMBER_ALREADY_EXISTS","This customer already has access to the website.");
    await reserveTeamSlot(tx,websiteId,ownerId,invitation.id);
    await tx.query("INSERT INTO public.website_memberships(id,website_id,user_id,role) VALUES($1,$2,$3,$4)",[randomUUID(),websiteId,userId,invitation.invited_role]);
    await tx.query("UPDATE public.website_team_invitations SET status='accepted',accepted_by_user_id=$2,accepted_at=clock_timestamp(),token_ciphertext=NULL,token_iv=NULL,token_auth_tag=NULL WHERE id=$1 AND status='pending'",[invitation.id,userId]);
    await recordActivity(tx,websiteId,userId,"website.team.invitation_accepted",invitation.id,{role:invitation.invited_role});
    await notify(tx,ownerId,"team_invitation_accepted","Team invitation accepted",`${user.email} accepted a website team invitation.`,memberPath(websiteId),"team.invitation_accepted",invitation.id);
    if(!invitation.invited_user_id)await notify(tx,userId,"team_invitation_received","You joined a website team",`You now have ${invitation.invited_role} access to ${website.name??website.slug}.`,"/customer/dashboard","team.member_joined",invitation.id);
    return {websiteId,websiteName:website.name??"Your website",role:invitation.invited_role};
  },getPool);
  return result;
}

export async function changeWebsiteMemberRole(websiteId:string,targetUserId:string,ownerId:string,role:"editor"|"viewer",getPool:GetPool){
  return withTransaction(async(tx)=>{
    await requireOwner(tx,websiteId,ownerId);
    if(targetUserId===ownerId)throw new ApiError(409,"TEAM_OWNER_CANNOT_CHANGE_ROLE","The website owner cannot change their own role.");
    const target=await tx.query<{role:string;email:string}>("SELECT member.role,account.email FROM public.website_memberships member JOIN public.users AS account ON account.id=member.user_id WHERE member.website_id=$1 AND member.user_id=$2 FOR UPDATE OF member",[websiteId,targetUserId]);
    if(!target.rows[0])throw new ApiError(404,"TEAM_MEMBER_NOT_FOUND","The team member was not found.");
    if(target.rows[0].role==="owner")throw new ApiError(409,"TEAM_LAST_OWNER_PROTECTED","The website owner cannot be demoted or removed.");
    if(target.rows[0].role===role)return {userId:targetUserId,role};
    await tx.query("UPDATE public.website_memberships SET role=$3,updated_at=clock_timestamp() WHERE website_id=$1 AND user_id=$2",[websiteId,targetUserId,role]);
    const eventId=await recordActivity(tx,websiteId,ownerId,"website.team.member_role_changed",targetUserId,{previousRole:target.rows[0].role,nextRole:role});
    await notify(tx,targetUserId,"team_member_role_changed","Website role updated",`Your website team role is now ${role}.`,memberPath(websiteId),"team.member_role_changed",eventId);
    return {userId:targetUserId,role};
  },getPool);
}

export async function removeWebsiteMember(websiteId:string,targetUserId:string,ownerId:string,getPool:GetPool){
  return withTransaction(async(tx)=>{
    await requireOwner(tx,websiteId,ownerId);
    if(targetUserId===ownerId)throw new ApiError(409,"TEAM_OWNER_CANNOT_REMOVE_SELF","The website owner cannot remove themselves.");
    const target=await tx.query<{role:string;email:string}>("SELECT member.role,account.email FROM public.website_memberships member JOIN public.users AS account ON account.id=member.user_id WHERE member.website_id=$1 AND member.user_id=$2 FOR UPDATE OF member",[websiteId,targetUserId]);
    if(!target.rows[0])throw new ApiError(404,"TEAM_MEMBER_NOT_FOUND","The team member was not found.");
    if(target.rows[0].role==="owner")throw new ApiError(409,"TEAM_LAST_OWNER_PROTECTED","The website owner cannot be demoted or removed.");
    await tx.query("DELETE FROM public.website_memberships WHERE website_id=$1 AND user_id=$2 AND role IN ('editor','viewer')",[websiteId,targetUserId]);
    const eventId=await recordActivity(tx,websiteId,ownerId,"website.team.member_removed",targetUserId,{role:target.rows[0].role});
    await notify(tx,targetUserId,"team_member_removed","Website access removed","Your access to a website has been removed.","/customer/dashboard","team.member_removed",eventId);
    return {userId:targetUserId,removed:true as const};
  },getPool);
}
