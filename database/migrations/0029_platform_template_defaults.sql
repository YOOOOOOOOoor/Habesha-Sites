CREATE TABLE public.platform_template_defaults (
  template_id text PRIMARY KEY CHECK (template_id IN (
    'modern-editorial','premium-coffee','minimal-cafe','artisan-roastery','contemporary-bistro','ethiopian-heritage'
  )),
  content jsonb NOT NULL CHECK (jsonb_typeof(content) = 'object'),
  revision bigint NOT NULL DEFAULT 1 CHECK (revision > 0),
  created_by_admin_user_id uuid REFERENCES public.users(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  updated_by_admin_user_id uuid REFERENCES public.users(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE TABLE public.platform_template_media (
  id uuid PRIMARY KEY,
  template_id text NOT NULL CHECK (template_id IN (
    'modern-editorial','premium-coffee','minimal-cafe','artisan-roastery','contemporary-bistro','ethiopian-heritage'
  )),
  storage_key text NOT NULL UNIQUE CHECK (storage_key ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(jpg|png)$'),
  media_type text NOT NULL CHECK (media_type IN ('image/jpeg','image/png')),
  width integer NOT NULL CHECK (width > 0),
  height integer NOT NULL CHECK (height > 0),
  size_bytes bigint NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 5242880),
  original_filename text,
  created_by_admin_user_id uuid NOT NULL REFERENCES public.users(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (template_id,id)
);

CREATE INDEX platform_template_media_template_recent_idx
  ON public.platform_template_media(template_id,created_at DESC,id DESC);
