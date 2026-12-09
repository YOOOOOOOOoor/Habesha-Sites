import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { CustomerIdentitySchema, normalizeEmailAddress, AcceptNewOwnerInvitationInputSchema, CreateOwnerInvitationSchema, InspectOwnerInvitationInputSchema } from "@habesha/contracts";
import type { DatabaseQueryExecutor, ManagedDatabasePool } from "../database/pool.js";
import { withTransaction } from "../database/transaction.js";
import { createCustomerNotificationOnce } from "../customers/createCustomerNotification.js";
import { ApiError } from "../errors/apiError.js";
import { hashAdminPassword } from "../auth/passwordHasher.js";
import { decryptCustomerActivationToken, encryptCustomerActivationToken } from "../auth/customerActivationTokenCrypto.js";
import type { OwnerInvitationMailer } from "./ownerInvitationMailer.js";

type GetPool=()=>Pick<ManagedDatabasePool,"connect">;
const LIFETIME_HOURS=72;
const hashToken=(token:string)=>createHash("sha256").update(token,"utf8").digest("hex");
const invalid=()=>new ApiError(404,"OWNER_INVITATION_INVALID","This invitation is invalid, expired, revoked, or intended for another account.");
type WebsiteRow={id:string;slug:string;business_name:string|null;status:string;accepting_invites:boolean};
type InvitationRow={id:string;website_id:string;email_normalized:string;invited_display_name:string;token_hash:string;status:string;created_at:Date|string;expires_at:Date|string;accepted_at:Date|string|null;accepted_by_user_id:string|null;unexpired:boolean};

function mapInvitation(row:Record<string,unknown>){return {
  id:String(row.id),email:String(row.email_normalized),displayName:String(row.invited_display_name),status:row.effective_status??row.status,
  createdAt:new Date(row.created_at as Date|string).toISOString(),expiresAt:new Date(row.expires_at as Date|string).toISOString(),
  acceptedAt:row.accepted_at===null?null:new Date(row.accepted_at as Date|string).toISOString(),
  acceptedByUserId:row.accepted_by_user_id===null?null:String(row.accepted_by_user_id),
};}

