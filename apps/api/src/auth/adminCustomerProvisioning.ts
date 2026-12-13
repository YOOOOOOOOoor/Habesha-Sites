import { randomUUID, timingSafeEqual } from "node:crypto";
import { AdminCustomerCreateInputSchema, CustomerIdentitySchema,CustomerRegistrationInputSchema,CustomerPasswordResetCompleteSchema,normalizeEmailAddress } from "@habesha/contracts";
import type { ManagedDatabasePool } from "../database/pool.js";
import { withTransaction } from "../database/transaction.js";
import { createCustomerNotificationOnce } from "../customers/createCustomerNotification.js";
import { ApiError } from "../errors/apiError.js";
import { hashAdminPassword } from "./passwordHasher.js";
import { createHash, randomBytes } from "node:crypto";
import { decryptCustomerActivationToken, encryptCustomerActivationToken } from "./customerActivationTokenCrypto.js";
import { isTransactionalEmailConfigured, sendTransactionalEmail } from "./transactionalEmail.js";
import { CreateWebsiteInputSchema } from "@habesha/contracts";
import { createWebsite } from "../websites/websiteService.js";
import { assertCustomerWebsiteCreationAllowed, assertCustomerWebsiteEntitlement, markCustomerOnboardingComplete } from "../customers/customerService.js";
import { createLocalMediaStorage } from "../media/mediaStorage.js";
import type { WebsiteTemplateMediaOptions } from "../websites/websiteService.js";
import { env } from "../config/env.js";
import { resolve } from "node:path";

type GetPool=()=>Pick<ManagedDatabasePool,"connect">;
export async function createAdminCustomerAccount(input:unknown,adminId:string,getPool:GetPool){
  const data=CustomerRegistrationInputSchema.parse(input);
  const passwordHash=await hashAdminPassword(data.password);
  try{return await withTransaction(async tx=>{
    const admin=await tx.query("SELECT id FROM public.users WHERE id=$1 AND platform_role='admin' AND is_active FOR SHARE",[adminId]);
    if(!admin.rowCount)throw new ApiError(403,"ADMIN_ACCOUNT_REQUIRED","An active platform administrator is required.");
    const inserted=await tx.query<{id:string;email:string;display_name:string;created_at:Date|string}>(
      "INSERT INTO public.users(id,email,password_hash,display_name,platform_role) VALUES($1,$2,$3,$4,'client') RETURNING id,email,display_name,created_at",
      [randomUUID(),normalizeEmailAddress(data.email),passwordHash,data.displayName]);
    const customer=inserted.rows[0];
    if(!customer)throw new Error("Administrator customer account creation failed.");
    const lifecycle=await tx.query("UPDATE public.customer_lifecycles SET acquisition_type='admin_created',subscription_state='awaiting_payment',trial_state='none',updated_at=clock_timestamp() WHERE customer_id=$1",[customer.id]);
    if(!lifecycle.rowCount)throw new ApiError(503,"CUSTOMER_LIFECYCLE_UNAVAILABLE","The administrator-created account lifecycle could not be initialized.");
    return CustomerIdentitySchema.parse({id:customer.id,email:customer.email,displayName:customer.display_name,platformRole:"client",createdAt:new Date(customer.created_at).toISOString()});
  },getPool);}catch(error){if((error as {code?:string;constraint?:string})?.code==="23505"&&["users_email_key","users_email_normalized_unique_idx"].includes((error as {constraint?:string}).constraint??""))throw new ApiError(409,"EMAIL_ALREADY_REGISTERED","An account with this email address already exists.");throw error;}
}

