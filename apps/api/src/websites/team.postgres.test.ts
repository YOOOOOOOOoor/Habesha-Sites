import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { test } from "node:test";
import { Pool } from "pg";
import { env } from "../config/env.js";
import { createIsolatedPostgresTestPool, isolatedPostgresTestPoolConfig } from "../auth/postgresTestTarget.js";
import { acceptWebsiteInvitation, createWebsiteInvitation, listWebsiteInvitations, listWebsiteTeam, removeWebsiteMember, revokeWebsiteInvitation } from "./teamService.js";
import type { TeamInvitationMailer } from "./teamInvitationMailer.js";

const targetIsApproved = isolatedPostgresTestPoolConfig(env.DATABASE_URL, env.DATABASE_TARGET_CLASS) !== undefined;

test("PostgreSQL concurrent acceptance creates one team membership and consumes the invitation once", {
  skip: !targetIsApproved ? "requires the explicitly classified isolated PostgreSQL test target" : false,
}, async () => {
  const pool = createIsolatedPostgresTestPool(env.DATABASE_URL, env.DATABASE_TARGET_CLASS, (config) => new Pool(config));
  if (!pool) throw new Error("The configured PostgreSQL target is not the approved isolated test database.");
  const ownerId = randomUUID(), memberId = randomUUID(), websiteId = randomUUID(), invitationId = randomUUID();
  const suffix = randomUUID().replaceAll("-", "");
  const token = Buffer.from(randomUUID() + randomUUID()).toString("base64url").slice(0, 43);
  const tokenHash = createHash("sha256").update(token).digest("hex");
  const client = await pool.connect();
  let fixtureCreated = false;
  try {
    const migration = await client.query<{ installed: string | null }>("SELECT to_regclass('public.website_team_invitations')::text AS installed");
    assert.ok(migration.rows[0]?.installed, "migration 0020 must be applied to the isolated PostgreSQL test target");
    await client.query("BEGIN");
    await client.query(
      `INSERT INTO public.users(id,email,password_hash,display_name,platform_role,is_active)
       VALUES($1,$2,'integration-test-only','Team Owner','client',true),($3,$4,'integration-test-only','Team Member','client',true)`,
      [ownerId, `team-owner-${suffix}@example.test`, memberId, `team-member-${suffix}@example.test`],
    );
    await client.query("INSERT INTO public.websites(id,slug,status,created_by_user_id) VALUES($1,$2,'active',$3)", [websiteId, `team-${suffix.slice(0, 20)}`, ownerId]);
    await client.query("INSERT INTO public.website_memberships(id,website_id,user_id,role) VALUES($1,$2,$3,'owner')", [randomUUID(), websiteId, ownerId]);
    await client.query(
      `INSERT INTO public.website_team_invitations(id,website_id,email_normalized,invited_role,token_hash,created_by_user_id,invited_user_id,expires_at)
       VALUES($1,$2,$3,'editor',$4,$5,$6,clock_timestamp()+interval '1 day')`,
      [invitationId, websiteId, `team-member-${suffix}@example.test`, tokenHash, ownerId, memberId],
    );
    await client.query("COMMIT");
    fixtureCreated = true;

    const attempts = await Promise.allSettled([
      acceptWebsiteInvitation(token, memberId, () => pool),
      acceptWebsiteInvitation(token, memberId, () => pool),
    ]);
    assert.equal(attempts.filter((attempt) => attempt.status === "fulfilled").length, 1);
    assert.equal(attempts.filter((attempt) => attempt.status === "rejected").length, 1);

    const membership = await client.query<{ count: number }>("SELECT count(*)::int AS count FROM public.website_memberships WHERE website_id=$1 AND user_id=$2 AND role='editor'", [websiteId, memberId]);
    const invitation = await client.query<{ status: string; accepted_by_user_id: string }>("SELECT status,accepted_by_user_id FROM public.website_team_invitations WHERE id=$1", [invitationId]);
    assert.equal(membership.rows[0]?.count, 1);
    assert.equal(invitation.rows[0]?.status, "accepted");
    assert.equal(invitation.rows[0]?.accepted_by_user_id, memberId);
  } finally {
    if (fixtureCreated) {
      await client.query("BEGIN").catch(() => undefined);
      await client.query("DELETE FROM public.activity_events WHERE website_id=$1", [websiteId]).catch(() => undefined);
      await client.query("DELETE FROM public.customer_notifications WHERE user_id=ANY($1::uuid[])", [[ownerId, memberId]]).catch(() => undefined);
      await client.query("DELETE FROM public.website_team_invitations WHERE id=$1", [invitationId]).catch(() => undefined);
      await client.query("DELETE FROM public.website_memberships WHERE website_id=$1", [websiteId]).catch(() => undefined);
      await client.query("DELETE FROM public.websites WHERE id=$1", [websiteId]).catch(() => undefined);
      await client.query("DELETE FROM public.customer_plan_assignments WHERE user_id=ANY($1::uuid[])", [[ownerId, memberId]]).catch(() => undefined);
      await client.query("DELETE FROM public.users WHERE id=ANY($1::uuid[])", [[ownerId, memberId]]).catch(() => undefined);
      await client.query("COMMIT").catch(() => client.query("ROLLBACK").catch(() => undefined));
    } else await client.query("ROLLBACK").catch(() => undefined);
    client.release();
    await pool.end();
  }
});