async function activity(tx:DatabaseQueryExecutor,websiteId:string,actorId:string|null,action:string,targetType:string,targetId:string,metadata:Record<string,unknown>={}){
  await tx.query(`INSERT INTO public.activity_events(id,website_id,actor_user_id,action_type,target_type,target_id,metadata)
    VALUES($1,$2,$3,$4,$5,$6,$7::jsonb)`,[randomUUID(),websiteId,actorId,action,targetType,targetId,JSON.stringify(metadata)]);
}
async function websiteForUpdate(tx:DatabaseQueryExecutor,websiteId:string):Promise<WebsiteRow>{
  const result=await tx.query<WebsiteRow>(`SELECT site.id,site.slug,COALESCE(draft.content->>'businessName',draft.content->'identity'->>'name') business_name,site.status,
    (site.expires_at IS NULL OR site.expires_at>transaction_timestamp()) accepting_invites
    FROM public.websites site LEFT JOIN public.website_drafts draft ON draft.website_id=site.id WHERE site.id=$1 FOR UPDATE OF site`,[websiteId]);
  const website=result.rows[0];if(!website)throw new ApiError(404,"WEBSITE_NOT_FOUND","The website was not found.");return website;
}
async function assertUnassigned(tx:DatabaseQueryExecutor,websiteId:string){
  const owner=await tx.query("SELECT user_id FROM public.website_memberships WHERE website_id=$1 AND role='owner' FOR UPDATE",[websiteId]);
  if(owner.rows[0])throw new ApiError(409,"WEBSITE_ALREADY_ASSIGNED","This website already has an Owner assigned.");
}
async function expirePending(tx:DatabaseQueryExecutor,websiteId:string){
  const expired=await tx.query<{id:string}>(`UPDATE public.website_owner_invitations SET status='expired',expired_at=clock_timestamp(),token_ciphertext=NULL,token_iv=NULL,token_auth_tag=NULL
    WHERE website_id=$1 AND status='pending' AND expires_at<=clock_timestamp() RETURNING id`,[websiteId]);
  for(const row of expired.rows)await activity(tx,websiteId,null,"website.owner_invitation_expired","website_owner_invitation",row.id);
}
async function insertInvitation(tx:DatabaseQueryExecutor,websiteId:string,adminId:string,displayName:string,email:string){
  const account=await tx.query<{platform_role:string;is_active:boolean}>("SELECT platform_role,is_active FROM public.users WHERE lower(btrim(email))=$1 FOR SHARE",[email]);
  if(account.rows[0]&&(account.rows[0].platform_role!=="client"||!account.rows[0].is_active))throw new ApiError(409,"OWNER_INVITATION_EMAIL_NOT_CUSTOMER","This email cannot be invited as a customer account.");
  const token=randomBytes(32).toString("base64url"),id=randomUUID();
  let encryptedToken:{ciphertext:Buffer;iv:Buffer;authTag:Buffer};
  try { encryptedToken=encryptCustomerActivationToken(token); }
  catch (cause) { throw new ApiError(503,"OWNER_INVITATION_ENCRYPTION_UNAVAILABLE","Secure Owner invitation links cannot be created because token encryption is unavailable.",{cause}); }
  const result=await tx.query<Record<string,unknown>>(`WITH issued AS (SELECT clock_timestamp() AS created_at)
    INSERT INTO public.website_owner_invitations
    (id,website_id,invited_display_name,email_normalized,token_hash,token_ciphertext,token_iv,token_auth_tag,created_by_admin_id,created_at,expires_at)
    SELECT $1,$2,$3,$4,$5,$6,$7,$8,$9,issued.created_at,issued.created_at+($10::int*interval '1 hour') FROM issued
    RETURNING id,website_id,email_normalized,invited_display_name,status,created_at,expires_at,accepted_at,accepted_by_user_id`,
    [id,websiteId,displayName,email,hashToken(token),encryptedToken.ciphertext,encryptedToken.iv,encryptedToken.authTag,adminId,LIFETIME_HOURS]);
  const row=result.rows[0];if(!row)throw new Error("Owner invitation insert returned no row.");
  await activity(tx,websiteId,adminId,"website.owner_invitation_created","website_owner_invitation",id,{email});
  return {row,token};
}
async function deliver(row:Record<string,unknown>,token:string,mailer:OwnerInvitationMailer,origin:string){
  const url=new URL("/customer/owner-invitations",origin);url.hash=token;
  if(mailer.configured){try{await mailer.sendInvitation(String(row.email_normalized),String(row.invited_display_name),String(row.business_name??row.slug),url.toString());return {invitation:mapInvitation(row),delivery:"email_sent" as const};}catch{/* Manual fallback retains the same hashed, expiring invitation. */}}
  return {invitation:mapInvitation(row),delivery:"manual_share" as const,invitationUrl:url.toString()};
}

export async function listWebsiteOwnerInvitationState(websiteId:string,getPool:GetPool){
  await withTransaction(async tx=>{await websiteForUpdate(tx,websiteId);await expirePending(tx,websiteId);},getPool);
  const client=await getPool().connect();
  try{
    const [owner,rows]=await Promise.all([
      client.query<Record<string,unknown>>(`SELECT member.user_id customer_id,customer_user.display_name,customer_user.email,member.created_at assigned_at
        FROM public.website_memberships AS member JOIN public.users AS customer_user ON customer_user.id=member.user_id
        WHERE member.website_id=$1 AND member.role='owner'`,[websiteId]),
      client.query<Record<string,unknown>>(`SELECT id,email_normalized,invited_display_name,status,created_at,expires_at,accepted_at,accepted_by_user_id,
        CASE WHEN status='pending' AND expires_at<=clock_timestamp() THEN 'expired' ELSE status END effective_status
        FROM public.website_owner_invitations WHERE website_id=$1 ORDER BY created_at DESC,id DESC LIMIT 50`,[websiteId]),
    ]);
    const assigned=owner.rows[0];
    return {websiteId,assignment:assigned?{customerId:String(assigned.customer_id),displayName:String(assigned.display_name),email:String(assigned.email),assignedAt:new Date(assigned.assigned_at as Date|string).toISOString()}:null,invitations:rows.rows.map(mapInvitation)};
  }finally{client.release();}
}

