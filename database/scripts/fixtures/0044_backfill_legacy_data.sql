\set ON_ERROR_STOP on
-- Synthetic-only legacy history for migration 0044 testing.
-- This file is deliberately outside database/migrations and the migration runner.
-- It may run only on the empty, disposable PostgreSQL test target named below.
BEGIN;

DO $fixture_guard$
DECLARE
  applied_count integer;
BEGIN
  IF current_database() <> 'habesha_sites_backfill_test'
     OR current_setting('port') <> '55432'
     OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet THEN
    RAISE EXCEPTION 'Refusing fixture load: expected local database habesha_sites_backfill_test at 127.0.0.1:55432.';
  END IF;

  IF to_regclass('public.schema_migrations') IS NULL THEN
    RAISE EXCEPTION 'Refusing fixture load: migration history table is missing.';
  END IF;
  SELECT count(*) INTO applied_count FROM public.schema_migrations;
  IF applied_count <> 43 OR EXISTS (SELECT 1 FROM public.schema_migrations WHERE version='0044') THEN
    RAISE EXCEPTION 'Refusing fixture load: expected exactly migrations 0001-0043 and no 0044 record.';
  END IF;

  IF EXISTS (SELECT 1 FROM public.users) THEN
    RAISE EXCEPTION 'Refusing fixture load: target must be the empty disposable database with no users.';
  END IF;
END;
$fixture_guard$;

-- Test identities only. The password value is intentionally not a valid login credential.
INSERT INTO public.users(id,email,password_hash,display_name,platform_role,is_active,created_at,updated_at) VALUES
 ('10000000-0000-4000-8000-000000000001','fixture-admin@example.invalid','fixture-only-no-login','Synthetic Migration Admin','admin',true,'2020-01-01T00:00:00Z','2020-01-01T00:00:00Z'),
 ('10000000-0000-4000-8000-000000000002','fixture-basic-history@example.invalid','fixture-only-no-login','Synthetic Basic History','client',true,'2020-01-01T00:00:00Z','2020-01-01T00:00:00Z'),
 ('10000000-0000-4000-8000-000000000003','fixture-business-plus@example.invalid','fixture-only-no-login','Synthetic Business Plus','client',true,'2020-01-01T00:00:00Z','2020-01-01T00:00:00Z'),
 ('10000000-0000-4000-8000-000000000004','fixture-august-payment@example.invalid','fixture-only-no-login','Synthetic August Payment','client',true,'2020-01-01T00:00:00Z','2020-01-01T00:00:00Z'),
 ('10000000-0000-4000-8000-000000000005','fixture-active-trial@example.invalid','fixture-only-no-login','Synthetic Active Trial','client',true,'2020-01-01T00:00:00Z','2020-01-01T00:00:00Z'),
 ('10000000-0000-4000-8000-000000000006','fixture-awaiting-payment@example.invalid','fixture-only-no-login','Synthetic Awaiting Payment','client',true,'2020-01-01T00:00:00Z','2020-01-01T00:00:00Z'),
 ('10000000-0000-4000-8000-000000000007','fixture-no-owner@example.invalid','fixture-only-no-login','Synthetic No Owner','client',true,'2020-01-01T00:00:00Z','2020-01-01T00:00:00Z'),
 ('10000000-0000-4000-8000-000000000008','fixture-cash-payment@example.invalid','fixture-only-no-login','Synthetic Cash Payment','client',true,'2020-01-01T00:00:00Z','2020-01-01T00:00:00Z');

-- The pre-0044 catalog may contain only migration placeholders on a clean schema.
-- Add usable synthetic terms without altering any existing catalog row.
INSERT INTO public.customer_plan_prices(id,plan_key,currency,billing_period,amount,is_active,created_by_user_id,updated_by_user_id,created_at,updated_at) VALUES
 ('80000000-0000-4000-8000-000000000001','basic','ETB','annual',300.00,true,'10000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','2020-01-01T00:00:00Z','2020-01-01T00:00:00Z'),
 ('80000000-0000-4000-8000-000000000002','premium','ETB','manual',500.00,true,'10000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','2020-01-01T00:00:00Z','2020-01-01T00:00:00Z'),
 ('80000000-0000-4000-8000-000000000003','basic','ETB','august',300.00,false,'10000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','2020-01-01T00:00:00Z','2020-01-01T00:00:00Z');