test("PostgreSQL team lifecycle lists accepted members and scopes capacity and invitations by website", {
  skip: !targetIsApproved ? "requires the explicitly classified isolated PostgreSQL test target" : false,
}, async () => {
  const pool = createIsolatedPostgresTestPool(env.DATABASE_URL, env.DATABASE_TARGET_CLASS, (config) => new Pool(config));
  if (!pool) throw new Error("The configured PostgreSQL target is not the approved isolated test database.");
  const ownerId=randomUUID(),memberId=randomUUID(),otherMemberId=randomUUID(),websiteId=randomUUID(),otherWebsiteId=randomUUID();
  const suffix=randomUUID().replaceAll("-","");
  const ownerEmail=`lifecycle-owner-${suffix}@example.test`,memberEmail=`lifecycle-member-${suffix}@example.test`,otherEmail=`lifecycle-other-${suffix}@example.test`;
  const client=await pool.connect(); let fixtureCreated=false;
  const mailer:TeamInvitationMailer={configured:false,async sendInvitation(){throw new Error("not configured");}};
  try{
    const migration=await client.query<{installed:string|null}>("SELECT to_regclass('public.website_team_invitations')::text AS installed");
    assert.ok(migration.rows[0]?.installed,"migration 0020 must be applied to the isolated PostgreSQL test target");
    await client.query("BEGIN");
    await client.query(`INSERT INTO public.users(id,email,password_hash,display_name,platform_role,is_active)
      VALUES($1,$2,'integration-test-only','Lifecycle Owner','client',true),($3,$4,'integration-test-only','Lifecycle Member','client',true),($5,$6,'integration-test-only','Other Member','client',true)`,[ownerId,ownerEmail,memberId,memberEmail,otherMemberId,otherEmail]);
    await client.query("INSERT INTO public.websites(id,slug,status,created_by_user_id) VALUES($1,$2,'active',$3),($4,$5,'active',$3)",[websiteId,`life-${suffix.slice(0,18)}`,ownerId,otherWebsiteId,`other-${suffix.slice(0,18)}`]);
    await client.query("INSERT INTO public.website_memberships(id,website_id,user_id,role) VALUES($1,$2,$3,'owner'),($4,$5,$6,'owner'),($7,$5,$8,'viewer')",[randomUUID(),websiteId,ownerId,randomUUID(),otherWebsiteId,ownerId,randomUUID(),otherMemberId]);
    await client.query("COMMIT");fixtureCreated=true;

    const created=await createWebsiteInvitation({websiteId,email:memberEmail,role:"editor"},ownerId,mailer,"https://habesha.test",()=>pool);
    const token=new URL(created.invitationUrl).hash.slice(1);
    assert.equal(created.invitation.email,memberEmail);
    const before=await listWebsiteTeam(websiteId,ownerId,"client",()=>pool);
    assert.equal(before.capacity.pendingInvitations,1);assert.equal(before.capacity.used,1);
    assert.equal(before.members.some((member)=>member.userId===memberId),false);
    const accepted=await acceptWebsiteInvitation(token,memberId,()=>pool);
    assert.equal(accepted.websiteId,websiteId);
    const after=await listWebsiteTeam(websiteId,ownerId,"client",()=>pool);
    assert.equal(after.members.some((member)=>member.userId===memberId&&member.role==="editor"),true);
    assert.equal(after.capacity.members,1);assert.equal(after.capacity.used,1);assert.equal(after.capacity.pendingInvitations,0);
    const invitations=await listWebsiteInvitations(websiteId,ownerId,()=>pool);
    assert.equal(invitations.invitations.some((invitation)=>invitation.email===memberEmail&&invitation.status==="pending"),false);
    const membership=await client.query<{website_id:string}>("SELECT website_id FROM public.website_memberships WHERE user_id=$1 AND role='editor'",[memberId]);
    assert.equal(membership.rows[0]?.website_id,websiteId);
    const otherTeam=await listWebsiteTeam(otherWebsiteId,ownerId,"client",()=>pool);
    assert.equal(otherTeam.websiteId,otherWebsiteId);assert.equal(otherTeam.members.some((member)=>member.userId===memberId),false);
    assert.equal((await listWebsiteInvitations(otherWebsiteId,ownerId,()=>pool)).invitations.length,0);

    await removeWebsiteMember(websiteId,memberId,ownerId,()=>pool);
    const removed=await listWebsiteTeam(websiteId,ownerId,"client",()=>pool);
    assert.equal(removed.members.some((member)=>member.userId===memberId),false);assert.equal(removed.capacity.members,0);assert.equal(removed.capacity.used,0);
    const revokedInvite=await createWebsiteInvitation({websiteId,email:otherEmail,role:"viewer"},ownerId,mailer,"https://habesha.test",()=>pool);
    await revokeWebsiteInvitation(websiteId,revokedInvite.invitation.id,ownerId,()=>pool);
    assert.equal((await listWebsiteInvitations(websiteId,ownerId,()=>pool)).invitations.some((invitation)=>invitation.email===otherEmail&&invitation.status==="pending"),false);
  }finally{
    if(fixtureCreated){
      await client.query("BEGIN").catch(()=>undefined);
      await client.query("DELETE FROM public.activity_events WHERE website_id=ANY($1::uuid[])",[[websiteId,otherWebsiteId]]).catch(()=>undefined);
      await client.query("DELETE FROM public.customer_notifications WHERE user_id=ANY($1::uuid[])",[[ownerId,memberId,otherMemberId]]).catch(()=>undefined);
      await client.query("DELETE FROM public.website_team_invitations WHERE website_id=ANY($1::uuid[])",[[websiteId,otherWebsiteId]]).catch(()=>undefined);
      await client.query("DELETE FROM public.website_memberships WHERE website_id=ANY($1::uuid[])",[[websiteId,otherWebsiteId]]).catch(()=>undefined);
      await client.query("DELETE FROM public.websites WHERE id=ANY($1::uuid[])",[[websiteId,otherWebsiteId]]).catch(()=>undefined);
      await client.query("DELETE FROM public.customer_plan_assignments WHERE user_id=ANY($1::uuid[])",[[ownerId,memberId,otherMemberId]]).catch(()=>undefined);
      await client.query("DELETE FROM public.users WHERE id=ANY($1::uuid[])",[[ownerId,memberId,otherMemberId]]).catch(()=>undefined);
      await client.query("COMMIT").catch(()=>client.query("ROLLBACK").catch(()=>undefined));
    }else await client.query("ROLLBACK").catch(()=>undefined);
    client.release();await pool.end();
  }
});
