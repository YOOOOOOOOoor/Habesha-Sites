import assert from "node:assert/strict";
import test from "node:test";
import { CreateTeamInvitationSchema, CustomerNotificationListQuerySchema, TeamInvitationAcceptanceInputSchema, TeamInvitationSchema, UpdateTeamMemberRoleSchema } from "../src/team.js";

test("team invitations permit only Editor and Viewer roles and require normalized email input",()=>{
  assert.equal(CreateTeamInvitationSchema.safeParse({email:"member@example.test",role:"editor"}).success,true);
  assert.equal(CreateTeamInvitationSchema.safeParse({email:"member@example.test",role:"viewer"}).success,true);
  assert.equal(CreateTeamInvitationSchema.safeParse({email:"member@example.test",role:"owner"}).success,false);
  assert.equal(CreateTeamInvitationSchema.safeParse({email:"not-an-email",role:"viewer"}).success,false);
});

test("team role updates cannot grant Owner and acceptance accepts only random-token shape",()=>{
  assert.equal(UpdateTeamMemberRoleSchema.safeParse({role:"viewer"}).success,true);
  assert.equal(UpdateTeamMemberRoleSchema.safeParse({role:"owner"}).success,false);
  assert.equal(TeamInvitationAcceptanceInputSchema.safeParse({token:"A".repeat(43)}).success,true);
  assert.equal(TeamInvitationAcceptanceInputSchema.safeParse({token:"short"}).success,false);
});

test("invitation response contract exposes lifecycle data without token hashes",()=>{
  const result=TeamInvitationSchema.safeParse({id:"00000000-0000-4000-8000-000000000001",email:"member@example.test",role:"editor",status:"pending",createdAt:new Date().toISOString(),expiresAt:new Date(Date.now()+86400000).toISOString(),acceptedAt:null,invitedUserId:null});
  assert.equal(result.success,true);
  assert.equal(TeamInvitationSchema.safeParse({id:"00000000-0000-4000-8000-000000000001",email:"member@example.test",role:"editor",status:"pending",createdAt:new Date().toISOString(),expiresAt:new Date(Date.now()+86400000).toISOString(),acceptedAt:null,invitedUserId:null,tokenHash:"secret"}).success,false);
});

test("customer notification listing uses bounded shared pagination parameters",()=>{
  assert.deepEqual(CustomerNotificationListQuerySchema.parse({}),{limit:20,offset:0});
  assert.deepEqual(CustomerNotificationListQuerySchema.parse({limit:"50",offset:"100"}),{limit:50,offset:100});
  assert.equal(CustomerNotificationListQuerySchema.safeParse({limit:101,offset:0}).success,false);
  assert.equal(CustomerNotificationListQuerySchema.safeParse({limit:20,offset:100001}).success,false);
});