export async function createAdminCustomerInvite(input:unknown,adminId:string,getPool:GetPool,baseUrl:string){
  const data=AdminCustomerCreateInputSchema.parse(input),customerId=randomUUID(),token=randomBytes(32).toString("base64url"),tokenHash=createHash("sha256").update(token).digest(), encryptedToken=encryptCustomerActivationToken(token);
  const passwordHash=await hashAdminPassword(randomBytes(48).toString("base64url"));
  try {
    const customer=await withTransaction(async tx=>{
      const admin=await tx.query("SELECT id FROM public.users WHERE id=$1 AND platform_role='admin' AND is_active FOR SHARE",[adminId]);
      if(!admin.rowCount)throw new ApiError(403,"ADMIN_ACCOUNT_REQUIRED","An active platform administrator is required.");
      const inserted=await tx.query<{id:string;email:string;display_name:string;created_at:Date|string}>("INSERT INTO public.users(id,email,password_hash,display_name,platform_role) VALUES($1,$2,$3,$4,'client') RETURNING id,email,display_name,created_at",[customerId,normalizeEmailAddress(data.email),passwordHash,data.displayName]);
      const row=inserted.rows[0]; if(!row)throw new Error("Customer account creation failed.");
      const lifecycle=await tx.query("UPDATE public.customer_lifecycles SET acquisition_type='admin_created',subscription_state='awaiting_payment',trial_state='none',activation_state='invited',updated_at=clock_timestamp() WHERE customer_id=$1",[customerId]);
      if(!lifecycle.rowCount)throw new ApiError(503,"CUSTOMER_LIFECYCLE_UNAVAILABLE","The customer lifecycle could not be initialized.");
      await tx.query("WITH issued AS (SELECT clock_timestamp() AS created_at) INSERT INTO public.customer_activation_tokens(customer_id,token_hash,expires_at,created_by_admin_id,token_ciphertext,token_iv,token_auth_tag,created_at) SELECT $1,$2,issued.created_at+interval '72 hours',$3,$4,$5,$6,issued.created_at FROM issued",[customerId,tokenHash,adminId,encryptedToken.ciphertext,encryptedToken.iv,encryptedToken.authTag]);
      await tx.query("INSERT INTO public.customer_activation_audit_events(customer_id,admin_user_id,action) VALUES($1,$2,'invited')",[customerId,adminId]);
      return CustomerIdentitySchema.parse({id:row.id,email:row.email,displayName:row.display_name,platformRole:"client",createdAt:new Date(row.created_at).toISOString()});
    },getPool);
    const invitationUrl=`${baseUrl.replace(/\/$/u,"")}/customer/activate#token=${token}`;
    let delivery:"email"|"manual"="manual";
    if(isTransactionalEmailConfigured()) { try { await sendTransactionalEmail({to:customer.email,subject:"Set up your Habesha Sites account",text:`Set your password within 72 hours: ${invitationUrl}`,html:`<p>Set your password within 72 hours.</p><p><a href="${invitationUrl}">Set password</a></p>`}); delivery="email"; } catch { /* Manual fallback keeps the invitation recoverable. */ } }
    return {customer,activation:{delivery,...(delivery==="manual"?{invitationUrl}:{})}};
  } catch(error) {
    const e=error as {code?:string;constraint?:string};
    if(e.code==="23505"&&["users_email_key","users_email_normalized_unique_idx"].includes(e.constraint??""))throw new ApiError(409,"EMAIL_ALREADY_REGISTERED","An account with this email address already exists.");
    throw error;
  }
}

