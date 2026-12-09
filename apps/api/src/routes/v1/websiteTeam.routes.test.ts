import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import test from "node:test";
import type { DatabaseClient, ManagedDatabasePool } from "../../database/pool.js";
import type { QueryResult } from "pg";
import { env } from "../../config/env.js";
import { createApp } from "../../app.js";

const secret=Buffer.alloc(32,44).toString("base64url"),secretHash=createHash("sha256").update(secret).digest("hex");
const customerId="00000000-0000-4000-8000-000000000001",websiteId="00000000-0000-4000-8000-000000000002";
async function withServer(pool?:ManagedDatabasePool,operation?:(url:string)=>Promise<void>){
  const server=createServer(createApp({databasePoolProvider:()=>{if(!pool)throw new Error("Unauthenticated request must not query PostgreSQL.");return pool;}}));server.listen(0,"127.0.0.1");await once(server,"listening");const address=server.address();assert.ok(address&&typeof address!=="string");try{await operation!(`http://127.0.0.1:${address.port}`);}finally{server.close();await once(server,"close");}
}

test("unauthenticated callers cannot reach website team endpoints",async()=>withServer(undefined,async(url)=>{const response=await fetch(`${url}/api/v1/websites/${websiteId}/team/invitations`,{method:"POST",headers:{origin:env.CORS_ORIGIN,"content-type":"application/json"},body:JSON.stringify({email:"member@example.test",role:"editor"})});assert.equal(response.status,401);}));

test("Editor and Viewer membership cannot access Owner-only team details",async()=>{
  const client:DatabaseClient={async query<Row extends Record<string,unknown>=Record<string,unknown>>(sql:string){
    if(sql.startsWith("WITH touched AS"))return{rows:[{id:"session-id",secret_hash:secretHash,expires_at:new Date(Date.now()+60000),user_id:customerId,email:"editor@example.test",display_name:"Editor",platform_role:"client",created_at:new Date(),last_seen_at:new Date(),account_created_at:new Date()}],rowCount:1} as unknown as QueryResult<Row>;
    if(sql.includes("SELECT membership.role, owner.user_id AS owner_id FROM public.website_memberships"))return{rows:[{role:"viewer",owner_id:"00000000-0000-4000-8000-000000000003"}],rowCount:1} as unknown as QueryResult<Row>;
    throw new Error(`Unexpected query: ${sql}`);
  },release(){}};
  const pool:ManagedDatabasePool={async connect(){return client;},async end(){}};
  await withServer(pool,async(url)=>{const response=await fetch(`${url}/api/v1/websites/${websiteId}/team`,{headers:{cookie:`habesha_session=${secret}`}});assert.equal(response.status,404);assert.equal((await response.json() as {code:string}).code,"WEBSITE_NOT_FOUND");});
});
