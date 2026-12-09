import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("support migration adds priority capability and private ordered conversation messages",async()=>{
 const sql=await readFile(new URL("../migrations/0021_support_conversations.sql",import.meta.url),"utf8");
 assert.match(sql,/INSERT INTO public\.customer_plan_entitlements[\s\S]*?'priority_support',[\s\S]*?'false'/u);
 assert.match(sql,/customer_user_id uuid NOT NULL REFERENCES public\.users/u);
 assert.match(sql,/sender_type text NOT NULL CHECK \(sender_type IN \('customer','admin'\)\)/u);
 assert.match(sql,/support_messages_history_idx[\s\S]*?created_at, id/u);
 assert.match(sql,/support_messages_conversation_idempotency_unique/u);
 assert.doesNotMatch(sql,/\bDROP\s+(TABLE|COLUMN|DATABASE)/iu);
});
test("analytics and review migration scopes records and indexes approved visible reviews",async()=>{
 const sql=await readFile(new URL("../migrations/0022_analytics_and_reviews.sql",import.meta.url),"utf8");
 assert.match(sql,/visitor_hash char\(64\)/u);assert.match(sql,/session_hash char\(64\)/u);
 assert.doesNotMatch(sql,/\b(ip_address|user_agent)\b/iu);
 assert.match(sql,/rating BETWEEN 1 AND 5/u);assert.match(sql,/website_reviews_public_idx[\s\S]*?status = 'approved' AND visible = true/u);
 assert.doesNotMatch(sql,/\bDROP\s+(TABLE|COLUMN|DATABASE)/iu);
});