export async function createAdminCustomerWithWebsite(input:unknown,adminId:string,getPool:GetPool,baseUrl:string,templateMedia:WebsiteTemplateMediaOptions={templateStorage:createLocalMediaStorage(resolve(env.MEDIA_STORAGE_DIR,"template-defaults")),websiteStorage:createLocalMediaStorage(env.MEDIA_STORAGE_DIR)}){
  const schema=CustomerIdentitySchema.pick({displayName:true,email:true}).extend({website:CreateWebsiteInputSchema});
  const data=schema.parse(input), customerId=randomUUID(), token=randomBytes(32).toString("base64url"), tokenHash=createHash("sha256").update(token).digest(), encryptedToken=encryptCustomerActivationToken(token);
  const passwordHash=await hashAdminPassword(randomBytes(48).toString("base64url"));
  try {
    const result=await withTransaction(async tx=>{
      const admin=await tx.query("SELECT id FROM public.users WHERE id=$1 AND platform_role='admin' AND is_active FOR SHARE",[adminId]);
      if(!admin.rowCount)throw new ApiError(403,"ADMIN_ACCOUNT_REQUIRED","An active platform administrator is required.");
      const inserted=await tx.query<{id:string;email:string;display_name:string;created_at:Date|string}>("INSERT INTO public.users(id,email,password_hash,display_name,platform_role) VALUES($1,$2,$3,$4,'client') RETURNING id,email,display_name,created_at",[customerId,normalizeEmailAddress(data.email),passwordHash,data.displayName]);
      const customer=inserted.rows[0]; if(!customer)throw new Error("Customer account creation failed.");
      const life=await tx.query("UPDATE public.customer_lifecycles SET acquisition_type='admin_created',subscription_state='awaiting_payment',trial_state='none',activation_state='invited',updated_at=clock_timestamp() WHERE customer_id=$1",[customerId]);
      if(!life.rowCount)throw new ApiError(503,"CUSTOMER_LIFECYCLE_UNAVAILABLE","The customer lifecycle could not be initialized.");
      const website=await createWebsite(data.website,adminId,getPool,customerId,async(executor,id)=>{
        const lc=await executor.query<{acquisition_type:string}>("SELECT acquisition_type FROM public.customer_lifecycles WHERE customer_id=$1 FOR SHARE",[id]);
        if(lc.rows[0]?.acquisition_type!=="admin_created")throw new ApiError(409,"ADMIN_CREATED_CUSTOMER_REQUIRED","The account is not an administrator-created customer.");
        await assertCustomerWebsiteCreationAllowed(executor,id);
        return assertCustomerWebsiteEntitlement(executor,id);
      },async(executor,id,websiteId)=>markCustomerOnboardingComplete(executor,id,websiteId),undefined,tx,templateMedia);
      await tx.query("WITH issued AS (SELECT clock_timestamp() AS created_at) INSERT INTO public.customer_activation_tokens(customer_id,token_hash,expires_at,created_by_admin_id,token_ciphertext,token_iv,token_auth_tag,created_at) SELECT $1,$2,issued.created_at+interval '72 hours',$3,$4,$5,$6,issued.created_at FROM issued",[customerId,tokenHash,adminId,encryptedToken.ciphertext,encryptedToken.iv,encryptedToken.authTag]);
      await tx.query("INSERT INTO public.customer_activation_audit_events(customer_id,admin_user_id,action) VALUES($1,$2,'invited')",[customerId,adminId]);
      await tx.query("INSERT INTO public.activity_events(id,website_id,actor_user_id,action_type,target_type,target_id,metadata) VALUES($1,$2,$3,'customer.admin_created','customer',$4,$5::jsonb)",[randomUUID(),website.id,adminId,customerId,JSON.stringify({email:customer.email})]);
      return {customer:CustomerIdentitySchema.parse({id:customerId,email:customer.email,displayName:customer.display_name,platformRole:"client",createdAt:new Date(customer.created_at).toISOString()}),website};
    },getPool);
    const invitationUrl=`${baseUrl.replace(/\/$/u,"")}/customer/activate#token=${token}`;
    let delivery:"email"|"manual"="manual";
    if(isTransactionalEmailConfigured()){try{await sendTransactionalEmail({to:result.customer.email,subject:"Set up your Habesha Sites account",text:`Set your password within 72 hours: ${invitationUrl}`,html:`<p>Set your Habesha Sites password within 72 hours.</p><p><a href="${invitationUrl}">Set password</a></p>`});delivery="email";}catch{/* Manual fallback keeps the invitation recoverable. */}}
    return {...result,activation:{delivery,...(delivery==="manual"?{invitationUrl}:{})}};
  }catch(error){const e=error as {code?:string;constraint?:string};if(e.code==="23505"&&["users_email_key","users_email_normalized_unique_idx"].includes(e.constraint??""))throw new ApiError(409,"EMAIL_ALREADY_REGISTERED","An account with this email address already exists.");throw error;}
}

