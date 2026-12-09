import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Pool } from "pg";
import {
  loadMigrationFiles,
  MigrationExecutionError,
  runMigrations,
  type MigrationFile,
} from "./migrationRunner.js";
import { test } from "node:test";

const disposableUrl = process.env.PHASE6_DISPOSABLE_DATABASE_URL;
const expectedDataDirectory = process.env.PHASE6_DISPOSABLE_PG_DATA_DIR;
const expectedDatabaseName = process.env.PHASE6_DISPOSABLE_DATABASE_NAME;
const expectedPort = process.env.PHASE6_DISPOSABLE_PG_PORT;
const parsedUrl = disposableUrl ? new URL(disposableUrl) : undefined;
const safeConfiguration = Boolean(parsedUrl && expectedDataDirectory && expectedDatabaseName && expectedPort
  && parsedUrl.protocol === "postgres:" && parsedUrl.hostname === "127.0.0.1"
  && parsedUrl.port === expectedPort && parsedUrl.pathname.slice(1) === expectedDatabaseName
  && /^habesha_phase6_migrations_[0-9a-f]{32}$/u.test(expectedDatabaseName)
  && resolve(expectedDataDirectory).toLowerCase().includes("habesha-phase6-migrations-"));
const pool = safeConfiguration ? new Pool({ connectionString: disposableUrl, max: 12, application_name: "phase6-disposable-migration-tests" }) : undefined;
const skipReason = safeConfiguration ? false : "requires this run's loopback-only disposable Phase 6 PostgreSQL instance";
const migrationDirectory = fileURLToPath(new URL("../migrations/", import.meta.url));
let verified = false;
let migrations: MigrationFile[] = [];

async function assertDisposableTarget() {
  if (!pool || !expectedDataDirectory || !expectedDatabaseName) throw new Error("Disposable PostgreSQL migration-test configuration is missing or unsafe.");
  if (verified) return;
  const target = await pool.query<{ database_name: string; data_directory: string; version: string }>(
    "SELECT current_database() AS database_name,current_setting('data_directory') AS data_directory,version() AS version");
  assert.equal(target.rows[0]?.database_name, expectedDatabaseName);
  assert.equal(resolve(target.rows[0]!.data_directory).toLowerCase(), resolve(expectedDataDirectory).toLowerCase());
  console.info(`MIGRATION_TEST_POSTGRES_VERSION=${target.rows[0]!.version}`);
  migrations = await loadMigrationFiles(migrationDirectory);
  verified = true;
}

async function pgError(operation: Promise<unknown>, code: string) {
  await assert.rejects(operation, (error: unknown) => {
    assert.equal((error as { code?: string }).code, code);
    return true;
  });
}

function disposableTest(name: string, action: () => Promise<void>) {
  test(name, { skip: skipReason }, async () => {
    await assertDisposableTarget();
    await action();
  });
}

async function createCustomerAndAdmin() {
  const customerId = randomUUID(), adminId = randomUUID();
  await pool!.query(`INSERT INTO public.users(id,email,password_hash,display_name,platform_role,is_active)
    VALUES($1,$2,'migration-test-only','Migration Test Customer','client',true),
          ($3,$4,'migration-test-only','Migration Test Admin','admin',true)`,
  [customerId,`migration-customer-${customerId}@example.test`,adminId,`migration-admin-${adminId}@example.test`]);
  return { customerId, adminId };
}

async function createNotification(customerId: string, type: string, eventId = randomUUID()) {
  const result = await pool!.query<{ id: string }>(`INSERT INTO public.customer_notifications
    (user_id,notification_type,title,message,target_path,source_event_type,source_event_id)
    VALUES($1,$2,'Migration verification','Disposable migration fixture','/customer/subscription','migration.test.event',$3) RETURNING id`,
  [customerId,type,eventId]);
  return result.rows[0]!.id;
}