-- Customers are assigned their intended legacy plan; user-insert triggers create
-- their pre-0044 lifecycle and assignment rows first.
UPDATE public.customer_plan_assignments SET plan_key='basic',assigned_at='2020-01-01T00:00:00Z',updated_at='2020-01-01T00:00:00Z'
 WHERE user_id IN ('10000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000004');
UPDATE public.customer_plan_assignments SET plan_key='premium',assigned_at='2023-01-01T00:00:00Z',updated_at='2023-01-01T00:00:00Z'
 WHERE user_id='10000000-0000-4000-8000-000000000003';
UPDATE public.customer_plan_assignments SET plan_key='basic',assigned_at=transaction_timestamp()-interval '10 days',updated_at=transaction_timestamp()-interval '10 days'
 WHERE user_id='10000000-0000-4000-8000-000000000008';

-- Scenario 1 and 2: old paid history coexists with a newer active Basic lifecycle interval.
-- Two payments and two immutable events end before the current 12-month account interval.
UPDATE public.customer_lifecycles SET acquisition_type='self_service',subscription_state='active',
 subscription_started_at=transaction_timestamp()-interval '30 days',
 subscription_expires_at=transaction_timestamp()+interval '335 days',trial_state='none',trial_started_at=NULL,trial_expires_at=NULL
 WHERE customer_id='10000000-0000-4000-8000-000000000002';

-- Scenario 3: historical manual Business Plus has no payment, recurring price,
-- expiry or purchase timestamp to invent.
UPDATE public.customer_lifecycles SET acquisition_type='self_service',subscription_state='active',
 subscription_started_at='2023-01-01T00:00:00Z',subscription_expires_at=NULL,trial_state='none',trial_started_at=NULL,trial_expires_at=NULL
 WHERE customer_id='10000000-0000-4000-8000-000000000003';

-- Scenario 4: the approved August payment remains unmatched to any subscription event.
UPDATE public.customer_lifecycles SET acquisition_type='self_service',subscription_state='awaiting_payment',
 subscription_started_at=NULL,subscription_expires_at=NULL,trial_state='none',trial_started_at=NULL,trial_expires_at=NULL
 WHERE customer_id='10000000-0000-4000-8000-000000000004';

-- Scenario 5: active administrator-created trial with no paid subscription.
WITH bounds AS (SELECT transaction_timestamp()-interval '1 hour' AS started_at)
UPDATE public.customer_lifecycles lifecycle SET acquisition_type='admin_created',subscription_state='awaiting_payment',
 subscription_started_at=NULL,subscription_expires_at=NULL,trial_state='active',trial_started_at=bounds.started_at,
 trial_expires_at=bounds.started_at+interval '24 hours'
FROM bounds WHERE lifecycle.customer_id='10000000-0000-4000-8000-000000000005';

-- Scenario 6: self-service account awaits payment and has never had an active trial.
UPDATE public.customer_lifecycles SET acquisition_type='self_service',subscription_state='awaiting_payment',
 subscription_started_at=NULL,subscription_expires_at=NULL,trial_state='none',trial_started_at=NULL,trial_expires_at=NULL
 WHERE customer_id='10000000-0000-4000-8000-000000000006';

-- Scenario 8: customer has no owner membership. They created a legacy website
-- with no membership row, covering an ownerless site that migration 0044 must preserve.
UPDATE public.customer_lifecycles SET acquisition_type='self_service',subscription_state='awaiting_payment',
 subscription_started_at=NULL,subscription_expires_at=NULL,trial_state='none',trial_started_at=NULL,trial_expires_at=NULL
 WHERE customer_id='10000000-0000-4000-8000-000000000007';

-- Scenario 10: valid cash activation. The cash table stores paid_at and price_id,
-- but no billing_period; migration 0044 must not infer that term from today's catalog.
UPDATE public.customer_lifecycles SET acquisition_type='admin_created',subscription_state='active',
 subscription_started_at=transaction_timestamp()-interval '10 days',
 subscription_expires_at=transaction_timestamp()+interval '355 days',trial_state='none',trial_started_at=NULL,trial_expires_at=NULL
 WHERE customer_id='10000000-0000-4000-8000-000000000008';

