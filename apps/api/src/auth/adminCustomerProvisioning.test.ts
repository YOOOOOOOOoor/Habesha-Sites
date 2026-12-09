import assert from "node:assert/strict";
import {test} from "node:test";
import type {QueryResult} from "pg";
import type {DatabaseClient,ManagedDatabasePool} from "../database/pool.js";
import {verifyAdminPassword} from "./passwordHasher.js";
import {createAdminCustomerAccount,createAdminCustomerInvite} from "./adminCustomerProvisioning.js";

test("administrator-created customer credentials are hashed and lifecycle starts unpaid",async()=>{
  const adminId="00000000-0000-4000-8000-000000000002",customerId="00000000-0000-4000-8000-000000000001";const statements:string[]=[];const plain="an initial password chosen by administrator";let savedHash="";
  const client:DatabaseClient={async query<Row extends Record<string,unknown>=Record<string,unknown>>(sql:string,values?:unknown[]){statements.push(sql);if(sql.includes("SELECT id FROM public.users"))return{rows:[{id:adminId}],rowCount:1} as unknown as QueryResult<Row>;if(sql.startsWith("INSERT INTO public.users")){savedHash=String(values?.[2]);return{rows:[{id:customerId,email:"customer@example.test",display_name:"Customer",created_at:new Date("2026-11-16T00:00:00Z")}],rowCount:1} as unknown as QueryResult<Row>;}if(sql.startsWith("UPDATE public.customer_lifecycles"))return{rows:[{customer_id:customerId}],rowCount:1} as unknown as QueryResult<Row>;return{rows:[],rowCount:0} as unknown as QueryResult<Row>},release(){}};
  const pool={async connect(){return client},async end(){}} as ManagedDatabasePool;
  const result=await createAdminCustomerAccount({displayName:"Customer",email:" Customer@Example.Test ",password:plain},adminId,()=>pool);
  assert.equal(result.email,"customer@example.test");assert.equal("password" in result,false);
  assert.notEqual(savedHash,plain);assert.equal(await verifyAdminPassword(plain,savedHash),true);
  assert.ok(statements.some(sql=>sql.includes("acquisition_type='admin_created'")));
  assert.ok(statements.some(sql=>sql.includes("subscription_state='awaiting_payment'")));
});

test("admin customer invitation creates only an invited unpaid account without trial, website, or paid records",async()=>{
  const adminId="00000000-0000-4000-8000-000000000002",customerId="00000000-0000-4000-8000-000000000001";const statements:string[]=[];
  const client:DatabaseClient={async query<Row extends Record<string,unknown>=Record<string,unknown>>(sql:string){statements.push(sql);if(sql.includes("SELECT id FROM public.users"))return{rows:[{id:adminId}],rowCount:1} as unknown as QueryResult<Row>;if(sql.startsWith("INSERT INTO public.users"))return{rows:[{id:customerId,email:"new@example.test",display_name:"New Customer",created_at:new Date("2026-11-26T00:00:00Z")}],rowCount:1} as unknown as QueryResult<Row>;if(sql.startsWith("UPDATE public.customer_lifecycles"))return{rows:[{customer_id:customerId}],rowCount:1} as unknown as QueryResult<Row>;return{rows:[],rowCount:1} as unknown as QueryResult<Row>},release(){}};
  const pool={async connect(){return client},async end(){}} as ManagedDatabasePool;
  const result=await createAdminCustomerInvite({displayName:"New Customer",email:"New@Example.Test"},adminId,()=>pool,"https://example.test");
  assert.equal(result.customer.email,"new@example.test");assert.equal(result.activation.delivery,"manual");assert.match(result.activation.invitationUrl??"",/^https:\/\/example\.test\/customer\/activate#token=/u);
  const lifecycle=statements.find(sql=>sql.startsWith("UPDATE public.customer_lifecycles"))??"";
  assert.match(lifecycle,/acquisition_type='admin_created'/u);assert.match(lifecycle,/subscription_state='awaiting_payment'/u);assert.match(lifecycle,/trial_state='none'/u);assert.match(lifecycle,/activation_state='invited'/u);
  assert.ok(statements.some(sql=>sql.includes("INSERT INTO public.customer_activation_tokens")));assert.ok(statements.some(sql=>sql.includes("INSERT INTO public.customer_activation_audit_events")));
  assert.equal(statements.some(sql=>/customer_plan_assignments|customer_subscriptions|INSERT INTO public.websites|trial_audit_events/iu.test(sql)),false);
});

test("customer creation input rejects invalid email and name",async()=>{
  const pool={async connect(){throw new Error("Invalid input must not reach the database.")},async end(){}} as ManagedDatabasePool;
  await assert.rejects(createAdminCustomerInvite({displayName:" ",email:"bad"},"00000000-0000-4000-8000-000000000002",()=>pool,"https://example.test"));
});

test("customer creation maps the normalized email unique constraint to a conflict",async()=>{
  const adminId="00000000-0000-4000-8000-000000000002";
  const client:DatabaseClient={async query<Row extends Record<string,unknown>=Record<string,unknown>>(sql:string){if(sql.includes("SELECT id FROM public.users"))return{rows:[{id:adminId}],rowCount:1} as unknown as QueryResult<Row>;if(sql.startsWith("INSERT INTO public.users"))throw Object.assign(new Error("duplicate"),{code:"23505",constraint:"users_email_normalized_unique_idx"});return{rows:[],rowCount:1} as unknown as QueryResult<Row>},release(){}};
  const pool={async connect(){return client},async end(){}} as ManagedDatabasePool;
  await assert.rejects(createAdminCustomerInvite({displayName:"Customer",email:"customer@example.test"},adminId,()=>pool,"https://example.test"),error=>error instanceof Error&&error.message==="An account with this email address already exists.");
});
