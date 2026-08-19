/**
 * Shift report generation.
 *
 * This replaces the twice-daily manual stitch. The structure mirrors how the
 * report was assembled by hand — fleet headline first, then exceptions, then
 * per-site detail — because that ordering is what makes it scannable in the
 * handover meeting rather than something to read start to finish.
 */

import type { FleetOverview } from "../aggregation/fleetRollup.js";
import type { Incident } from "../incidents/incidentDetector.js";
import type { SiteMetrics } from "../metrics/standardMetrics.js";

export interface ShiftReport {
  generatedAtUtc: string;
  window: { from: string | null; to: string | null };
  overview: FleetOverview;
  incidents: Incident[];
  markdown: string;
}

function formatSiteLocal(utcIso: string, timezone: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: timezone,
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(utcIso));
}

function siteSection(site: SiteMetrics, incidents: Incident[]): string {
  const siteIncidents = incidents.filter((incident) => incident.siteId === site.siteId);
  const lines = [
    `### ${site.siteName} (\`${site.siteId}\`)`,
    "",
    `- Window ended: ${formatSiteLocal(site.capturedAtUtc, site.timezone)} site local / ${site.capturedAtUtc} UTC`,
    `- Robots: ${site.robotCount} — ${site.statusCounts.active} active, ${site.statusCounts.idle} idle, ${site.statusCounts.charging} charging, ${site.statusCounts.offline} offline, ${site.statusCounts.error} error`,
    `- Availability: ${site.availabilityPct}% | Utilisation: ${site.utilisationPct}% | Avg battery: ${site.avgBatteryPct}%`,
    `- Tasks completed: ${site.tasksCompleted} (${site.throughputPerHour}/hour)`,
  ];

  if (site.staleHeartbeatCount > 0) {
    lines.push(`- Stale heartbeats: ${site.staleHeartbeatCount}`);
  }

  if (siteIncidents.length === 0) {
    lines.push("- Incidents: none");
  } else {
    lines.push("- Incidents:");
    for (const incident of siteIncidents) {
      lines.push(`  - **${incident.severity}** — ${incident.message}`);
    }
  }

  return lines.join("\n");
}

export function buildShiftReport(overview: FleetOverview, incidents: Incident[]): ShiftReport {
  const { totals } = overview;
  const criticalCount = incidents.filter((incident) => incident.severity === "critical").length;
  const warningCount = incidents.filter((incident) => incident.severity === "warning").length;

  const sections: string[] = [
    "# Cross-site fleet shift report",
    "",
    `Generated ${overview.generatedAtUtc} UTC across ${totals.siteCount} site(s).`,
    "",
    "## Fleet summary",
    "",
    `| Metric | Value |`,
    `| --- | --- |`,
    `| Sites reporting | ${totals.siteCount} |`,
    `| Robots | ${totals.robotCount} |`,
    `| Availability | ${totals.availabilityPct}% |`,
    `| Utilisation | ${totals.utilisationPct}% |`,
    `| Avg battery | ${totals.avgBatteryPct}% |`,
    `| Tasks completed | ${totals.tasksCompleted} |`,
    `| Throughput | ${totals.throughputPerHour}/hour |`,
    `| Open incidents | ${criticalCount} critical, ${warningCount} warning |`,
    "",
  ];

  if (overview.sitesWithoutData.length > 0) {
    sections.push(
      "## Telemetry gaps",
      "",
      `No telemetry in window for: ${overview.sitesWithoutData.map((siteId) => `\`${siteId}\``).join(", ")}`,
      "",
    );
  }

  sections.push("## Needs attention", "");
  if (criticalCount === 0 && warningCount === 0) {
    sections.push("Nothing outstanding across the fleet.", "");
  } else {
    for (const incident of incidents) {
      sections.push(`- **${incident.severity}** ${incident.siteName} — ${incident.message}`);
    }
    sections.push("");
  }

  sections.push("## Site detail", "");
  if (overview.sites.length === 0) {
    sections.push("No sites reported telemetry in this window.", "");
  } else {
    for (const site of overview.sites) {
      sections.push(siteSection(site, incidents), "");
    }
  }

  return {
    generatedAtUtc: overview.generatedAtUtc,
    window: { from: overview.query.from, to: overview.query.to },
    overview,
    incidents,
    markdown: sections.join("\n").trimEnd() + "\n",
  };
}