disposableTest("fresh migration history has every discovered version in order with matching SHA-256 checksums", async () => {
  assert.equal(migrations[0]?.version,"0001");
  assert.equal(migrations.at(-1)?.version,"0065");
  assert.equal(migrations.length,65);
  assert.equal(migrations.find(migration=>migration.version==="0064")?.filename,"0064_subscription_expiry_reminders.sql");
  assert.equal(migrations.at(-1)?.filename,"0065_subscription_expiry_reminder_app_permissions.sql");
  for (let i=1;i<migrations.length;i++) assert.ok(migrations[i-1]!.version<migrations[i]!.version);
  const history=await pool!.query<{version:string;name:string;checksum:string}>("SELECT version,name,checksum FROM public.schema_migrations ORDER BY version");
  assert.equal(history.rows.length,migrations.length);
  for (const [index,migration] of migrations.entries()) {
    const recorded=history.rows[index]!;
    assert.equal(recorded.version,migration.version);
    assert.equal(recorded.name,migration.name);
    assert.equal(recorded.checksum,migration.checksum);
    assert.equal(createHash("sha256").update(migration.sql).digest("hex"),recorded.checksum);
  }
});

disposableTest("project migration runner accepts matching history and does not reapply completed migrations", async () => {
  assert.equal(await runMigrations(pool as never,migrations),0);
  const history=await pool!.query<{count:number}>("SELECT count(*)::int AS count FROM public.schema_migrations");
  assert.equal(history.rows[0]?.count,migrations.length);
});

disposableTest("altered recorded checksums are rejected before migration SQL and can be restored", async () => {
  const migration=migrations.at(-1)!;
  const original=await pool!.query<{checksum:string}>("SELECT checksum FROM public.schema_migrations WHERE version=$1",[migration.version]);
  await pool!.query("UPDATE public.schema_migrations SET checksum=$2 WHERE version=$1",[migration.version,"f".repeat(64)]);
  try {
    await assert.rejects(runMigrations(pool as never,migrations),/Migration history mismatch/u);
  } finally {
    await pool!.query("UPDATE public.schema_migrations SET checksum=$2 WHERE version=$1",[migration.version,original.rows[0]!.checksum]);
  }
  const repaired=await pool!.query<{checksum:string}>("SELECT checksum FROM public.schema_migrations WHERE version=$1",[migration.version]);
  assert.equal(repaired.rows[0]?.checksum,migration.checksum);
});

disposableTest("migration SQL failure rolls back DDL and leaves no successful history entry", async () => {
  const failureMigration: MigrationFile={
    version:"9001",name:"9001_phase6_rollback_probe",filename:"9001_phase6_rollback_probe.sql",
    checksum:createHash("sha256").update("controlled rollback probe").digest("hex"),
    sql:"CREATE TABLE public.phase6_migration_rollback_probe(id integer PRIMARY KEY); INSERT INTO public.phase6_migration_rollback_probe VALUES(1); SELECT 1/0;",
  };
  await assert.rejects(runMigrations(pool as never,[...migrations,failureMigration]),(error:unknown)=>error instanceof MigrationExecutionError&&error.rollbackFailed===false);
  const rolledBack=await pool!.query<{table_exists:boolean;history_exists:boolean}>(`SELECT to_regclass('public.phase6_migration_rollback_probe') IS NOT NULL AS table_exists,
    EXISTS(SELECT 1 FROM public.schema_migrations WHERE version='9001') AS history_exists`);
  assert.deepEqual(rolledBack.rows[0],{table_exists:false,history_exists:false});
});

