# Web client on Vercel, API on Render (staging)

The browser talks to one origin, the Vercel domain. Vercel serves the built web client and proxies
(external rewrites in `vercel.json`) everything Express owns to `https://habesha-sites-staging.onrender.com`.
`npm run test:vercel` checks `vercel.json` against what Express sends.

Below, `https://<vercel-domain>` is the project's Vercel production domain (for example
`https://habesha-sites.vercel.app`, or a custom domain). Use the production domain, not a preview
deployment URL: CORS_ORIGIN accepts one origin, so sign-in and other POSTs fail on preview URLs.

## What goes where

| Path | Served by | Why |
| --- | --- | --- |
| `/api/*` | Render | API |
| `/site/*` | Render | Public websites are server-rendered from Render's own client build |
| `/media/*` | Render | Images from storage or a redirect to Cloudinary |
| `/admin`, `/admin/*` | Render | Express answers 404 (the not-found page) to anyone who is not a signed-in administrator, `/admin/login` to everyone. A static host cannot check the session |
| `/robots.txt`, `/sitemap.xml` | Render | Generated from published websites |
| `/assets/*` | Vercel, falling back to Render | Vercel's own build first. Pages rendered on Render (`/site/*`, `/admin`) link Render's build, whose hashed files Vercel may not have; Vercel only applies a rewrite when it has no file at that path |
| `/templates`, `/customer/login`, `/customer/register` (with or without a trailing `/`) | Vercel, 301 | As Express did |
| everything else | Vercel, `index.html` | Client application |

Vercel sends the helmet headers Express sent (CSP and the others) on the pages and files it serves itself.
Proxied responses keep the headers Express sets. Hashed `/assets` are cached for a year. Other client files
are revalidated on every load (`no-cache`).

Render still builds the web client (`npm run build:deploy`), because `/site` and `/admin` are rendered there.

## Proxy headers (backend)

Vercel replaces `X-Forwarded-For` with the visitor's address, then Render's own proxies append theirs. So:

- `req.ip` (rate limits): correct when `TRUSTED_PROXY_HOPS` equals the number of entries in `X-Forwarded-For`
  as the app receives it. On Render alone that was 3. With Vercel in front it should be **4** (visitor,
  Vercel's egress address, then Render's two inner hops; the socket peer is the last hop). Confirm it with
  the debug log before relying on it (see below).
- `req.secure`: Express reads the first `X-Forwarded-Proto` value from a trusted peer. It is `https` from
  Vercel, and Vercel reaches Render over HTTPS, so production sign-in's HTTPS check passes.
- Origin check (`validateUnsafeRequestOrigin`) and CORS: the browser's `Origin` is the Vercel domain, and
  Vercel passes it through, so `CORS_ORIGIN` must be `https://<vercel-domain>`.
- `Host` vs `X-Forwarded-Host`: upstream, `Host` is Render's own host name and `X-Forwarded-Host` is the
  Vercel domain. The app does not build URLs from either: links and redirects use `CORS_ORIGIN`,
  `PUBLIC_SITE_ORIGIN` and `CUSTOMER_APP_URL`. The one place that compared against `Host` (the analytics
  referrer filter) now also treats the `CORS_ORIGIN` host as internal.
- Cookies are set without a `Domain`, so the browser keeps them for the Vercel domain.

**Direct access to Render.** `habesha-sites-staging.onrender.com` stays reachable. With 4 trusted hops, a
caller that goes to Render directly can set the address the rate limiter sees (one more `X-Forwarded-For`
entry is trusted than Render adds). Same-origin protections are unaffected (the Origin check still requires
the Vercel origin). Closing that needs Render to accept only Vercel's traffic, for example a shared-secret
request header added by Vercel (vercel.json `routes` with `transforms`) and checked by Express.

### Confirming TRUSTED_PROXY_HOPS

1. On Render set `DEBUG_LOGIN_PROXY_HEADERS=true` (keep `TRUSTED_PROXY_HOPS=4`).
2. Sign in as an administrator through `https://<vercel-domain>/gentesyor/login` (a failed attempt logs too).
3. In Render's logs find the `auth_login_proxy_debug` line:
   - `xForwardedFor`'s first entry should be your own public IP, and `xForwardedForEntries` is the hop count
     to use. `ip` should then equal your IP.
   - `secure` should be `true`, `xForwardedHost` and `origin` the Vercel domain, `host` the Render host.
