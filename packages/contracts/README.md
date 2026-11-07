# Shared API contracts

The contracts workspace is framework-independent. It may depend on Zod, but it does not depend on Express, React, PostgreSQL, or browser APIs.

## Response shapes

Successful JSON responses use `{ "success": true, "data": ..., "message"?: "..." }`. Service results inside the API remain plain domain values; controllers add this envelope only at an HTTP response boundary.

Errors use `{ "success": false, "message": "...", "code": "...", "details"?: [...], "requestId"?: "..." }`. Each validation detail contains a `source` (`body`, `params`, or `query`), a string-array `path`, a machine-readable `code`, and a safe `message`. Errors must not contain stack traces, SQL details, credentials, or other internal data.

Request schemas are parsed at the Express boundary with `validateRequest`. Parsed values are stored in `response.locals.validated`; schema failures return HTTP 400 with code `VALIDATION_FAILED`. The server remains authoritative even when the same schema is used by the web workspace.

Public website data is defined once in `PublicWebsiteDataSchema`; its TypeScript type is inferred from that schema and shared by API and renderer.
