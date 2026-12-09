# Phone charts — Cloudflare Access

The phone app is a Cloudflare Pages site on a free `*.pages.dev` hostname. The Mac Bridge pushes a snapshot to it. The phone never connects to the Mac.

You sign up and log in to Cloudflare yourself. Nothing in this repo can do that.

## Deploy

1. Create a Cloudflare account and log in with `npx wrangler login` from `apps/phone-charts`.
2. Create the KV namespace: `npx wrangler kv namespace create PHONE`. Put the printed id in `wrangler.toml` as `kv_namespaces.PHONE.id`.
3. Build and deploy: `npm install && npm run build && npx wrangler pages deploy dist --project-name phone-charts`. Note the `https://….pages.dev` URL.
4. Set the Pages secret to a long random string: `npx wrangler pages secret put PHONE_CHARTS_TOKEN --project-name phone-charts`.

## Access (email one-time code)

5. In Cloudflare Zero Trust, open Access → Applications → Add an application → Self-hosted. The domain is the `*.pages.dev` hostname from step 3. Leave the path empty so the whole site is covered. Session length can stay at the default.
6. Add an Allow policy. Include your email. Set the identity to **One-time PIN**.
7. Add a second policy, **Bypass**, only for the path `/api/push`. The Mac cannot complete an email code. The Pages worker still rejects that path unless the bearer token matches. Do not bypass `/` or `/api/candles`.
8. Open the site in a private window. You should get the Access email code, not the chart. After the code, Add to Home Screen on iOS. The service worker does not cache HTML, `/api/*`, or `/cdn-cgi/*`, so it will not keep the Access challenge.

## Mac env

Set these on the machine that runs the Bridge. Leave them unset and the push stays off.

- `PHONE_CHARTS_URL` — the `https://….pages.dev` origin, no path
- `PHONE_CHARTS_TOKEN` — the same value as the Pages secret
- `PHONE_CHARTS_FLAVOR` — optional: `main` (default), `rorie`, or `peyton`. A sync started from the hub uses that request's flavor cookie instead.

A failed push keeps the last good snapshot and does not fail the Schwab sync.
