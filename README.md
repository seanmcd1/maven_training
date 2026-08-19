# maven_training

Cross-site fleet visibility: one rollup, one report, one alert path across every site.

Multi-site customers currently run one dashboard per site and stitch the numbers
together by hand. This service does the stitching: it normalises telemetry from
every site into a standardised metric set, rolls it up into a single fleet view,
detects incidents as they appear, and generates the shift report that was
previously assembled manually twice a day.

## Quick start

```bash
npm install
npm start            # http://localhost:3000
```

Open <http://localhost:3000> for the cross-site dashboard. The viewer selector at
the top switches permission scope, which is how you see the site-scoping rules
take effect.

```bash
npm test             # 59 tests
npm run typecheck
```

## API

Every endpoint requires an `x-viewer-id` header. All accept optional `siteIds`
(comma separated), `from` and `to` (ISO-8601) query parameters.

| Endpoint | Purpose |
| --- | --- |
| `GET /` | Cross-site dashboard with filtering and drilldown |
| `GET /api/fleet/overview` | Fleet totals plus per-site standardised metrics |
| `GET /api/fleet/sites/:siteId` | Single-site drilldown with its incidents |
| `GET /api/incidents` | Severity-ranked incidents across the scope |
| `GET /api/reports/shift` | Shift report as JSON, or `?format=md` for Markdown |
| `GET /api/exports/fleet.csv` | CSV export (requires the export grant) |
| `GET /api/health` | Liveness, no authentication |

```bash
curl -H "x-viewer-id: pw-ops-lead" localhost:3000/api/fleet/overview
curl -H "x-viewer-id: pw-ops-lead" "localhost:3000/api/reports/shift?format=md"
```

## Seeded viewers

| Viewer | Sites | Export |
| --- | --- | --- |
| `internal-operator` | all | yes |
| `pw-ops-lead` | `pw-oak`, `pw-tac`, `pw-phx` | yes |
| `pw-site-oakland` | `pw-oak` | no |
| `ml-ops-lead` | `ml-chi`, `ml-atl` | yes |

## Layout

```
src/metrics/standardMetrics.ts   Standardised metric definitions (the single source of truth)
src/aggregation/fleetRollup.ts   Robot-weighted cross-site rollup
src/incidents/incidentDetector.ts  Pure, deterministic incident rules
src/incidents/alertDispatcher.ts   Deduplicated dispatch with severity escalation
src/reporting/reportBuilder.ts   Shift report (Markdown + JSON)
src/reporting/csvExport.ts       CSV export
src/auth/permissions.ts          Viewer grants and site scoping
src/data/siteRepository.ts       Site registry and telemetry store
src/api/server.ts                HTTP surface
src/api/dashboard.ts             Single-page dashboard
```

See [docs/cross-site-fleet-visibility.md](docs/cross-site-fleet-visibility.md)
for metric definitions, incident rules and design notes.

## Scope

Seeded, in-memory data; no real telemetry ingestion, no persistence, no
production alert channels, and a viewer table standing in for real
authentication. Adding a site means adding an entry to `SITES` — the aggregation,
reporting and alerting code is unchanged by it.
