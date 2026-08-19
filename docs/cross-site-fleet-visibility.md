# Cross-site fleet visibility

Reference for the metric definitions, incident rules and permission model.

## Why standardised metrics come first

The original problem was not that the numbers were unavailable. Each site already
had a dashboard. The problem was that the three dashboards did not agree on what
the numbers meant, so combining them required a human to reconcile definitions
every time. Standardising the definitions is therefore the load-bearing part of
this service; the rollup, report and export are all downstream of it.

Sites supply raw telemetry only. Only `src/metrics/standardMetrics.ts` turns raw
telemetry into metrics, so there is exactly one definition of each metric in the
system.

## Metric definitions

All percentages are 0–100, rounded to two decimals so that the API, the report
and the CSV always show the same value.

| Metric | Definition |
| --- | --- |
| `availabilityPct` | Robots able to accept work ÷ total robots. `offline` and `error` are unavailable; `active`, `idle` and `charging` are available. |
| `utilisationPct` | Total `activeSeconds` ÷ (robot count × window length). Measures productive share of available robot-time. |
| `avgBatteryPct` | Mean battery across all robots, robot-weighted. |
| `tasksCompleted` | Sum of tasks completed within the window. |
| `throughputPerHour` | `tasksCompleted` ÷ window hours. |
| `staleHeartbeatCount` | Robots whose last heartbeat predates the window end by more than `staleHeartbeatSeconds`. |

### Availability counts charging robots as available

A charging robot is doing what the system intends. Counting it as unavailable
would make a well-managed fleet that rotates robots through charging look worse
than one that runs batteries flat, which is the opposite of the desired
behaviour.

### Utilisation is measured against robot-time, not robot count

Two robots over one hour is two robot-hours of capacity. If one works the full
hour and the other sits idle, utilisation is 50% — not 100% because "the active
robot was fully busy". This is what makes sites on different shift lengths
comparable.

## Fleet rollup is robot-weighted

Fleet figures are reconstructed from absolute quantities rather than averaged
from per-site percentages. This is the single most common way a hand-stitched
multi-site report goes wrong.

Consider a one-robot site at 100% utilisation and a nine-robot site at 0%:

- Averaging site percentages: `(100 + 0) / 2` = **50%**
- Robot-weighted: 1 busy robot-hour out of 10 available = **10%**

Only the second answer describes the fleet. `aggregateTotals` reverses each
site's percentage back into robot-seconds before summing, and `overviewToCsv`
emits an explicit `FLEET` row so a spreadsheet reader sees the correct total
rather than recomputing it by averaging the column.

## Time handling

Sites report `capturedAt` and `lastHeartbeat` with their own UTC offset. Comparing
those strings directly would order sites by offset rather than by time, so every
timestamp is normalised through `toUtcIso` before comparison. The report then
renders each site's window end in both site-local time and UTC, because the
handover conversation happens in local time while cross-site comparison needs UTC.

Staleness is measured against the snapshot's own capture time rather than wall
clock. A metric computed today over last week's snapshot yields the same answer
it did last week, which is what makes the report reproducible.

### Missing sites are gaps, not zeroes

A site in scope that reported nothing is listed in `sitesWithoutData` and excluded
from totals. Treating it as a zero-availability site would silently drag the fleet
number down and disguise a monitoring failure as a fleet problem. Silence about a
site is itself reported, as a `telemetry_gap` incident.

## Incident rules

Detection is a pure function of a snapshot, with no accumulated state.

| Type | Severity | Trigger |
| --- | --- | --- |
| `robot_error` | critical | Robot reports `error`; carries the error code |
| `robot_offline` | critical | Robot reports `offline` |
| `site_degraded` | critical | Site availability ≤ `degradedAvailabilityPct` (default 80) |
| `stale_telemetry` | warning | Robot is not offline but has stopped reporting |
| `battery_critical` | warning | Battery ≤ `criticalBatteryPercent` (default 15) and not charging |
| `telemetry_gap` | warning | Site in scope reported nothing in the window |

Three deliberate exclusions keep the list actionable:

- **Charging robots are exempt from battery warnings.** Low battery while charging
  is the system working. Alerting on it trains people to ignore alerts.
- **Offline robots are not also reported as stale.** One fault, one incident.
- **`stale_telemetry` exists as its own type** because a robot that still claims to
  be active but has stopped reporting is the dangerous case: the dashboard looks
  healthy while the truth is unknown.

Incident IDs are deterministic — `siteId:type:subject` — so a fault that persists
across polls produces the same ID rather than a new one. Everything downstream of
detection depends on this.

## Alert deduplication

The failure mode worth guarding against is not a missed alert; it is the same
alert every polling interval until someone mutes the channel. `AlertDispatcher`
sends each incident ID at most once per cooldown window (default 15 minutes).

Escalation is the deliberate exception. If an incident's severity rises, it is
sent immediately regardless of cooldown, because a warning becoming critical is
new information. De-escalation does not break cooldown.

Delivery is recorded *before* the sinks are called, so a flapping webhook cannot
cause a retry storm. A failing sink is recorded in `failures` and does not prevent
the remaining sinks from receiving the incident.

## Permission model

Two rules, both enforced in `src/auth/permissions.ts` rather than in route
handlers:

1. A viewer never sees a site outside their grant, even when they name it
   explicitly.
2. Requesting a forbidden site is a **403**, not a silently filtered result.

The second rule matters more than it looks. If a request for
`siteIds=pw-oak,ml-chi` quietly returned only `pw-oak`, the caller would receive a
fleet total that looks complete but silently omits a site — a wrong number
presented as a right one. Failing loudly is the safer behaviour.

Authorisation runs before any data is read, so no code path computes a rollup over
sites the viewer cannot see and filters afterwards.

The viewer table stands in for real authentication. Replacing it with a token or
session lookup changes `resolveViewer` only.

## Extending

**Adding a site.** Add an entry to `SITES` in `src/data/siteRepository.ts` and feed
snapshots in via `ingest`. No aggregation, reporting or alerting code changes.

**Adding a metric.** Add it to `SiteMetrics` and `computeSiteMetrics`, then decide
how it aggregates in `aggregateTotals` — the question to answer is always whether
it is robot-weighted, site-weighted or a maximum.

**Adding an alert channel.** Implement `AlertSink` and pass it to the dispatcher.
Deduplication and cooldown apply automatically.

**Replacing the data source.** `SiteRepository` is the only component that knows
where telemetry comes from. A database or streaming ingest implementation needs to
satisfy `listSites`, `getSite`, `listSiteIds` and `latestSnapshotPerSite`.