export async function issueCustomerActivation(customerId:string,adminId:string,getPool:GetPool,baseUrl:string){
  const token=randomBytes(32).toString("base64url"), hash=createHash("sha256").update(token).digest(), encryptedToken=encryptCustomerActivationToken(token);
  await withTransaction(async tx=>{
    const customer=await tx.query<{email:string;acquisition_type:string;activation_state:string}>("SELECT u.email,l.acquisition_type,l.activation_state FROM public.users u JOIN public.customer_lifecycles l ON l.customer_id=u.id WHERE u.id=$1 FOR UPDATE OF u,l",[customerId]);
    const row=customer.rows[0]; if(!row||row.acquisition_type!=="admin_created")throw new ApiError(404,"CUSTOMER_NOT_FOUND","The administrator-created customer was not found.");
    if(row.activation_state==="activated")throw new ApiError(409,"CUSTOMER_ALREADY_ACTIVATED","This customer has already activated their account.");
    const admin=await tx.query("SELECT id FROM public.users WHERE id=$1 AND platform_role='admin' AND is_active FOR SHARE",[adminId]); if(!admin.rowCount)throw new ApiError(403,"ADMIN_ACCOUNT_REQUIRED","An active platform administrator is required.");
    const previous=await tx.query("SELECT 1 FROM public.customer_activation_tokens WHERE customer_id=$1 AND used_at IS NULL AND revoked_at IS NULL AND expires_at>transaction_timestamp()",[customerId]);
    await tx.query("UPDATE public.customer_activation_tokens SET revoked_at=clock_timestamp() WHERE customer_id=$1 AND used_at IS NULL AND revoked_at IS NULL",[customerId]);
    await tx.query("WITH issued AS (SELECT clock_timestamp() AS created_at) INSERT INTO public.customer_activation_tokens(customer_id,token_hash,expires_at,created_by_admin_id,token_ciphertext,token_iv,token_auth_tag,created_at) SELECT $1,$2,issued.created_at+interval '72 hours',$3,$4,$5,$6,issued.created_at FROM issued",[customerId,hash,adminId,encryptedToken.ciphertext,encryptedToken.iv,encryptedToken.authTag]);
    await tx.query("UPDATE public.customer_lifecycles SET activation_state='invited',updated_at=clock_timestamp() WHERE customer_id=$1",[customerId]);
    await tx.query("INSERT INTO public.customer_activation_audit_events(customer_id,admin_user_id,action) VALUES($1,$2,$3)",[customerId,adminId,previous.rowCount?"replaced":"invited"]);
  },getPool);
  const url=`${baseUrl.replace(/\/$/u,"")}/customer/activate#token=${token}`;
  let delivery:"email"|"manual"="manual";
  if(isTransactionalEmailConfigured()) { try { await sendTransactionalEmail({to:(await (async()=>{const c=await getPool().connect();try{return (await c.query<{email:string}>("SELECT email FROM public.users WHERE id=$1",[customerId])).rows[0]?.email??"";}finally{c.release();}})()),subject:"Set up your Habesha Sites account",text:`Set your password within 72 hours: ${url}`,html:`<p>Set your Habesha Sites password within 72 hours.</p><p><a href="${url}">Set password</a></p>`}); delivery="email"; } catch { /* retain manual invitation fallback */ } }
  return {delivery,...(delivery==="manual"?{invitationUrl:url}:{})};
}

