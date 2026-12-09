import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { Pool } from "pg";
import { env } from "../config/env.js";
import { createIsolatedPostgresTestPool, isolatedPostgresTestPoolConfig } from "../auth/postgresTestTarget.js";
import { listWebsiteOwnerInvitationState } from "./ownerInvitationService.js";

const targetIsApproved = isolatedPostgresTestPoolConfig(env.DATABASE_URL, env.DATABASE_TARGET_CLASS) !== undefined;

test("PostgreSQL executes the admin Owner section query against the isolated test schema", {
  skip: !targetIsApproved ? "requires the explicitly classified isolated PostgreSQL test target" : false,
}, async () => {
  const pool = createIsolatedPostgresTestPool(env.DATABASE_URL, env.DATABASE_TARGET_CLASS, config => new Pool(config));
  if (!pool) throw new Error("The configured PostgreSQL target is not the approved isolated test database.");

  const ownerId = randomUUID();
  const websiteId = randomUUID();
  const suffix = randomUUID().replaceAll("-", "");
  const email = `owner-panel-${suffix}@example.test`;
  const slug = `owner-panel-${suffix.slice(0, 18)}`;
  const client = await pool.connect();
  let fixtureCreated = false;
  try {
    const migration = await client.query<{ installed: string | null }>("SELECT to_regclass('public.website_owner_invitations')::text AS installed");
    assert.ok(migration.rows[0]?.installed, "migration 0027 must be applied to the isolated PostgreSQL test target");

    await client.query("BEGIN");
    await client.query(
      "INSERT INTO public.users(id,email,password_hash,display_name,platform_role,is_active) VALUES($1,$2,'integration-test-only','Owner Panel Customer','client',true)",
      [ownerId, email],
    );
    await client.query("INSERT INTO public.websites(id,slug,status,created_by_user_id) VALUES($1,$2,'active',$3)", [websiteId, slug, ownerId]);
    await client.query("INSERT INTO public.website_memberships(id,website_id,user_id,role) VALUES($1,$2,$3,'owner')", [randomUUID(), websiteId, ownerId]);
    await client.query("COMMIT");
    fixtureCreated = true;

    const state = await listWebsiteOwnerInvitationState(websiteId, () => pool);
    assert.equal(state.assignment?.customerId, ownerId);
    assert.equal(state.assignment?.displayName, "Owner Panel Customer");
    assert.equal(state.assignment?.email, email);
    assert.deepEqual(state.invitations, []);
  } finally {
    if (fixtureCreated) {
      await client.query("BEGIN").catch(() => undefined);
      await client.query("DELETE FROM public.activity_events WHERE website_id=$1", [websiteId]).catch(() => undefined);
      await client.query("DELETE FROM public.website_owner_invitations WHERE website_id=$1", [websiteId]).catch(() => undefined);
      await client.query("DELETE FROM public.website_memberships WHERE website_id=$1", [websiteId]).catch(() => undefined);
      await client.query("DELETE FROM public.websites WHERE id=$1", [websiteId]).catch(() => undefined);
      await client.query("DELETE FROM public.customer_plan_assignments WHERE user_id=$1", [ownerId]).catch(() => undefined);
      await client.query("DELETE FROM public.users WHERE id=$1", [ownerId]).catch(() => undefined);
      await client.query("COMMIT").catch(() => client.query("ROLLBACK").catch(() => undefined));
    } else {
      await client.query("ROLLBACK").catch(() => undefined);
    }
    client.release();
    await pool.end();
  }
});