disposableTest("final schema contains the Phase 6 constraints, indexes, triggers and lifecycle state guards", async () => {
  const schema=await pool!.query<{name:string;kind:string}>(`SELECT conname AS name,'constraint' AS kind FROM pg_constraint
      WHERE conrelid IN ('public.customer_notifications'::regclass,'public.customer_notification_email_deliveries'::regclass,
        'public.customer_notification_email_delivery_attempts'::regclass,'public.customer_notification_email_reconciliation_actions'::regclass,
        'public.customer_subscription_expiry_reminders'::regclass)
    UNION ALL SELECT indexname,'index' FROM pg_indexes WHERE schemaname='public'
      AND indexname IN ('customer_notifications_source_event_unique_idx','customer_notification_email_attempt_active_unique_idx',
        'customer_notification_email_attempt_history_idx','customer_notification_email_original_delivery_unique_idx',
        'customer_notification_email_active_resend_unique_idx','customer_notification_email_reconciliation_history_idx',
        'customer_lifecycles_active_expiry_due_idx','customer_lifecycles_grace_expiry_due_idx','customer_lifecycles_trial_expiry_due_idx')
    UNION ALL SELECT tgname,'trigger' FROM pg_trigger WHERE NOT tgisinternal
      AND tgname IN ('customer_notification_email_reconciliation_immutable','customer_subscription_expiry_reminders_immutable')`);
  const names=new Set(schema.rows.map(row=>row.name));
  for (const expected of [
    "customer_notifications_source_event_pair_check","customer_notifications_source_event_type_check",
    "customer_notification_email_delivery_attempts_delivery_id_fkey","customer_notification_email_deli_delivery_id_attempt_number_key",
    "customer_notification_email_deliveries_resend_same_notification","customer_notification_email_deliveries_resend_not_self_check",
    "customer_subscription_expiry__customer_id_subscription_expi_key",
    "customer_subscription_expiry_reminders_customer_id_fkey","customer_notifications_source_event_unique_idx",
    "customer_notification_email_attempt_active_unique_idx","customer_notification_email_attempt_history_idx",
    "customer_notification_email_original_delivery_unique_idx","customer_notification_email_active_resend_unique_idx",
    "customer_notification_email_reconciliation_history_idx","customer_lifecycles_active_expiry_due_idx",
    "customer_lifecycles_grace_expiry_due_idx","customer_lifecycles_trial_expiry_due_idx",
    "customer_notification_email_reconciliation_immutable","customer_subscription_expiry_reminders_immutable",
  ]) assert.ok(names.has(expected),`missing final-schema object ${expected}`);

  const lifecycle=await pool!.query<{definition:string}>(`SELECT pg_get_constraintdef(oid) AS definition FROM pg_constraint
    WHERE conrelid='public.customer_lifecycles'::regclass AND conname='customer_lifecycles_subscription_state_check'`);
  assert.match(lifecycle.rows[0]?.definition??"",/awaiting_payment/u);
  assert.match(lifecycle.rows[0]?.definition??"",/grace/u);
  assert.match(lifecycle.rows[0]?.definition??"",/manually_deactivated/u);

  const rolePermissions=await pool!.query<{name:string;select_ok:boolean;insert_ok:boolean;update_ok:boolean;delete_ok:boolean}>(`SELECT 'account_audit' AS name,
      has_table_privilege('habesha_sites_app','public.customer_account_audit_events','SELECT') AS select_ok,
      has_any_column_privilege('habesha_sites_app','public.customer_account_audit_events','INSERT') AS insert_ok,
      has_table_privilege('habesha_sites_app','public.customer_account_audit_events','UPDATE') AS update_ok,
      has_table_privilege('habesha_sites_app','public.customer_account_audit_events','DELETE') AS delete_ok
    UNION ALL SELECT 'reconciliation_audit',
      has_table_privilege('habesha_sites_app','public.customer_notification_email_reconciliation_actions','SELECT'),
      has_any_column_privilege('habesha_sites_app','public.customer_notification_email_reconciliation_actions','INSERT'),
      has_table_privilege('habesha_sites_app','public.customer_notification_email_reconciliation_actions','UPDATE'),
      has_table_privilege('habesha_sites_app','public.customer_notification_email_reconciliation_actions','DELETE')
    UNION ALL SELECT 'expiry_reminders',
      has_table_privilege('habesha_sites_app','public.customer_subscription_expiry_reminders','SELECT'),
      has_any_column_privilege('habesha_sites_app','public.customer_subscription_expiry_reminders','INSERT'),
      has_table_privilege('habesha_sites_app','public.customer_subscription_expiry_reminders','UPDATE'),
      has_table_privilege('habesha_sites_app','public.customer_subscription_expiry_reminders','DELETE')`);
  const byName=new Map(rolePermissions.rows.map(row=>[row.name,row]));
  for (const name of ["account_audit","reconciliation_audit","expiry_reminders"]) {
    assert.deepEqual(byName.get(name),{name,select_ok:true,insert_ok:true,update_ok:false,delete_ok:false},`${name} role privileges must be read/append only`);
  }
});