export async function getCustomerActivationLink(customerId:string,getPool:GetPool,baseUrl:string){
  const client=await getPool().connect();
  try{
    const result=await client.query<{activation_state:string|null;expires_at:Date|string|null;token_hash:Buffer|null;token_ciphertext:Buffer|null;token_iv:Buffer|null;token_auth_tag:Buffer|null;used_at:Date|string|null;revoked_at:Date|string|null;is_expired:boolean}>(
      `SELECT lifecycle.activation_state,token.expires_at,token.token_hash,token.token_ciphertext,token.token_iv,token.token_auth_tag,token.used_at,token.revoked_at,token.expires_at<=clock_timestamp() AS is_expired
       FROM public.users customer LEFT JOIN public.customer_lifecycles lifecycle ON lifecycle.customer_id=customer.id
      LEFT JOIN LATERAL (SELECT expires_at,token_hash,token_ciphertext,token_iv,token_auth_tag,used_at,revoked_at FROM public.customer_activation_tokens WHERE customer_id=customer.id ORDER BY created_at DESC,id DESC LIMIT 1) token ON true
       WHERE customer.id=$1 AND customer.platform_role='client'`,[customerId]);
    const row=result.rows[0];
    if(!row)throw new ApiError(404,"CUSTOMER_NOT_FOUND","The customer was not found.");
    const expiresAt=row.expires_at?new Date(row.expires_at).toISOString():null;
    if(row.activation_state==="activated"||row.used_at)return {status:"used" as const,expiresAt,invitationUrl:null};
    if(!row.expires_at)return {status:"unavailable" as const,expiresAt:null,invitationUrl:null};
    if(row.revoked_at)return {status:"revoked" as const,expiresAt,invitationUrl:null};
    if(row.is_expired)return {status:"expired" as const,expiresAt,invitationUrl:null};
    if(!row.token_ciphertext||!row.token_iv||!row.token_auth_tag)return {status:"unavailable" as const,expiresAt,invitationUrl:null};
    let token:string;
    try{token=decryptCustomerActivationToken(row.token_ciphertext,row.token_iv,row.token_auth_tag);}
    catch(error){
      // A missing key surfaces as a clear 503; a link sealed with a different key cannot be recovered, so report it unavailable.
      if(error instanceof ApiError)throw error;
      return {status:"unavailable" as const,expiresAt,invitationUrl:null};
    }
    const recoveredHash=createHash("sha256").update(token).digest();
    if(!row.token_hash||row.token_hash.length!==recoveredHash.length||!timingSafeEqual(recoveredHash,row.token_hash))return {status:"unavailable" as const,expiresAt,invitationUrl:null};
    return {status:"active" as const,expiresAt,invitationUrl:`${baseUrl.replace(/\/$/u,"")}/customer/activate#token=${token}`};
  }finally{client.release();}
}

export async function activateAdminCustomer(input:unknown,getPool:GetPool){
  const {token,password}=CustomerPasswordResetCompleteSchema.parse(input), hash=createHash("sha256").update(token).digest(), passwordHash=await hashAdminPassword(password);
  return withTransaction(async tx=>{
    const found=await tx.query<{customer_id:string}>("SELECT customer_id FROM public.customer_activation_tokens WHERE token_hash=$1 AND used_at IS NULL AND revoked_at IS NULL AND expires_at>transaction_timestamp() FOR UPDATE",[hash]);
    const id=found.rows[0]?.customer_id; if(!id)return false;
    await tx.query("UPDATE public.users SET password_hash=$2,updated_at=clock_timestamp() WHERE id=$1 AND platform_role='client' AND is_active=true",[id,passwordHash]);
    await tx.query("UPDATE public.customer_activation_tokens SET used_at=clock_timestamp() WHERE customer_id=$1 AND used_at IS NULL",[id]);
    await tx.query("UPDATE public.customer_lifecycles SET activation_state='activated',updated_at=clock_timestamp() WHERE customer_id=$1",[id]);
    await tx.query("INSERT INTO public.customer_activation_audit_events(customer_id,admin_user_id,action) VALUES($1,NULL,'activated')",[id]);
    await createCustomerNotificationOnce(tx,{userId:id,type:"account_activation",title:"Account activated",message:"Your Habesha Sites account is ready. Sign in to continue.",targetPath:"/customer/login",sourceEventType:"customer.account_activated",sourceEventId:id});
    await tx.query("UPDATE public.customer_activation_tokens SET revoked_at=clock_timestamp() WHERE customer_id=$1 AND used_at IS NULL",[id]);
    return true;
  },getPool);
}
