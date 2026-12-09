-- Keep persisted lifecycle deadline polling bounded as customer history grows.
CREATE INDEX customer_lifecycles_active_expiry_due_idx
  ON public.customer_lifecycles(subscription_expires_at, customer_id)
  WHERE subscription_state='active';

CREATE INDEX customer_lifecycles_grace_expiry_due_idx
  ON public.customer_lifecycles(subscription_expires_at, customer_id)
  WHERE subscription_state='grace';

CREATE INDEX customer_lifecycles_trial_expiry_due_idx
  ON public.customer_lifecycles(trial_expires_at, customer_id)
  WHERE trial_state='active';