export async function getWebsiteOwnerInvitationLink(websiteId:string,invitationId:string,origin:string,getPool:GetPool){
  return withTransaction(async tx=>{
    await websiteForUpdate(tx,websiteId);await expirePending(tx,websiteId);
    const result=await tx.query<{id:string;token_hash:string;token_ciphertext:Buffer|null;token_iv:Buffer|null;token_auth_tag:Buffer|null;expires_at:Date|string}>(`SELECT id,token_hash,token_ciphertext,token_iv,token_auth_tag,expires_at
      FROM public.website_owner_invitations WHERE id=$1 AND website_id=$2 AND status='pending' AND expires_at>transaction_timestamp() FOR UPDATE`,[invitationId,websiteId]);
    const row=result.rows[0];if(!row)throw new ApiError(404,"OWNER_INVITATION_LINK_UNAVAILABLE","This Owner invitation link is no longer available.");
    if(!row.token_ciphertext||!row.token_iv||!row.token_auth_tag)throw new ApiError(503,"OWNER_INVITATION_LINK_UNAVAILABLE","This invitation link cannot be recovered securely. Replace the invitation to issue a new link.");
    let token:string;
    try { token=decryptCustomerActivationToken(row.token_ciphertext,row.token_iv,row.token_auth_tag); }
    catch (cause) { throw new ApiError(503,"OWNER_INVITATION_LINK_UNAVAILABLE","This invitation link cannot be recovered securely. Replace the invitation to issue a new link.",{cause}); }
    const storedHash=Buffer.from(String(row.token_hash).trim(),"hex"),actualHash=createHash("sha256").update(token,"utf8").digest();
    if(storedHash.length!==actualHash.length||!timingSafeEqual(storedHash,actualHash))throw new ApiError(503,"OWNER_INVITATION_LINK_UNAVAILABLE","This invitation link cannot be recovered securely. Replace the invitation to issue a new link.");
    const url=new URL("/customer/owner-invitations",origin);url.hash=token;
    return {invitationId:String(row.id),invitationUrl:url.toString(),expiresAt:new Date(row.expires_at).toISOString()};
  },getPool);
}

export async function createWebsiteOwnerInvitation(websiteId:string,input:unknown,adminId:string,mailer:OwnerInvitationMailer,origin:string,getPool:GetPool){
  const data=CreateOwnerInvitationSchema.parse(input),email=normalizeEmailAddress(data.email);
  const created=await withTransaction(async tx=>{
    const website=await websiteForUpdate(tx,websiteId);if(website.status!=="active"||!website.accepting_invites)throw new ApiError(409,"WEBSITE_UNAVAILABLE_FOR_INVITATION","Only active, unexpired websites can receive an Owner invitation.");
    await assertUnassigned(tx,websiteId);await expirePending(tx,websiteId);
    const pending=await tx.query("SELECT id FROM public.website_owner_invitations WHERE website_id=$1 AND status='pending' FOR UPDATE",[websiteId]);
    if(pending.rows[0])throw new ApiError(409,"OWNER_INVITATION_ALREADY_PENDING","A primary Owner invitation is already pending for this website.");
    return insertInvitation(tx,websiteId,adminId,data.displayName,email).then(({row,token})=>({row:{...row,business_name:website.business_name,slug:website.slug},token}));
  },getPool);
  return deliver(created.row,created.token,mailer,origin);
}

