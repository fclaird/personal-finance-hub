# Finance Hub — localhost API map (Icarus / agents)

Base: `https://127.0.0.1:3000` (or Electron `3049`). When `FINANCE_HUB_API_KEY` is set, send `Authorization: Bearer <key>` or `x-finance-hub-key`.

**Chinese wall:** agents may use **read/analytics** and **local-only writes**. There are **no** broker order endpoints. Do not add any.

## Read / analytics (MCP-safe GET)

| Route | Purpose |
|---|---|
| `/api/option-risk` | Live undefined-risk / naked / Δ / DTE / assignment / margin |
| `/api/option-situations` | Linked situations + net premium (`?format=csv`) |
| `/api/strategy-realized` | Closed-book realized G/L by strategy + underlying (`?period=all\|ytd\|YYYY&format=csv`) |
| `/api/strategy-trades` | Classified TRADE ledger (`?category=&format=csv`) |
| `/api/alerts/events` | Persisted alert events |
| `/api/alerts/rules` | Rule list (GET) |
| `/api/positions` | Latest snapshots + option marks |
| `/api/exposure` | Underlying exposure rollup. The fortress simulator reads this only when a person copies share counts. It does not add an order route or a write. |
| `/api/fortress/adjusted-returns` | Yahoo chart adjclose for 1 to 12 tickers plus a benchmark (`?symbols=&benchmark=SPY`). Cached as provider `yahoo-adjusted`. Does not write `price_points` and does not place orders. |
| `/api/allocation` | Allocation |
| `/api/reports` | Period P&L / realized, with taxable vs tax-sheltered splits (`?taxYear=&format=csv`) |
| `/api/reports/continuity` | Printable family continuity snapshot |
| `/api/household/summary` | Household net worth strip and 7–14 day book catalysts |
| `/api/family` | Family / Kids sleeves for Rorie, Peyton, and the Vanguard 529 |
| `/api/connections/health` | Data-freshness list and account inventory |
| `/api/quotes` | Quotes |
| `/api/performance` | Performance |
| `/api/accounts` | Accounts |
| `/api/health` | Liveness |
| `/api/real-estate` | Owned-property values, loan, equity, and the Main-flavor net-worth strip |
| `/api/strategy-lab/chain` | Full option chain for Strategy Lab (`?symbol=&refresh=1`). Schwab, then Cboe delayed. Read only |
| `/api/strategy-lab/snapshots` | List saved lab snapshots for a symbol (`?symbol=`). One row (`?id=`) includes the scenario, compact quotes, and provenance. The id is stable so a future journal entry can cite it. Local SQLite only. Not on the MCP allowlist |
| `/api/strategy-lab/book` | Open equity and option legs for the Strategy Lab picker, with cost basis and fill dates reconstructed from local positions and `broker_transactions`. Local SQLite only. Not on the MCP allowlist |
| `/api/screener` | Screener rows with a source and as-of on every figure, plus SQLite-cached FY+1E consensus (FMP annual, Yahoo `earningsTrend` fallback) and clearly labeled Implied FCF (modeled). Missing consensus hydrates in a bounded background pass. `?format=csv&window=1y` exports stored rows. Read only. Not on the MCP allowlist |
| `/api/charts/candles` | Daily or intraday OHLCV for one ticker (`?symbol=&interval=1d\|1wk\|1mo\|5m\|15m\|60m`). Yahoo chart, cached in SQLite. Read only. Not on the MCP allowlist |
| `/api/charts/overlay` | Open option strikes and expiries for one underlying (`?symbol=`), plus cached float or shares outstanding when a fundamentals snapshot has it. Read only. Not on the MCP allowlist |
| `/api/charts/drawings` | Saved chart drawings for one ticker (`?symbol=`). Local SQLite only. Not on the MCP allowlist |
| `/api/charts/prefs` | Saved Charts prefs blob (indicators, interval, list, and the other chart controls). Local SQLite only. Not on the MCP allowlist |
| `/api/charts/patterns/alerts` | Currently valid Book chart-pattern alerts (`confirmed_closed_at` empty and not dismissed for today ET). Optional `?symbol=&interval=` also returns cached daily/weekly patterns. Local SQLite only. Not on the MCP allowlist |
| `/api/terminal/company-overview` | Aggregated company overview for one ticker (`?symbol=`): Schwab profile, Yahoo quoteSummary, SEC TTM + recent filings, Finnhub earnings/peers. Upcoming EPS/revenue estimates fill from Yahoo `earningsTrend` 0q or FMP annual consensus when local/Finnhub prints are blank. Includes a cached 2-source `valuationCheck` of Yahoo vs FMP Market Cap / EV / shares and Yahoo EV−Market Cap vs SEC (or Yahoo/FMP) net debt. Slow providers time out independently. Read only. Not on the MCP allowlist |
| `/api/terminal/company-financials` | Cached SEC EDGAR XBRL annual and quarterly financial series for one ticker (`?symbol=`), plus Finnhub EPS actual vs estimate and SQLite-cached forward consensus (FMP annual + Yahoo quarterly). Implied FCF (modeled) is Consensus Rev × trailing SEC FCF margin, never Street FCF consensus. SQLite cache keyed by CIK with stale-while-revalidate. Read only. Not on the MCP allowlist |
| `/api/terminal/company-benchmarks` | Daily closes for Company/Compare chart overlays (`?symbols=SPY,QQQ,AGG`). Reuses the Yahoo/Schwab candle cache. Fetch only when a benchmark is toggled on. Read only. Not on the MCP allowlist |
| `/api/terminal/company-compare` | Batched overview (including `valuationCheck`), financials, and daily closes for `/compare?symbols=` (1 to 4 tickers). Read only. Not on the MCP allowlist |

