CREATE TABLE public.platform_homepage_example_media (
  id uuid PRIMARY KEY,
  storage_key text NOT NULL UNIQUE CHECK (storage_key ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(jpg|png)$'),
  media_type text NOT NULL CHECK (media_type IN ('image/jpeg','image/png')),
  width integer NOT NULL CHECK (width > 0), height integer NOT NULL CHECK (height > 0),
  size_bytes bigint NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 5242880),
  created_by_admin_user_id uuid NOT NULL REFERENCES public.users(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE public.platform_homepage_website_examples (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  display_name text NOT NULL CHECK (length(btrim(display_name)) BETWEEN 1 AND 100),
  website_url text NOT NULL CHECK (website_url ~ '^https?://'),
  preview_media_id uuid NOT NULL REFERENCES public.platform_homepage_example_media(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  description text CHECK (description IS NULL OR length(description) <= 300),
  display_order integer NOT NULL DEFAULT 0 CHECK (display_order >= 0),
  enabled boolean NOT NULL DEFAULT true,
  created_by_admin_user_id uuid NOT NULL REFERENCES public.users(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(), updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX platform_homepage_examples_public_order_idx ON public.platform_homepage_website_examples(display_order,id) WHERE enabled;

UPDATE public.platform_homepage_settings
SET homepage_content=jsonb_set(homepage_content,'{examples}','{"heading":"Explore real business websites"}'::jsonb)
WHERE setting_key='demo_template_id';