-- Four matching approved plan-change/renewal requests: two paid Basic history rows,
-- the August exception, and the cash activation.
INSERT INTO public.customer_plan_change_requests(id,customer_id,current_plan_key,requested_plan_key,request_type,status,message,decided_by_user_id,decided_at,decision_reason) VALUES
 ('50000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002','legacy_free','basic','plan_change','approved','Synthetic initial Basic activation.','10000000-0000-4000-8000-000000000001','2022-01-02T00:00:00Z','Synthetic payment verified.'),
 ('50000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000002','basic','basic','renewal','approved','Synthetic Basic renewal.','10000000-0000-4000-8000-000000000001','2023-01-02T00:00:00Z','Synthetic renewal verified.'),
 ('50000000-0000-4000-8000-000000000003','10000000-0000-4000-8000-000000000004','legacy_free','basic','plan_change','approved','Synthetic legacy August payment anomaly.','10000000-0000-4000-8000-000000000001','2020-08-15T00:00:00Z','Historical approval without an event.'),
 ('50000000-0000-4000-8000-000000000004','10000000-0000-4000-8000-000000000008','legacy_free','basic','plan_change','approved','Synthetic cash Basic activation.','10000000-0000-4000-8000-000000000001',transaction_timestamp()-interval '10 days','Synthetic cash accepted.');

INSERT INTO public.customer_plan_assignment_events(customer_id,previous_plan_key,new_plan_key,actor_admin_user_id,reason,request_id) VALUES
 ('10000000-0000-4000-8000-000000000002','legacy_free','basic','10000000-0000-4000-8000-000000000001','Synthetic historical Basic assignment.','50000000-0000-4000-8000-000000000001'),
 ('10000000-0000-4000-8000-000000000004','legacy_free','basic','10000000-0000-4000-8000-000000000001','Synthetic assignment retained with unmatched August approval.','50000000-0000-4000-8000-000000000003'),
 ('10000000-0000-4000-8000-000000000008','legacy_free','basic','10000000-0000-4000-8000-000000000001','Synthetic cash activation assignment.','50000000-0000-4000-8000-000000000004');

-- Receipt metadata and approved payments. All identifiers, references and media are synthetic.
INSERT INTO public.payment_receipts(id,customer_id,storage_key,media_type,size_bytes,created_at) VALUES
 ('30000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002','30000000-0000-4000-8000-000000000001.jpg','image/jpeg',1024,'2022-01-02T00:00:00Z'),
 ('30000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000002','30000000-0000-4000-8000-000000000002.jpg','image/jpeg',2048,'2023-01-02T00:00:00Z'),
 ('30000000-0000-4000-8000-000000000003','10000000-0000-4000-8000-000000000004','30000000-0000-4000-8000-000000000003.jpg','image/jpeg',1536,'2020-08-15T00:00:00Z');

INSERT INTO public.customer_payment_requests(id,customer_id,plan_change_request_id,plan_key,price_id,billing_period,amount,currency,method,transaction_reference,receipt_id,status,submitted_at,reviewed_by_user_id,reviewed_at) VALUES
 ('40000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002','50000000-0000-4000-8000-000000000001','basic','80000000-0000-4000-8000-000000000001','annual',300.00,'ETB','cbe','SYNTHETIC-BASIC-2022-001','30000000-0000-4000-8000-000000000001','approved','2022-01-01T00:00:00Z','10000000-0000-4000-8000-000000000001','2022-01-02T00:00:00Z'),
 ('40000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000002','50000000-0000-4000-8000-000000000002','basic','80000000-0000-4000-8000-000000000001','annual',300.00,'ETB','telebirr','SYNTHETIC-BASIC-2023-002','30000000-0000-4000-8000-000000000002','approved','2023-01-01T00:00:00Z','10000000-0000-4000-8000-000000000001','2023-01-02T00:00:00Z'),
 ('40000000-0000-4000-8000-000000000003','10000000-0000-4000-8000-000000000004','50000000-0000-4000-8000-000000000003','basic','80000000-0000-4000-8000-000000000003','august',300.00,'ETB','cbe','SYNTHETIC-AUGUST-2020-003','30000000-0000-4000-8000-000000000003','approved','2020-08-01T00:00:00Z','10000000-0000-4000-8000-000000000001','2020-08-15T00:00:00Z');

