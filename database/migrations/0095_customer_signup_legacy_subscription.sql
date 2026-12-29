-- 0094 replaced the unique constraint on customer_subscriptions(customer_id) with a partial unique index
-- covering account subscriptions only (website_id IS NULL). The trigger that gives each new customer an
-- account subscription still named the old constraint, so creating a customer failed. It now names the index.
-- Only the function changes; no rows are written. Apply together with 0094.

CREATE OR REPLACE FUNCTION public.initialize_customer_account_subscription() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.platform_role='client' THEN
    INSERT INTO public.customer_subscriptions(customer_id,plan_key,status,provenance)
    SELECT lifecycle.customer_id,assignment.plan_key,lifecycle.subscription_state,'legacy_projection'
    FROM public.customer_lifecycles lifecycle
    JOIN public.customer_plan_assignments assignment ON assignment.user_id=lifecycle.customer_id
    WHERE lifecycle.customer_id=NEW.id
    ON CONFLICT(customer_id) WHERE website_id IS NULL DO NOTHING;
  END IF;
  RETURN NEW;
END;
$$;
