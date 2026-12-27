# Performance audit: lightweight transaction summary (CD-012/014/015)

The transaction landing screen now calls `GET /api/overview/summary` (current
amount, count, selection display metadata, optional trend) instead of fetching
the entire Overview model plus a separate trend. Bounded periods use exactly
three scoped SQL queries and do not scan financial history for bounds. All-time
periods still require the earliest event date. `GET /api/planned/summary` returns
only a count and total: manual entries are aggregated in SQL and recurring
occurrence dates are counted without creating or sorting detailed rows. The
full Overview and planned-list endpoints remain unchanged for their own screens.

The wallet catalog endpoint selects only visible wallet metadata needed for
filters and forms. A small, 60-second in-memory metadata-only cache is scoped
to the verified token, invalidated before/after relevant writes and on sign-out.
It is bypassed when the browser reports offline; balances and other financial
amounts are never stored in it.

## Measured locally, no production data

A disposable in-memory PostgreSQL WASM instance (PGlite, installed outside this
repository) was initialized with migrations 0001–0008, including the pending
migration for the audit. Two visible wallets, one income and one expense
category, one label, and synthetic transactions dated across 1,500 days were
seeded in 1,000 / 10,000 / 100,000 row sizes. One bounded month was selected,
wealth cache reset between runs; each timing is the median of three measured
runs after one warm-up. Old workload calls getOverview then getSelectionTrend;
new workload calls getSummary with identical date and selection. Times are local
repository wall-clock, not production network latency. PGlite serializes
queries; do not treat these as a Railway/Neon performance guarantee.

| Synthetic rows | Old DB calls | New DB calls | Old ms | New ms | Old JSON bytes | New JSON bytes |
|---:|---:|---:|---:|---:|---:|---:|
| 1,000 | 8 | 3 | 72 | 6 | 4,172 | 1,248 |
| 10,000 | 8 | 3 | 72 | 25 | 4,409 | 1,309 |
| 100,000 | 8 | 3 | 308 | 19 | 4,505 | 1,341 |

New headline query `EXPLAIN (ANALYZE, BUFFERS)` execution times respectively
0.5, 1.7 and 25.2 ms. Total and category amounts were compared against the full
Overview model and matched in the local database. A separate test with an
800 CZK upcoming expense and 300 CZK outgoing transfer in the selected wallet
matched the planned detail summary (2 entries, -1,100 CZK): 905 versus 28 JSON
bytes.

No database migration was run or index changed on production. Results justify
reducing work on the existing endpoints, not introducing extra indexes or a
snapshot model before production-like measurements. For the next performance
iteration, repeat on a disposable PostgreSQL branch with realistic wallet,
label and recurring-rule distributions, measure p50/p95 including network,
and inspect query plans for long and text-search ranges.
