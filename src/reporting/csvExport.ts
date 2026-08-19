/**
 * CSV export.
 *
 * The MVP export path: one row per site with the standardised metrics, plus a
 * trailing FLEET row so a spreadsheet reader sees the same fleet total the
 * dashboard shows and cannot accidentally recompute it by averaging the columns.
 */

import type { FleetOverview } from "../aggregation/fleetRollup.js";

const COLUMNS = [
  "site_id",
  "site_name",
  "account",
  "region",
  "captured_at_utc",
  "robot_count",
  "active",
  "idle",
  "charging",
  "offline",
  "error",
  "availability_pct",
  "utilisation_pct",
  "avg_battery_pct",
  "tasks_completed",
  "throughput_per_hour",
  "stale_heartbeats",
] as const;

/** Quotes only when needed, and doubles embedded quotes per RFC 4180. */
function escapeCell(value: string | number): string {
  const text = String(value);
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function toRow(cells: (string | number)[]): string {
  return cells.map(escapeCell).join(",");
}

export function overviewToCsv(overview: FleetOverview): string {
  const rows: string[] = [toRow([...COLUMNS])];

  for (const site of overview.sites) {
    rows.push(
      toRow([
        site.siteId,
        site.siteName,
        site.account,
        site.region,
        site.capturedAtUtc,
        site.robotCount,
        site.statusCounts.active,
        site.statusCounts.idle,
        site.statusCounts.charging,
        site.statusCounts.offline,
        site.statusCounts.error,
        site.availabilityPct,
        site.utilisationPct,
        site.avgBatteryPct,
        site.tasksCompleted,
        site.throughputPerHour,
        site.staleHeartbeatCount,
      ]),
    );
  }

  const { totals } = overview;
  rows.push(
    toRow([
      "FLEET",
      `All sites (${totals.siteCount})`,
      "",
      "",
      overview.generatedAtUtc,
      totals.robotCount,
      totals.statusCounts.active,
      totals.statusCounts.idle,
      totals.statusCounts.charging,
      totals.statusCounts.offline,
      totals.statusCounts.error,
      totals.availabilityPct,
      totals.utilisationPct,
      totals.avgBatteryPct,
      totals.tasksCompleted,
      totals.throughputPerHour,
      totals.staleHeartbeatCount,
    ]),
  );

  return rows.join("\n") + "\n";
}
