# Phone charts — Cloudflare Access

The phone app is a Cloudflare Pages site on a free `*.pages.dev` hostname. The Mac Bridge pushes a snapshot to it and polls for a sync request. The phone never connects to the Mac.

You sign up and log in to Cloudflare yourself. Nothing in this repo can do that.

## Deploy

1. Create a Cloudflare account and log in with `npx wrangler login` from `apps/phone-charts`.
2. Create the KV namespace once: `npx wrangler kv namespace create PHONE`. Put that id in `wrangler.toml`. On a later deploy, keep the id already bound to the Pages project. Do not deploy the placeholder `0000…` id over the live namespace.
3. Build and deploy: `npm install && npm run build && npx wrangler pages deploy dist --project-name phone-charts`.
4. The Pages secret `PHONE_CHARTS_TOKEN` stays the one already set. Change it only with `npx wrangler pages secret put PHONE_CHARTS_TOKEN --project-name phone-charts`.

## Access

5. The self-hosted Access application covers the whole `*.pages.dev` hostname, One-time PIN, your email.
6. Bypass policies, exact paths, nothing else:
   - `/api/push` — existing. Bearer token. The Mac posts the snapshot here.
   - `/api/push/sync-request` — new. Bearer token. The Mac polls this with GET and clears it with DELETE. A prefix bypass of `/api/push` does not include this path.
7. iOS fetches the icon and manifest without the Access cookie when you Add to Home Screen. Bypass these static files only. They contain no positions:
   - `/manifest.webmanifest`
   - `/apple-touch-icon.png`
   - `/icon-180.png`
   - `/icon-192.png`
   - `/icon-512.png`
8. Do not bypass `/`, `/api/snapshot`, `/api/candles`, `/api/brief`, or `/api/sync-request`. The phone calls `/api/sync-request` with the Access cookie. The service worker does not cache HTML, `/api/*`, `/cdn-cgi/*`, or an Access challenge page. `/`, `/index.html`, and `/sw.js` are served with `Cache-Control: no-store` so a Home Screen open can see a new deploy. `/api/brief` returns a public company blurb and headlines for one ticker.

## Mac env

No new variable. Leave these unset and both the push and the sync poll stay off.

- `PHONE_CHARTS_URL` — the `https://….pages.dev` origin, no path
- `PHONE_CHARTS_TOKEN` — the same value as the Pages secret
- `PHONE_CHARTS_FLAVOR` — optional: `main` (default), `rorie`, or `peyton`

The hub scheduler polls about once a minute. That poll only reads. A phone open asks for a sync only when the snapshot is at least 15 minutes old, and another request is ignored for 3 minutes. A disconnected Schwab login is logged and does not fail the hub.

The push is one KV write of a gzip bundle, not one key per symbol. It runs at most every 5 minutes during the regular session and every 3 hours otherwise, and it is skipped when the book, quotes, candles, desktop drawings, and indexed performance have not changed. A phone sync-request pushes immediately. Yahoo fallback values and `/api/brief` caches are rewritten at most every 6 hours. Brief reads stay in isolate memory for five minutes. Desktop drawings, the MA ribbon, and portfolio performance percentages, when present, travel inside that same bundle.

## Old keys

Pushes before this layout left `c:`, `snap:`, and `manifest` keys behind. They are unused. Delete them in batches so the free 1,000 writes/deletes/lists per day still has room:

```
node scripts/delete-legacy-kv.mjs --namespace-id <PHONE id> --budget 400
```

Run that from `apps/phone-charts` again on later days until it prints `none left`.
