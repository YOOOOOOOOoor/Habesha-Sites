import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const migration=new URL("../migrations/0020_team_invitations_and_customer_notifications.sql",import.meta.url);

test("team migration stores only hashed invitation tokens and constrains lifecycle and capacity reservations",async()=>{
  const sql=await readFile(migration,"utf8");
  assert.match(sql,/CREATE TABLE public\.website_team_invitations/u);
  assert.match(sql,/token_hash char\(64\) NOT NULL UNIQUE CHECK \(token_hash ~ '\^\[0-9a-f\]\{64\}\$'\)/u);
  assert.match(sql,/invited_role text NOT NULL CHECK \(invited_role IN \('editor','viewer'\)\)/u);
  assert.match(sql,/status IN \('pending','accepted','expired','revoked'\)/u);
  assert.match(sql,/website_team_invitation_one_pending_email[\s\S]*?WHERE status='pending'/u);
  assert.match(sql,/CREATE TABLE public\.customer_notifications/u);
  assert.match(sql,/customer_notifications_user_unread_idx/u);
  assert.doesNotMatch(sql,/\bDROP\s+(TABLE|COLUMN|DATABASE)/iu);
});