Other `GET /api/*` pages (terminal, dividends, earnings, taxonomy, …) are also read-only.

## Local writes (SQLite / sync — not broker orders)

These change **local** data or pull **reads** from Schwab. They do **not** place trades.

| Route | Purpose |
|---|---|
| `POST /api/schwab/sync` | Holdings / quotes refresh |
| `POST /api/schwab/transactions/sync` | Pull TRADE history |
| `POST /api/strategy-trades/reclassify` | Re-bucket + rebuild situations |
| `POST /api/option-situations` | Propose / refresh auto-links |
| `PATCH /api/option-situations/:id` | Confirm or reject a link |
| `POST /api/alerts/run` | Evaluate rules → local events |
| `POST /api/alerts/rules` | Enable/disable local rules |
| `POST /api/real-estate/valuations` | Save one reading, or a month of readings for both properties |
| `POST /api/real-estate/loans` | Save Crownsville loan terms on the existing loan row |
| `POST /api/real-estate/loan-payments` | Log one mortgage payment, or a JSON array of them |
| `PATCH /api/real-estate/loan-payments` | Replace one logged payment by id |
| `DELETE /api/real-estate/loan-payments` | Delete one logged payment by id |
| `POST /api/real-estate/loan-balances` | Save a mortgage statement balance |
| `POST /api/real-estate/refresh` | Download the FHFA house-price index and rebuild official values |
| `POST /api/strategy-lab/snapshots` | Save a Strategy Lab scenario after the localStorage parser accepts it, plus compact quotes and provenance. Local SQLite only. Not on the MCP allowlist |
| `DELETE /api/strategy-lab/snapshots?id=` | Delete one snapshot by its stable id |
| `POST /api/screener` | Local Screener writes only: refresh cited figures, add a ticker, save a screen, or edit a war-exposure rating and its source URL. No broker orders |
| `PUT /api/charts/drawings` | Replace the drawing document for one ticker. Local SQLite only. No broker orders |
| `PUT /api/charts/prefs` | Replace the Charts prefs blob. Local SQLite only. No broker orders |
| `GET /api/charts/watchlist` | Symbols on the chart watchlist. Local SQLite only. Not on the MCP allowlist |
| `POST /api/charts/watchlist` | Add one symbol to the chart watchlist. Local SQLite only. No broker orders |
| `DELETE /api/charts/watchlist?symbol=` | Remove one symbol from the chart watchlist. Local SQLite only |
| `POST /api/charts/patterns/alerts` | Dismiss a Book pattern alert for today ET (`dismiss-today`) or permanently close that setup (`confirm-close`). Local SQLite only. No broker orders |

After a successful Schwab holdings sync, the hub may POST a phone-chart snapshot to `PHONE_CHARTS_URL` (a Cloudflare Pages host, not this app). The push is skipped unless `PHONE_CHARTS_URL` and `PHONE_CHARTS_TOKEN` are both set. The body is size buckets, strike side, watchlist symbols, live quotes, candles refreshed on the desktop path, desktop chart drawings for those symbols, and the MA ribbon from the Charts prefs blob. It has no order route, no contract counts, and no account ids. A failed push does not fail the sync. The hub scheduler polls `GET /api/push/sync-request` (a read) and pushes one KV bundle at most every 5 minutes during the regular session, every 3 hours otherwise, or immediately when the phone set that flag. A holdings sync by itself does not write KV. Drawings ride inside that same bundle. See `apps/phone-charts/ACCESS.md`.