export async function resendWebsiteOwnerInvitation(websiteId:string,invitationId:string,adminId:string,mailer:OwnerInvitationMailer,origin:string,getPool:GetPool){
  const created=await withTransaction(async tx=>{
    const website=await websiteForUpdate(tx,websiteId);if(website.status!=="active"||!website.accepting_invites)throw new ApiError(409,"WEBSITE_UNAVAILABLE_FOR_INVITATION","Only active, unexpired websites can receive an Owner invitation.");
    await assertUnassigned(tx,websiteId);await expirePending(tx,websiteId);
    const oldResult=await tx.query<{id:string;email_normalized:string;invited_display_name:string;status:string}>("SELECT id,email_normalized,invited_display_name,status FROM public.website_owner_invitations WHERE id=$1 AND website_id=$2 FOR UPDATE",[invitationId,websiteId]);
    const old=oldResult.rows[0];if(!old)throw new ApiError(404,"OWNER_INVITATION_NOT_FOUND","The Owner invitation was not found.");
    if(old.status==="accepted")throw new ApiError(409,"WEBSITE_ALREADY_ASSIGNED","This invitation has already been accepted.");
    if(old.status==="pending"){
      await tx.query("UPDATE public.website_owner_invitations SET status='revoked',revoked_by_admin_id=$2,revoked_at=clock_timestamp(),token_ciphertext=NULL,token_iv=NULL,token_auth_tag=NULL WHERE id=$1",[old.id,adminId]);
      await activity(tx,websiteId,adminId,"website.owner_invitation_resent","website_owner_invitation",old.id,{email:old.email_normalized});
    }
    const next=await insertInvitation(tx,websiteId,adminId,old.invited_display_name,old.email_normalized);
    await activity(tx,websiteId,adminId,"website.owner_invitation_resent","website_owner_invitation",String(next.row.id),{email:old.email_normalized,replacesInvitationId:old.id});
    return {row:{...next.row,business_name:website.business_name,slug:website.slug},token:next.token};
  },getPool);
  return deliver(created.row,created.token,mailer,origin);
}

export async function revokeWebsiteOwnerInvitation(websiteId:string,invitationId:string,adminId:string,getPool:GetPool){
  return withTransaction(async tx=>{
    await websiteForUpdate(tx,websiteId);await assertUnassigned(tx,websiteId);await expirePending(tx,websiteId);
    const result=await tx.query<{id:string;email_normalized:string;status:string}>("SELECT id,email_normalized,status FROM public.website_owner_invitations WHERE id=$1 AND website_id=$2 FOR UPDATE",[invitationId,websiteId]);
    const invitation=result.rows[0];if(!invitation)throw new ApiError(404,"OWNER_INVITATION_NOT_FOUND","The Owner invitation was not found.");
    if(invitation.status!=="pending")throw new ApiError(409,"OWNER_INVITATION_NOT_PENDING","Only a pending Owner invitation can be revoked.");
    await tx.query("UPDATE public.website_owner_invitations SET status='revoked',revoked_by_admin_id=$2,revoked_at=clock_timestamp(),token_ciphertext=NULL,token_iv=NULL,token_auth_tag=NULL WHERE id=$1",[invitationId,adminId]);
    await activity(tx,websiteId,adminId,"website.owner_invitation_revoked","website_owner_invitation",invitationId,{email:invitation.email_normalized});
    return {id:invitationId,status:"revoked" as const};
  },getPool);
}

