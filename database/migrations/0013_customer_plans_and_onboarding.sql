CREATE TABLE public.customer_plans (
  plan_key text PRIMARY KEY,
  display_name text NOT NULL,
  website_limit integer,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT customer_plans_key_check CHECK (plan_key IN ('free', 'basic', 'premium')),
  CONSTRAINT customer_plans_website_limit_check CHECK (website_limit IS NULL OR website_limit > 0)
);

INSERT INTO public.customer_plans (plan_key, display_name, website_limit)
VALUES ('free', 'Free', 1), ('basic', 'Basic', 1), ('premium', 'Premium', NULL);

CREATE TABLE public.customer_plan_assignments (
  user_id uuid PRIMARY KEY,
  plan_key text NOT NULL DEFAULT 'free',
  assigned_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT customer_plan_assignments_user_fk FOREIGN KEY (user_id) REFERENCES public.users (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT customer_plan_assignments_plan_fk FOREIGN KEY (plan_key) REFERENCES public.customer_plans (plan_key) ON UPDATE RESTRICT ON DELETE RESTRICT
);

ALTER TABLE public.users
  ADD COLUMN onboarding_step smallint NOT NULL DEFAULT 1,
  ADD COLUMN onboarding_data jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN onboarding_status text NOT NULL DEFAULT 'pending',
  ADD COLUMN onboarding_completed_at timestamptz,
  ADD COLUMN onboarding_website_id uuid,
  ADD CONSTRAINT users_onboarding_step_check CHECK (onboarding_step BETWEEN 1 AND 4),
  ADD CONSTRAINT users_onboarding_data_object_check CHECK (jsonb_typeof(onboarding_data) = 'object'),
  ADD CONSTRAINT users_onboarding_status_check CHECK (onboarding_status IN ('pending', 'complete')),
  ADD CONSTRAINT users_onboarding_completion_check CHECK (
    (onboarding_status = 'pending' AND onboarding_completed_at IS NULL AND onboarding_website_id IS NULL)
    OR (onboarding_status = 'complete' AND onboarding_completed_at IS NOT NULL AND onboarding_website_id IS NOT NULL)
  ),
  ADD CONSTRAINT users_onboarding_website_fk FOREIGN KEY (onboarding_website_id) REFERENCES public.websites (id) ON UPDATE RESTRICT ON DELETE RESTRICT;

CREATE INDEX customer_plan_assignments_plan_key_idx ON public.customer_plan_assignments (plan_key);

-- Existing customers receive the default entitlement without changing any valid assignment.
INSERT INTO public.customer_plan_assignments (user_id, plan_key)
SELECT id, 'free' FROM public.users WHERE platform_role = 'client'
ON CONFLICT (user_id) DO NOTHING;

-- Existing owners have already completed the first-site step; retain their website and bypass onboarding.
WITH existing_owner_website AS (
  SELECT DISTINCT ON (membership.user_id) membership.user_id, membership.website_id, website.created_at
  FROM public.website_memberships AS membership
  JOIN public.websites AS website ON website.id = membership.website_id
  JOIN public.users AS customer ON customer.id = membership.user_id AND customer.platform_role = 'client'
  WHERE membership.role = 'owner'
  ORDER BY membership.user_id, website.created_at, website.id
)
UPDATE public.users AS customer
SET onboarding_status = 'complete',
    onboarding_completed_at = existing.created_at,
    onboarding_website_id = existing.website_id
FROM existing_owner_website AS existing
WHERE customer.id = existing.user_id;

CREATE FUNCTION public.assign_free_plan_to_new_customer() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.platform_role = 'client' THEN
    INSERT INTO public.customer_plan_assignments (user_id, plan_key)
    VALUES (NEW.id, 'free')
    ON CONFLICT (user_id) DO NOTHING;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER users_assign_free_plan_after_insert
AFTER INSERT ON public.users
FOR EACH ROW EXECUTE FUNCTION public.assign_free_plan_to_new_customer();

CREATE TABLE public.customer_website_creation_requests (
  user_id uuid NOT NULL,
  request_fingerprint text NOT NULL,
  website_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT customer_website_creation_requests_pk PRIMARY KEY (user_id, request_fingerprint),
  CONSTRAINT customer_website_creation_requests_fingerprint_check CHECK (request_fingerprint ~ '^[0-9a-f]{64}$'),
  CONSTRAINT customer_website_creation_requests_user_fk FOREIGN KEY (user_id) REFERENCES public.users (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT customer_website_creation_requests_website_fk FOREIGN KEY (website_id) REFERENCES public.websites (id) ON UPDATE RESTRICT ON DELETE RESTRICT
);

CREATE INDEX customer_website_creation_requests_website_idx ON public.customer_website_creation_requests (website_id);
