CREATE TABLE public.generated_template_model_usage (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  provider text NOT NULL CHECK (provider = 'gemini'),
  model_id text NOT NULL,
  succeeded boolean NOT NULL,
  attempted_at timestamptz NOT NULL,
  succeeded_at timestamptz,
  CHECK ((succeeded AND succeeded_at IS NOT NULL) OR (NOT succeeded AND succeeded_at IS NULL))
);

CREATE INDEX generated_template_model_usage_model_attempted_idx
  ON public.generated_template_model_usage (model_id, attempted_at DESC);

GRANT SELECT, INSERT ON public.generated_template_model_usage TO habesha_sites_app;

CREATE TABLE public.generated_template_model_api_calls (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  provider text NOT NULL CHECK (provider = 'gemini'),
  model_id text NOT NULL,
  succeeded boolean NOT NULL,
  input_tokens bigint CHECK (input_tokens IS NULL OR input_tokens >= 0),
  output_tokens bigint CHECK (output_tokens IS NULL OR output_tokens >= 0),
  thinking_tokens bigint CHECK (thinking_tokens IS NULL OR thinking_tokens >= 0),
  total_tokens bigint CHECK (total_tokens IS NULL OR total_tokens >= 0),
  attempted_at timestamptz NOT NULL
);

CREATE INDEX generated_template_model_api_calls_model_attempted_idx
  ON public.generated_template_model_api_calls (model_id, attempted_at DESC);

GRANT SELECT, INSERT ON public.generated_template_model_api_calls TO habesha_sites_app;