export async function inspectWebsiteOwnerInvitation(input:unknown,getPool:GetPool){
  const {token}=InspectOwnerInvitationInputSchema.parse(input),tokenHash=hashToken(token);
  const inspected=await withTransaction(async tx=>{
    const lookup=await tx.query<{website_id:string}>("SELECT website_id FROM public.website_owner_invitations WHERE token_hash=$1",[tokenHash]);
    const websiteId=lookup.rows[0]?.website_id;if(!websiteId)return null;
    const website=await websiteForUpdate(tx,websiteId);
    const result=await tx.query<Record<string,unknown>>(`SELECT invite.id,invite.email_normalized,invite.invited_display_name,invite.expires_at,invite.status,
      (invite.expires_at>transaction_timestamp()) unexpired,site.status website_status,site.expires_at website_expires_at,COALESCE(draft.content->>'businessName',draft.content->'identity'->>'name') business_name,site.slug,
      EXISTS(SELECT 1 FROM public.users account WHERE lower(btrim(account.email))=invite.email_normalized AND account.platform_role='client' AND account.is_active) account_exists
      FROM public.website_owner_invitations invite JOIN public.websites site ON site.id=invite.website_id
      LEFT JOIN public.website_drafts draft ON draft.website_id=site.id WHERE invite.token_hash=$1 AND site.id=$2 FOR UPDATE OF invite`,[tokenHash,websiteId]);
    const row=result.rows[0];if(!row)return null;
    if(row.status==="pending"&&row.unexpired===false){await tx.query("UPDATE public.website_owner_invitations SET status='expired',expired_at=clock_timestamp(),token_ciphertext=NULL,token_iv=NULL,token_auth_tag=NULL WHERE id=$1",[row.id]);await activity(tx,websiteId,null,"website.owner_invitation_expired","website_owner_invitation",String(row.id));return null;}
    if(row.status!=="pending"||row.website_status!=="active"||(row.website_expires_at!==null&&new Date(row.website_expires_at as Date|string).getTime()<=Date.now()))return null;
    const owner=await tx.query("SELECT user_id FROM public.website_memberships WHERE website_id=$1 AND role='owner' FOR SHARE",[websiteId]);if(owner.rows[0])return null;
    return {email:String(row.email_normalized),displayName:String(row.invited_display_name),websiteName:String(row.business_name??row.slug),websiteSlug:String(row.slug),expiresAt:new Date(row.expires_at as Date|string).toISOString(),accountExists:Boolean(row.account_exists)};
  },getPool);
  if(!inspected)throw invalid();return inspected;
}

async function resolveInvitation(tx:DatabaseQueryExecutor,tokenHash:string){
  const lookup=await tx.query<{website_id:string}>("SELECT website_id FROM public.website_owner_invitations WHERE token_hash=$1",[tokenHash]);
  const websiteId=lookup.rows[0]?.website_id;if(!websiteId)throw invalid();
  const website=await websiteForUpdate(tx,websiteId);
  const found=await tx.query<InvitationRow>(`SELECT id,website_id,email_normalized,invited_display_name,token_hash,status,created_at,expires_at,accepted_at,accepted_by_user_id,
    expires_at>transaction_timestamp() unexpired FROM public.website_owner_invitations WHERE token_hash=$1 AND website_id=$2 FOR UPDATE`,[tokenHash,websiteId]);
  const invitation=found.rows[0];if(!invitation)throw invalid();
  if(invitation.status==="pending"&&!invitation.unexpired){
    await tx.query("UPDATE public.website_owner_invitations SET status='expired',expired_at=clock_timestamp(),token_ciphertext=NULL,token_iv=NULL,token_auth_tag=NULL WHERE id=$1",[invitation.id]);
    await activity(tx,websiteId,null,"website.owner_invitation_expired","website_owner_invitation",invitation.id);
    return {expired:true as const,website,invitation};
  }
  if(invitation.status!=="pending"||website.status!=="active"||!website.accepting_invites)throw invalid();
  await assertUnassigned(tx,websiteId);
  return {expired:false as const,website,invitation};
}

async function assignOwner(tx:DatabaseQueryExecutor,website:WebsiteRow,invitation:InvitationRow,userId:string,email:string){
  const membership=await tx.query("SELECT id FROM public.website_memberships WHERE website_id=$1 AND user_id=$2 FOR UPDATE",[website.id,userId]);
  if(membership.rows[0])throw new ApiError(409,"WEBSITE_MEMBERSHIP_EXISTS","This customer already has a membership for the website.");
  await tx.query("INSERT INTO public.website_memberships(id,website_id,user_id,role) VALUES($1,$2,$3,'owner')",[randomUUID(),website.id,userId]);
  const accepted=await tx.query("UPDATE public.website_owner_invitations SET status='accepted',accepted_by_user_id=$2,accepted_at=clock_timestamp(),token_ciphertext=NULL,token_iv=NULL,token_auth_tag=NULL WHERE id=$1 AND status='pending'",[invitation.id,userId]);
  if(!accepted.rowCount)throw invalid();
  await activity(tx,website.id,userId,"website.owner_invitation_accepted","website_owner_invitation",invitation.id,{email});
  await activity(tx,website.id,userId,"website.owner_assigned","website",website.id,{invitationId:invitation.id,email});
  await createCustomerNotificationOnce(tx,{userId,type:"account_activation",title:"Website ownership assigned",message:`You are now the owner of ${website.business_name??website.slug}.`,targetPath:`/customer/websites/${website.id}/settings`,sourceEventType:"website.owner_assigned",sourceEventId:invitation.id});
}