disposableTest("notification types and event identities enforce valid, unique, and distinct events", async () => {
  const {customerId}=await createCustomerAndAdmin();
  const eventId=randomUUID();
  await createNotification(customerId,"subscription_expiring_1_day",eventId);
  await pgError(pool!.query(`INSERT INTO public.customer_notifications(user_id,notification_type,title,message,target_path,source_event_type,source_event_id)
    VALUES($1,'unsupported_migration_type','title','message','/customer/subscription','migration.test.event',$2)`,[customerId,randomUUID()]),"23514");
  await pgError(pool!.query(`INSERT INTO public.customer_notifications(user_id,notification_type,title,message,target_path,source_event_type,source_event_id)
    VALUES($1,'subscription_expiring_1_day','title','message','/customer/subscription','migration.test.event',$2)`,[customerId,eventId]),"23505");
  await createNotification(customerId,"subscription_expiring_1_day",randomUUID());
  const count=await pool!.query<{count:number}>("SELECT count(*)::int AS count FROM public.customer_notifications WHERE user_id=$1 AND source_event_type='migration.test.event'",[customerId]);
  assert.equal(count.rows[0]?.count,2);
});

disposableTest("email delivery and reminder constraints preserve valid linked history and enforce deduplication", async () => {
  const {customerId,adminId}=await createCustomerAndAdmin();
  const notificationId=await createNotification(customerId,"subscription_expiring_7_days");
  const otherNotification=await createNotification(customerId,"subscription_expiring_1_day");
  const original=await pool!.query<{id:string}>(`INSERT INTO public.customer_notification_email_deliveries
    (notification_id,user_id,recipient_email,status,attempt_count,last_error_code,last_error_message)
    VALUES($1,$2,'migration-customer@example.test','uncertain',1,'SMTP_OUTCOME_UNKNOWN','Acceptance is unknown.') RETURNING id`,[notificationId,customerId]);
  const resend=await pool!.query<{id:string}>(`INSERT INTO public.customer_notification_email_deliveries
    (notification_id,user_id,recipient_email,status,attempt_count,next_attempt_at,resend_of_delivery_id)
    VALUES($1,$2,'migration-customer@example.test','pending',0,clock_timestamp(),$3) RETURNING id`,[notificationId,customerId,original.rows[0]!.id]);
  const otherOriginal=await pool!.query<{id:string}>(`INSERT INTO public.customer_notification_email_deliveries
    (notification_id,user_id,recipient_email,status,attempt_count,last_error_code,last_error_message)
    VALUES($1,$2,'migration-customer@example.test','uncertain',1,'SMTP_OUTCOME_UNKNOWN','Acceptance is unknown.') RETURNING id`,[otherNotification,customerId]);
  await pgError(pool!.query(`INSERT INTO public.customer_notification_email_deliveries
    (notification_id,user_id,recipient_email,status,attempt_count,next_attempt_at,resend_of_delivery_id)
    VALUES($1,$2,'migration-customer@example.test','pending',0,clock_timestamp(),$3)`,[notificationId,customerId,otherOriginal.rows[0]!.id]),"23503");
  await pool!.query(`INSERT INTO public.customer_notification_email_delivery_attempts(delivery_id,attempt_number,status,send_started_at,finished_at,error_code,error_message)
    VALUES($1,1,'uncertain',clock_timestamp(),clock_timestamp(),'SMTP_OUTCOME_UNKNOWN','Acceptance is unknown.')`,[original.rows[0]!.id]);
  await pool!.query(`INSERT INTO public.customer_notification_email_reconciliation_actions
    (delivery_id,resend_delivery_id,admin_user_id,action,previous_status,resulting_status,reason,duplicate_risk_acknowledged)
    VALUES($1,$2,$3,'resend_requested','uncertain','uncertain','Approved resend with duplicate acknowledgement.',true)`,
  [original.rows[0]!.id,resend.rows[0]!.id,adminId]);
  const expiry=new Date(Date.now()+24*60*60*1000);
  await pool!.query("INSERT INTO public.customer_subscription_expiry_reminders(customer_id,subscription_expires_at,reminder_days) VALUES($1,$2,1),($1,$2,7)",[customerId,expiry]);
  await pgError(pool!.query("INSERT INTO public.customer_subscription_expiry_reminders(customer_id,subscription_expires_at,reminder_days) VALUES($1,$2,1)",[customerId,expiry]),"23505");
  await pgError(pool!.query("INSERT INTO public.customer_subscription_expiry_reminders(customer_id,subscription_expires_at,reminder_days) VALUES($1,$2,3)",[customerId,new Date(expiry.getTime()+1000)]),"23514");
  await pool!.query("INSERT INTO public.customer_subscription_expiry_reminders(customer_id,subscription_expires_at,reminder_days) VALUES($1,$2,1)",[customerId,new Date(expiry.getTime()+1000)]);

  const roleClient=await pool!.connect();
  try {
    await roleClient.query("SET ROLE habesha_sites_app");
    const inserted=await roleClient.query<{id:string}>("INSERT INTO public.customer_subscription_expiry_reminders(customer_id,subscription_expires_at,reminder_days) VALUES($1,$2,7) RETURNING id",[customerId,new Date(expiry.getTime()+2000)]);
    const visible=await roleClient.query<{count:number}>("SELECT count(*)::int AS count FROM public.customer_subscription_expiry_reminders WHERE customer_id=$1",[customerId]);
    assert.ok(inserted.rows[0]?.id);assert.equal(visible.rows[0]?.count,4);
    await assert.rejects(roleClient.query("UPDATE public.customer_subscription_expiry_reminders SET reminder_days=1 WHERE id=$1",[inserted.rows[0]!.id]));
    await assert.rejects(roleClient.query("DELETE FROM public.customer_subscription_expiry_reminders WHERE id=$1",[inserted.rows[0]!.id]));
  } finally {
    await roleClient.query("RESET ROLE").catch(()=>undefined);
    roleClient.release();
  }
});

