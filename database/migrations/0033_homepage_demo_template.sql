CREATE TABLE public.platform_homepage_settings (
  setting_key text PRIMARY KEY CHECK (setting_key = 'demo_template_id'),
  setting_value text NOT NULL CHECK (setting_value IN ('modern-editorial','premium-coffee','minimal-cafe','artisan-roastery','contemporary-bistro','ethiopian-heritage')),
  updated_by_user_id uuid REFERENCES public.users(id),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
INSERT INTO public.platform_homepage_settings(setting_key, setting_value) VALUES ('demo_template_id', 'modern-editorial');
CREATE TABLE public.platform_homepage_setting_audit_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_user_id uuid NOT NULL REFERENCES public.users(id),
  previous_value text NOT NULL,
  new_value text NOT NULL,
  reason text NOT NULL CHECK (length(trim(reason)) BETWEEN 1 AND 500),
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX platform_homepage_setting_audit_recent ON public.platform_homepage_setting_audit_events(occurred_at DESC, id DESC);