export async function acceptWebsiteOwnerInvitationForNewCustomer(input:unknown,getPool:GetPool){
  const data=AcceptNewOwnerInvitationInputSchema.parse(input),passwordHash=await hashAdminPassword(data.password),tokenHash=hashToken(data.token);
  const result=await withTransaction(async tx=>{
    const resolved=await resolveInvitation(tx,tokenHash);if(resolved.expired)return {expired:true as const};
    const {website,invitation}=resolved;
    const existing=await tx.query<{id:string}>("SELECT id FROM public.users WHERE lower(btrim(email))=$1 FOR UPDATE",[invitation.email_normalized]);
    if(existing.rows[0])return {accountExists:true as const};
    const inserted=await tx.query<{id:string;email:string;display_name:string;created_at:Date|string}>(`INSERT INTO public.users(id,email,password_hash,display_name,platform_role)
      VALUES($1,$2,$3,$4,'client') RETURNING id,email,display_name,created_at`,[randomUUID(),invitation.email_normalized,passwordHash,invitation.invited_display_name]);
    const customer=inserted.rows[0];if(!customer)throw new Error("The invited customer account was not created.");
    const lifecycle=await tx.query("UPDATE public.customer_lifecycles SET acquisition_type='admin_created',subscription_state='awaiting_payment',trial_state='none',trial_started_at=NULL,trial_expires_at=NULL,activation_state='activated',updated_at=clock_timestamp() WHERE customer_id=$1",[customer.id]);
    if(!lifecycle.rowCount)throw new ApiError(503,"CUSTOMER_LIFECYCLE_UNAVAILABLE","The customer's lifecycle could not be initialized.");
    const plan=await tx.query<{plan_key:string}>("SELECT plan_key FROM public.customer_plan_assignments WHERE user_id=$1",[customer.id]);
    if(plan.rows[0]?.plan_key!=="legacy_free")throw new ApiError(503,"CUSTOMER_PLAN_UNAVAILABLE","The default unpaid plan could not be assigned.");
    await tx.query("INSERT INTO public.customer_activation_audit_events(customer_id,admin_user_id,action) VALUES($1,NULL,'activated')",[customer.id]);
    await assignOwner(tx,website,invitation,customer.id,customer.email);
    return {customer:CustomerIdentitySchema.parse({id:customer.id,email:customer.email,displayName:customer.display_name,platformRole:"client",createdAt:new Date(customer.created_at).toISOString()}),websiteId:website.id,websiteName:website.business_name??website.slug};
  },getPool);
  if("expired" in result)throw invalid();
  if("accountExists" in result)throw new ApiError(409,"OWNER_INVITATION_ACCOUNT_EXISTS","An account already exists for this invitation. Sign in with that customer account to accept it.");
  return result;
}

export async function acceptWebsiteOwnerInvitationForExistingCustomer(token:string,userId:string,getPool:GetPool){
  const tokenHash=hashToken(token);
  const result=await withTransaction(async tx=>{
    const resolved=await resolveInvitation(tx,tokenHash);if(resolved.expired)return {expired:true as const};
    const {website,invitation}=resolved;
    const account=await tx.query<{id:string;email:string;platform_role:string;is_active:boolean}>("SELECT id,email,platform_role,is_active FROM public.users WHERE id=$1 FOR UPDATE",[userId]);
    const user=account.rows[0];if(!user||user.platform_role!=="client"||!user.is_active||normalizeEmailAddress(user.email)!==invitation.email_normalized)throw invalid();
    await assignOwner(tx,website,invitation,userId,user.email);
    return {websiteId:website.id,websiteName:website.business_name??website.slug};
  },getPool);
  if("expired" in result)throw invalid();
  return {...result,accepted:true as const};
}
