-- Guest orders belong to one published website. Item snapshots retain order
-- history independently of later product edits or removal.
ALTER TABLE public.engagement_operation_limits
  DROP CONSTRAINT engagement_operation_limits_operation_check,
  ADD CONSTRAINT engagement_operation_limits_operation_check
    CHECK (operation IN ('analytics_track','review_submit','support_create','support_reply','order_create'));

CREATE TABLE public.website_orders (
  id uuid PRIMARY KEY,
  website_id uuid NOT NULL,
  public_reference text NOT NULL,
  idempotency_key uuid NOT NULL,
  request_hash char(64) NOT NULL CHECK (request_hash ~ '^[0-9a-f]{64}$'),
  customer_name text NOT NULL,
  customer_phone text NOT NULL,
  customer_city text NOT NULL,
  customer_area text,
  fulfillment text NOT NULL,
  delivery_address text,
  customer_note text,
  status text NOT NULL DEFAULT 'new',
  currency char(3) NOT NULL DEFAULT 'ETB',
  payment_method text NOT NULL,
  payment_instructions text,
  subtotal numeric(12,2) NOT NULL,
  delivery_fee numeric(12,2) NOT NULL DEFAULT 0,
  delivery_fee_configured boolean NOT NULL DEFAULT false,
  total numeric(12,2) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT website_orders_reference_check CHECK (public_reference ~ '^HS-[A-F0-9]{16}$'),
  CONSTRAINT website_orders_name_check CHECK (char_length(btrim(customer_name)) BETWEEN 2 AND 120),
  CONSTRAINT website_orders_phone_check CHECK (char_length(btrim(customer_phone)) BETWEEN 7 AND 32),
  CONSTRAINT website_orders_city_check CHECK (char_length(btrim(customer_city)) BETWEEN 2 AND 100),
  CONSTRAINT website_orders_area_check CHECK (customer_area IS NULL OR char_length(btrim(customer_area)) <= 120),
  CONSTRAINT website_orders_fulfillment_check CHECK (fulfillment IN ('delivery','pickup')),
  CONSTRAINT website_orders_address_check CHECK ((fulfillment='delivery' AND delivery_address IS NOT NULL AND char_length(btrim(delivery_address)) BETWEEN 1 AND 500) OR (fulfillment='pickup' AND delivery_address IS NULL)),
  CONSTRAINT website_orders_note_check CHECK (customer_note IS NULL OR char_length(btrim(customer_note)) <= 1000),
  CONSTRAINT website_orders_status_check CHECK (status IN ('new','confirmed','fulfilled','cancelled')),
  CONSTRAINT website_orders_currency_check CHECK (currency='ETB'),
  CONSTRAINT website_orders_payment_method_check CHECK ((payment_method='cash_on_delivery' AND fulfillment='delivery') OR (payment_method='cash_on_pickup' AND fulfillment='pickup') OR payment_method='manual_transfer'),
  CONSTRAINT website_orders_payment_instructions_check CHECK (payment_instructions IS NULL OR char_length(payment_instructions) <= 1200),
  CONSTRAINT website_orders_amounts_check CHECK (subtotal >= 0 AND delivery_fee >= 0 AND total = subtotal + delivery_fee),
  CONSTRAINT website_orders_website_id_id_unique UNIQUE (website_id,id),
  CONSTRAINT website_orders_public_reference_unique UNIQUE (public_reference),
  CONSTRAINT website_orders_idempotency_unique UNIQUE (website_id,idempotency_key),
  CONSTRAINT website_orders_website_fk FOREIGN KEY (website_id) REFERENCES public.websites(id) ON UPDATE RESTRICT ON DELETE RESTRICT
);

CREATE TABLE public.website_order_items (
  id uuid PRIMARY KEY,
  website_id uuid NOT NULL,
  order_id uuid NOT NULL,
  product_id uuid,
  product_name text NOT NULL,
  unit_price numeric(12,2) NOT NULL,
  quantity integer NOT NULL,
  line_subtotal numeric(12,2) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT website_order_items_name_check CHECK (char_length(btrim(product_name)) BETWEEN 1 AND 160),
  CONSTRAINT website_order_items_amount_check CHECK (unit_price >= 0 AND quantity BETWEEN 1 AND 99 AND line_subtotal = unit_price * quantity),
  CONSTRAINT website_order_items_website_order_fk FOREIGN KEY (website_id,order_id) REFERENCES public.website_orders(website_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT
);

CREATE INDEX website_orders_inbox_idx ON public.website_orders(website_id,created_at DESC,id DESC);
CREATE INDEX website_orders_status_idx ON public.website_orders(website_id,status,created_at DESC,id DESC);
CREATE INDEX website_order_items_order_idx ON public.website_order_items(website_id,order_id,created_at,id);

GRANT SELECT, INSERT ON public.website_orders TO habesha_sites_app;
GRANT UPDATE (status,updated_at) ON public.website_orders TO habesha_sites_app;
GRANT SELECT, INSERT ON public.website_order_items TO habesha_sites_app;