disposableTest("a real concurrent advisory lock serializes migration runners applying the same fixture", async () => {
  const firstPool=new Pool({connectionString:disposableUrl!,max:1,application_name:"phase6-migration-runner-first"});
  const secondPool=new Pool({connectionString:disposableUrl!,max:1,application_name:"phase6-migration-runner-second"});
  const fixtureMigration:MigrationFile={
    version:"9002",name:"9002_phase6_advisory_lock_probe",filename:"9002_phase6_advisory_lock_probe.sql",
    checksum:createHash("sha256").update("advisory lock fixture").digest("hex"),
    sql:"CREATE TABLE public.phase6_migration_lock_probe(id integer PRIMARY KEY); SELECT pg_sleep(0.8); INSERT INTO public.phase6_migration_lock_probe VALUES(1);",
  };
  const complete=[...migrations,fixtureMigration];
  try {
    const first=runMigrations(firstPool as never,complete);
    let firstInSql=false;
    for(let attempt=0;attempt<100;attempt++){
      const activity=await pool!.query<{active:boolean}>(`SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE application_name='phase6-migration-runner-first'
        AND state='active' AND query LIKE '%pg_sleep(0.8)%') AS active`);
      if(activity.rows[0]?.active){firstInSql=true;break;}
      await new Promise(resolveWait=>setTimeout(resolveWait,20));
    }
    assert.equal(firstInSql,true,"first runner must hold the advisory lock while executing its migration");
    const second=runMigrations(secondPool as never,complete);
    let secondWaiting=false;
    for(let attempt=0;attempt<100;attempt++){
      const activity=await pool!.query<{waiting:boolean}>(`SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE application_name='phase6-migration-runner-second'
        AND wait_event_type='Lock' AND wait_event='advisory') AS waiting`);
      if(activity.rows[0]?.waiting){secondWaiting=true;break;}
      await new Promise(resolveWait=>setTimeout(resolveWait,20));
    }
    assert.equal(secondWaiting,true,"second runner must wait on PostgreSQL's advisory lock");
    const applied=await Promise.all([first,second]);
    assert.deepEqual(applied.sort(),[0,1]);
    const row=await pool!.query<{count:number}>("SELECT count(*)::int AS count FROM public.phase6_migration_lock_probe");
    assert.equal(row.rows[0]?.count,1);
    await pool!.query("DROP TABLE public.phase6_migration_lock_probe");
    await pool!.query("DELETE FROM public.schema_migrations WHERE version='9002'");
  } finally {
    await firstPool.end();await secondPool.end();
  }
});

test("migration PostgreSQL harness skips unless a loopback disposable target is explicitly supplied",{skip:skipReason},async()=>{
  await assertDisposableTarget();
  assert.ok(migrations.length>=64);
});
