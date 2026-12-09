ALTER TABLE public.website_analytics_events
  ADD COLUMN menu_category_id text,
  ADD COLUMN menu_item_id text,
  ADD COLUMN menu_item_name text;

CREATE INDEX website_analytics_menu_item_reporting_idx
  ON public.website_analytics_events(website_id, menu_category_id, menu_item_id, occurred_at DESC)
  WHERE menu_item_id IS NOT NULL;
