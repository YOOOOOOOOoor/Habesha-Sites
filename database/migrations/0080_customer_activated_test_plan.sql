-- Customer activation is recorded as a customer action, not as an admin grant
-- or approved payment request. Keep all existing admin-created audit records.
ALTER TABLE public.customer_subscription_events
  ADD CONSTRAINT customer_subscription_events_customer_actor_check
    CHECK (actor_customer_user_id IS NULL OR actor_customer_user_id=customer_id);

ALTER TABLE public.customer_plan_assignment_events
  ALTER COLUMN actor_admin_user_id DROP NOT NULL,
  ALTER COLUMN request_id DROP NOT NULL,
  ADD COLUMN actor_customer_user_id uuid REFERENCES public.users(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  ADD COLUMN subscription_event_id uuid UNIQUE;
ALTER TABLE public.customer_plan_assignment_events
  ADD CONSTRAINT customer_plan_assignment_events_actor_check
    CHECK ((actor_admin_user_id IS NULL) <> (actor_customer_user_id IS NULL)),
  ADD CONSTRAINT customer_plan_assignment_events_customer_actor_check
    CHECK (actor_customer_user_id IS NULL OR actor_customer_user_id=customer_id),
  ADD CONSTRAINT customer_plan_assignment_events_subscription_event_fk
    FOREIGN KEY(subscription_event_id,customer_id,new_plan_key)
    REFERENCES public.customer_subscription_events(id,customer_id,plan_key)
    ON UPDATE RESTRICT ON DELETE RESTRICT;

ALTER TABLE public.customer_test_plan_grants
  ALTER COLUMN granted_by_admin_user_id DROP NOT NULL,
  ADD COLUMN activated_by_customer_user_id uuid REFERENCES public.users(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  ADD CONSTRAINT customer_test_plan_grants_actor_check
    CHECK ((granted_by_admin_user_id IS NULL) <> (activated_by_customer_user_id IS NULL)),
  ADD CONSTRAINT customer_test_plan_grants_customer_actor_check
    CHECK (activated_by_customer_user_id IS NULL OR activated_by_customer_user_id=customer_id);
