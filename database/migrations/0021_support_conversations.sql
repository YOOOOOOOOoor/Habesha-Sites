ALTER TABLE public.customer_plan_entitlements
  ADD CONSTRAINT customer_plan_entitlements_registered_priority_support_check
  CHECK (feature_key <> 'priority_support' OR jsonb_typeof(value) = 'boolean');

ALTER TABLE public.customer_notifications DROP CONSTRAINT customer_notifications_notification_type_check;
ALTER TABLE public.customer_notifications ADD CONSTRAINT customer_notifications_notification_type_check
  CHECK (notification_type IN ('team_invitation_received','team_invitation_accepted','team_invitation_expired','team_invitation_revoked','team_member_role_changed','team_member_removed','support_admin_reply','support_status_changed','plan_request_decided','payment_approved','payment_rejected','website_published','publication_approved','publication_rejected'));

INSERT INTO public.customer_plan_entitlements(plan_key, feature_key, value)
SELECT plan_key, 'priority_support', 'false'::jsonb FROM public.customer_plans
ON CONFLICT (plan_key, feature_key) DO NOTHING;

ALTER TABLE public.customer_plan_entitlement_overrides
  ADD CONSTRAINT customer_plan_entitlement_overrides_registered_priority_support_check
  CHECK (feature_key <> 'priority_support' OR jsonb_typeof(value) = 'boolean');

CREATE TABLE public.support_conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_user_id uuid NOT NULL REFERENCES public.users(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  website_id uuid REFERENCES public.websites(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  category text NOT NULL CHECK (category IN ('account','website','billing','technical','other')),
  subject text NOT NULL CHECK (length(btrim(subject)) BETWEEN 3 AND 160),
  idempotency_key uuid,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','in_progress','waiting_for_customer','resolved','closed')),
  assigned_admin_user_id uuid REFERENCES public.users(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  last_message_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE UNIQUE INDEX support_conversations_customer_idempotency_idx ON public.support_conversations(customer_user_id,idempotency_key) WHERE idempotency_key IS NOT NULL;
CREATE INDEX support_conversations_customer_list_idx ON public.support_conversations(customer_user_id, updated_at DESC, id DESC);
CREATE INDEX support_conversations_queue_idx ON public.support_conversations(status, last_message_at, id) WHERE status NOT IN ('resolved','closed');
CREATE INDEX support_conversations_category_idx ON public.support_conversations(category, status, last_message_at);

CREATE TABLE public.support_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES public.support_conversations(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  sender_user_id uuid NOT NULL REFERENCES public.users(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  sender_type text NOT NULL CHECK (sender_type IN ('customer','admin')),
  body text NOT NULL CHECK (length(btrim(body)) BETWEEN 1 AND 10000),
  idempotency_key uuid,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT support_messages_conversation_idempotency_unique UNIQUE(conversation_id, idempotency_key)
);
CREATE INDEX support_messages_history_idx ON public.support_messages(conversation_id, created_at, id);