-- Immutable paid subscription history. Two older events deliberately predate the
-- newer active lifecycle interval for the same Basic customer.
INSERT INTO public.customer_subscription_events(id,customer_id,plan_key,event_type,started_at,expires_at,actor_admin_user_id,payment_request_id,plan_change_request_id,reason,occurred_at) VALUES
 ('60000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002','basic','activated','2022-01-02T00:00:00Z','2023-01-02T00:00:00Z','10000000-0000-4000-8000-000000000001','40000000-0000-4000-8000-000000000001','50000000-0000-4000-8000-000000000001','Synthetic historical activation.','2022-01-02T00:00:00Z'),
 ('60000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000002','basic','renewed','2023-01-02T00:00:00Z','2024-01-02T00:00:00Z','10000000-0000-4000-8000-000000000001','40000000-0000-4000-8000-000000000002','50000000-0000-4000-8000-000000000002','Synthetic historical renewal.','2023-01-02T00:00:00Z'),
 ('60000000-0000-4000-8000-000000000003','10000000-0000-4000-8000-000000000003','premium','business_plus_activated','2023-01-01T00:00:00Z',NULL,'10000000-0000-4000-8000-000000000001',NULL,NULL,'Synthetic manual Business Plus activation without recurring price.','2023-01-01T00:00:00Z');

-- Trial audit matches the exact active 24-hour interval on its lifecycle row.
INSERT INTO public.customer_trial_audit_events(customer_id,admin_user_id,action,trial_started_at,trial_expires_at,reason,occurred_at)
SELECT lifecycle.customer_id,'10000000-0000-4000-8000-000000000001','granted',lifecycle.trial_started_at,lifecycle.trial_expires_at,
       'Synthetic active trial for migration preservation testing.',transaction_timestamp()-interval '1 hour'
FROM public.customer_lifecycles lifecycle WHERE lifecycle.customer_id='10000000-0000-4000-8000-000000000005';

-- Cash payment with its matching request and event. No receipt is required by this schema path.
INSERT INTO public.admin_cash_payments(id,customer_id,plan_change_request_id,plan_key,price_id,amount,currency,accepted_by_user_id,paid_at,note,reference)
VALUES ('70000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000008','50000000-0000-4000-8000-000000000004','basic','80000000-0000-4000-8000-000000000001',300.00,'ETB','10000000-0000-4000-8000-000000000001',transaction_timestamp()-interval '10 days','Synthetic cash payment.','SYNTHETIC-CASH-001');
INSERT INTO public.admin_cash_payment_audit_events(payment_id,admin_user_id,action,reason)
VALUES ('70000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','recorded','Synthetic cash payment recorded.');
INSERT INTO public.customer_subscription_events(id,customer_id,plan_key,event_type,started_at,expires_at,actor_admin_user_id,cash_payment_id,plan_change_request_id,reason,occurred_at)
VALUES ('60000000-0000-4000-8000-000000000004','10000000-0000-4000-8000-000000000008','basic','activated',transaction_timestamp()-interval '10 days',transaction_timestamp()+interval '355 days','10000000-0000-4000-8000-000000000001','70000000-0000-4000-8000-000000000001','50000000-0000-4000-8000-000000000004','Synthetic cash activation. ',transaction_timestamp()-interval '10 days');

-- Scenarios 7 and 8: owned sites keep their own expiry/status; an ownerless site
-- remains present, and the customer who created it still has no owner membership.
INSERT INTO public.websites(id,slug,status,expires_at,created_by_user_id,created_at,updated_at) VALUES
 ('20000000-0000-4000-8000-000000000001','fixture-basic-expiry','active',transaction_timestamp()+interval '120 days','10000000-0000-4000-8000-000000000002','2022-01-03T00:00:00Z','2022-01-03T00:00:00Z'),
 ('20000000-0000-4000-8000-000000000002','fixture-basic-suspended','suspended',NULL,'10000000-0000-4000-8000-000000000002','2023-01-03T00:00:00Z','2023-01-03T00:00:00Z'),
 ('20000000-0000-4000-8000-000000000003','fixture-ownerless-site','active',NULL,'10000000-0000-4000-8000-000000000007','2024-01-03T00:00:00Z','2024-01-03T00:00:00Z');
INSERT INTO public.website_memberships(id,website_id,user_id,role,created_at,updated_at) VALUES
 ('90000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002','owner','2022-01-03T00:00:00Z','2022-01-03T00:00:00Z'),
 ('90000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000002','owner','2023-01-03T00:00:00Z','2023-01-03T00:00:00Z');

COMMIT;
