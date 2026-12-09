import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { Pool } from "pg";
import { env } from "../config/env.js";
import { createIsolatedPostgresTestPool, isolatedPostgresTestPoolConfig } from "../auth/postgresTestTarget.js";
import { createSupportConversation, replySupport } from "./engagementService.js";

const safeTarget=isolatedPostgresTestPoolConfig(env.DATABASE_URL,env.DATABASE_TARGET_CLASS)!==undefined;
test("isolated PostgreSQL enforces support constraints and serializes concurrent idempotent replies",{skip:!safeTarget?"requires the explicitly classified isolated PostgreSQL test target":false},async context=>{
 const pool=createIsolatedPostgresTestPool(env.DATABASE_URL,env.DATABASE_TARGET_CLASS,config=>new Pool(config));
 if(!pool)throw new Error("The configured PostgreSQL test target is not the approved isolated target.");
 const customerId=randomUUID(),adminId=randomUUID(),conversationIds:string[]=[];let setup=false;
 try{
  let migrated=false;
  try{const migration=await pool.query("SELECT 1 FROM public.schema_migrations WHERE version = '0022'");migrated=Boolean(migration.rowCount);}catch{}
  if(!migrated){context.skip("engagement migrations are not applied to the isolated PostgreSQL test target");return;}
  await pool.query("INSERT INTO public.users(id,email,password_hash,display_name,platform_role) VALUES($1,$2,'test','Support Customer','client'),($3,$4,'test','Support Admin','admin')",[customerId,`${customerId}@example.test`,adminId,`${adminId}@example.test`]);
  setup=true;
  const getPool=()=>pool;
  const created=await createSupportConversation(customerId,{category:"account",subject:"Concurrency check",body:"Initial support message."},getPool);conversationIds.push(created.id);
  const key=randomUUID();
  await Promise.all([
   replySupport(customerId,false,created.id,"Retryable reply",key,getPool),
   replySupport(customerId,false,created.id,"Retryable reply",key,getPool),
  ]);
  const count=await pool.query<{count:number}>("SELECT count(*)::int count FROM public.support_messages WHERE conversation_id=$1 AND idempotency_key=$2",[created.id,key]);
  assert.equal(count.rows[0]?.count,1,"a repeated idempotency key creates one persisted message");
  const twoKeys=[randomUUID(),randomUUID()];
  await Promise.all(twoKeys.map((idempotencyKey,index)=>replySupport(customerId,false,created.id,`Concurrent ${index}`,idempotencyKey,getPool)));
  const messages=await pool.query<{body:string}>("SELECT body FROM public.support_messages WHERE conversation_id=$1 ORDER BY created_at,id",[created.id]);
  assert.equal(messages.rowCount,4,"initial message, one idempotent retry, and both distinct replies persist");
  assert.equal(messages.rows[0]?.body,"Initial support message.");
  const status=await pool.query<{status:string}>("SELECT status FROM public.support_conversations WHERE id=$1",[created.id]);
  assert.equal(status.rows[0]?.status,"in_progress");
  await assert.rejects(pool.query("INSERT INTO public.support_messages(conversation_id,sender_user_id,sender_type,body) VALUES($1,$2,'visitor','forged')",[created.id,customerId]));
 }finally{
  if(setup){if(conversationIds.length)await pool.query("DELETE FROM public.support_messages WHERE conversation_id=ANY($1::uuid[])",[conversationIds]);
   if(conversationIds.length)await pool.query("DELETE FROM public.support_conversations WHERE id=ANY($1::uuid[])",[conversationIds]);
   await pool.query("DELETE FROM public.users WHERE id=ANY($1::uuid[])",[[customerId,adminId]]);}
  await pool.end();
 }
});