`POST /api/real-estate/valuations` accepts one reading or a batch. Auth matches other hub routes: open on localhost, or `Authorization: Bearer <FINANCE_HUB_API_KEY>` / `x-finance-hub-key` when that key is set. No flavor cookie is required (the route defaults to Main). A `fh_flavor` cookie of `rorie` or `peyton` returns 404. These POSTs are local SQLite writes. They are not on the read-only MCP allowlist.

```json
{
  "readings": [
    {
      "propertyId": "re_cortland",
      "asOf": "2026-10-06",
      "valueUsd": 250000,
      "lowUsd": 240000,
      "highUsd": 265000,
      "source": "manual_avm",
      "sourceDetail": "zillow",
      "sourceUrl": "https://www.zillow.com/homedetails/..."
    },
    {
      "propertyId": "re_cortland",
      "asOf": "2026-10-06",
      "valueUsd": 255000,
      "source": "manual_avm",
      "sourceDetail": "redfin",
      "sourceUrl": "https://www.redfin.com/..."
    },
    {
      "propertyId": "re_crownsville",
      "asOf": "2026-10-06",
      "valueUsd": 900000,
      "source": "manual_avm",
      "sourceDetail": "realtor",
      "sourceUrl": "https://www.realtor.com/..."
    }
  ]
}
```

`source` is `manual_avm`, `appraisal`, `assessor`, or `purchase`. A public estimate needs `sourceDetail` (`zillow`, `redfin`, `realtor`, or another named source). `lowUsd` and `highUsd` are optional. The same property, date, source, and source detail updates the existing row. `purchase` and `assessor` are reference points and do not set the official value. An appraisal does, once it is newer than the latest month that has two different estimate sources. County figures stay reference-only.

Official value for a month is the median of the distinct estimate sources in that month (the average when there are two). Months with fewer than two sources step from the last official value by the FHFA all-transactions index for Youngstown–Warren (place `49660`) or Baltimore–Columbia–Towson (place `12580`). Cortland is 3131 McCleary Jacoby Rd plus the side lot at 3210; 3141 is only the mailing address.

`POST /api/real-estate/loans` updates the existing Crownsville loan. It does not insert a second loan. Rate may be a decimal (`0.065`) or a percent (`6.5`). `firstPaymentDate` and `startDate` are the same field. Leave `monthlyEscrow` and `extraPrincipal` out of the JSON to keep the stored values. Until original principal, rate, term, first payment date, and the monthly principal-and-interest payment are all present, the balance stays the owner estimate and is not amortized.

The numbers in the examples show the JSON shape. They are not the Crownsville note.

```json
{
  "propertyId": "re_crownsville",
  "lender": "Servicer name",
  "originalPrincipal": 500000,
  "interestRate": 6.5,
  "termMonths": 360,
  "firstPaymentDate": "2024-07-01",
  "monthlyPayment": 3160.34,
  "monthlyEscrow": 450,
  "extraPrincipal": 80
}
```

`POST /api/real-estate/loan-payments` accepts one payment or `{ "propertyId", "payments": [ ... ] }` (up to 600). The same property and `paidOn` updates that row. Send `principal` and `interest` together to keep a statement split. Omit them and send `totalPaid` plus `paidOn` to split the draft from the terms; that row is marked `computed`. Planned escrow is taken from the terms only when the total covers principal-and-interest plus escrow. Anything above that is extra principal. `balanceAfter` is optional and, when set, is a statement balance.

```json
{
  "propertyId": "re_crownsville",
  "payments": [
    { "paidOn": "2024-07-01", "totalPaid": 3690.34, "notes": "July draft" },
    {
      "paidOn": "2024-08-01",
      "totalPaid": 3690.34,
      "principal": 612.1,
      "interest": 2548.24,
      "escrow": 450,
      "extraPrincipal": 80,
      "balanceAfter": 499307.9,
      "notes": "August statement"
    }
  ]
}
```

`PATCH /api/real-estate/loan-payments` uses the same payment fields plus `id`. `DELETE /api/real-estate/loan-payments` accepts `{ "id": "repay_..." }` or `?id=`. The balance used for equity and net worth is the latest statement balance, otherwise the amortized balance from the terms and logged payments (including the standing extra), otherwise the owner estimate. These POSTs stay off the read-only MCP allowlist.

## Auth / OAuth (browser only)

`/api/schwab/start`, `/api/schwab/callback`, `/api/x/oauth/*` — connect accounts. Not for agents to “trade.”

## Broker trade / orders

**None.** Schwab Trader `/orders` and `/previewOrder` are blocked in `schwabFetch` unless `FINANCE_HUB_ALLOW_BROKER_ORDERS=1` (must stay unset).

## MCP stub

`apps/finance-hub/mcp/readonly-hub.mjs` — allowlisted GET proxy. See `docs/icarus/READONLY_MCP.md`.
