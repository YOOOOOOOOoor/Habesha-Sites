# Gemini template generation backend

The API uses the official `@google/genai` JavaScript SDK (`2.32.0`) and the Gemini `models.generateContent` method for structured design configuration output. The SDK accepts a model ID string; Google currently documents `gemini-3.8-flash` as a valid model ID for this method.

Set `GEMINI_API_KEY` in the server's local `.env` file or deployment secret store. The API can start without the key, but generation and refinement return a configuration error until it is set. The default model is `gemini-3.8-flash`; set `GEMINI_MODEL` to another supported model ID to override it.

Generation and refinement share a bounded request deadline configured with `GEMINI_REQUEST_TIMEOUT_MS` (default 90000 ms, allowed range 10000–120000 ms). Transient 503, 504, and 429 provider responses receive at most two same-model retries with exponential jittered backoff. SDK retries are disabled so retries cannot multiply; the browser request timeout is 130 seconds, allowing up to 10 seconds for API response handling after the maximum configured deadline.

Generation and refinement are temporary, administrator-only operations at `/api/v1/admin/generated-templates/generate` and `/api/v1/admin/generated-templates/refine`. The backend constrains output to the generated café design configuration schema and validates every response before returning it. It does not persist generated drafts.