4. If `xForwardedForEntries` is not 4, set `TRUSTED_PROXY_HOPS` to it and repeat. Then set
   `DEBUG_LOGIN_PROXY_HEADERS=false` (the line logs client IPs).

## Google sign-in

The callback is `<origin>/api/v1/auth/google/callback`, where the origin is `GOOGLE_OAUTH_REDIRECT_ORIGIN`,
else `PUBLIC_SITE_ORIGIN`, else `CORS_ORIGIN`. With the Render variables below, register this in
Google Cloud Console (APIs & Services > Credentials > the OAuth client > Authorized redirect URIs):

    https://<vercel-domain>/api/v1/auth/google/callback

and add `https://<vercel-domain>` under Authorized JavaScript origins. Remove the old onrender.com callback
once the Vercel one works.

## Environment variables

### Vercel (Production; also Preview if you use previews)

| Name | Value |
| --- | --- |
| `PUBLIC_SITE_ORIGIN` | `https://<vercel-domain>` (built into the client: public website links) |
| `VITE_API_BASE_URL` | leave unset (the client must call the same-origin `/api/v1`) |

Nothing else: every other `VITE_*` or server variable is not read by the client build. Never put secrets in
Vercel for this project; it only builds static files.

### Render (change, then redeploy: Render's client build also bakes in `PUBLIC_SITE_ORIGIN`)

| Name | New value |
| --- | --- |
| `PUBLIC_SITE_ORIGIN` | `https://<vercel-domain>` |
| `CORS_ORIGIN` | `https://<vercel-domain>` (Origin check, CORS, emailed links, robots.txt and sitemap URLs) |
| `CUSTOMER_APP_URL` | `https://<vercel-domain>` (Owner invitation links) |
| `GOOGLE_OAUTH_REDIRECT_ORIGIN` | unset, or `https://<vercel-domain>` |
| `TRUSTED_PROXY_HOPS` | `4` (confirm as above); `TRUSTED_PROXY_CIDRS` stays empty |
| `DEBUG_LOGIN_PROXY_HEADERS` | `true` while confirming, then `false` |
| `AUTH_COOKIE_SAME_SITE` | unchanged (`lax` is right: the browser sees one origin) |

## Vercel setup, step by step

1. vercel.com > **Add New… > Project** > import the Git repository.
2. **Root Directory**: leave it as the repository root (`./`), where `vercel.json` is.
3. **Framework Preset**: Other. Leave Build Command, Output Directory and Install Command unset (on their
   defaults); `vercel.json` sets them (`npm run build:contracts && npm run build:client`,
   `apps/web/dist/client`, `npm ci`).
4. **Environment Variables**: add `PUBLIC_SITE_ORIGIN` = `https://<vercel-domain>` for Production (and Preview
   if wanted). If the domain is not known yet, deploy once, copy it from the project's **Domains**, add the
   variable, then **Deployments > … > Redeploy**.
5. **Deploy**.
6. **Settings > General > Node.js Version**: 22.x (the repository needs Node 22.12 or later).
7. **Settings > Domains**: note the production domain (add a custom domain here if you use one).
8. On Render, change the variables in the table above; Render redeploys.
9. In Google Cloud Console, add the callback URL and JavaScript origin above.
10. Check:
    - `curl -I https://<vercel-domain>/` shows the `Content-Security-Policy` header.
    - `curl -I https://<vercel-domain>/admin/login` is `404`.
    - `curl -I "https://<vercel-domain>/customer/login?next=x"` is `301` to `/login?next=x`
      (confirm the query string is kept; Vercel does not document it for redirects).
    - `curl https://<vercel-domain>/api/v1/health` answers from the API.
    - A published website under `/site/...` loads with its styles and scripts.
    - Customer sign-in, Google sign-in, an image upload, and an administrator sign-in, then confirm
      `TRUSTED_PROXY_HOPS` from the debug log.

Not verified here: Vercel's request size and time limits on proxied requests. Check a large image upload and
a Gemini template generation (up to 90 seconds) through the Vercel domain.
