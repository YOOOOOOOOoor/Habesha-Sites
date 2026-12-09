-- Customer plan requests proceed directly to payment when configured price is due.
-- Preserve their rows and metadata while moving legacy approval-queue entries to that state.
UPDATE public.customer_plan_change_requests
SET status='awaiting_payment'
WHERE status='pending';

DO $$
DECLARE constraint_row record;
BEGIN
  FOR constraint_row IN
    SELECT conname FROM pg_constraint
    WHERE conrelid='public.customer_plan_change_requests'::regclass
      AND contype='c'
      AND pg_get_constraintdef(oid) LIKE '%pending%'
  LOOP
    EXECUTE format('ALTER TABLE public.customer_plan_change_requests DROP CONSTRAINT %I', constraint_row.conname);
  END LOOP;
END $$;

ALTER TABLE public.customer_plan_change_requests
  ADD CONSTRAINT customer_plan_change_requests_status_check
  CHECK (status IN ('awaiting_payment','approved','rejected','cancelled','closed'));
DROP INDEX IF EXISTS public.customer_plan_change_one_active_request;
CREATE UNIQUE INDEX customer_plan_change_one_active_request
  ON public.customer_plan_change_requests(customer_id) WHERE status='awaiting_payment';

ALTER TABLE public.customer_notifications DROP CONSTRAINT customer_notifications_notification_type_check;
ALTER TABLE public.customer_notifications ADD CONSTRAINT customer_notifications_notification_type_check
  CHECK (notification_type IN (
    'team_invitation_received','team_invitation_accepted','team_invitation_expired','team_invitation_revoked',
    'team_member_role_changed','team_member_removed','support_admin_reply','support_status_changed',
    'plan_request_decided','plan_payment_needed','payment_approved','payment_rejected','website_published',
    'publication_approved','publication_rejected','trial_granted','trial_expired','account_update','account_activation',
    'subscription_activated','subscription_renewed','subscription_expired','business_plus_activated',
    'business_plus_deactivated','business_plus_reactivated'
  ));

-- A customer-originated zero-price plan change is a recorded assignment event without an admin actor.
ALTER TABLE public.customer_plan_assignment_events
  ALTER COLUMN actor_admin_user_id DROP NOT NULL;

-- Publish previously submitted reviews without changing their content, rating, target, or identity.
DO $$
DECLARE constraint_row record;
BEGIN
  FOR constraint_row IN
    SELECT conname FROM pg_constraint
    WHERE conrelid='public.website_reviews'::regclass
      AND contype='c'
      AND pg_get_constraintdef(oid) LIKE '%status%'
      AND pg_get_constraintdef(oid) LIKE '%pending%'
  LOOP
    EXECUTE format('ALTER TABLE public.website_reviews DROP CONSTRAINT %I', constraint_row.conname);
  END LOOP;
END $$;

UPDATE public.website_reviews
SET status='approved', visible=true
WHERE status='pending';

ALTER TABLE public.website_reviews
  ADD CONSTRAINT website_reviews_status_check CHECK (status IN ('approved','rejected','hidden')),
  ADD CONSTRAINT website_reviews_publication_state_check CHECK (
    (status='approved' AND visible=true AND (
      (moderated_at IS NULL AND moderated_by_user_id IS NULL)
      OR (moderated_at IS NOT NULL AND moderated_by_user_id IS NOT NULL)
    ))
    OR (status IN ('rejected','hidden') AND moderated_at IS NOT NULL AND moderated_by_user_id IS NOT NULL AND visible=false)
  );
