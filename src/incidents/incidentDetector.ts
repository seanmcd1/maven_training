/**
 * Incident detection.
 *
 * Detection is a pure function of a snapshot: same input, same incidents, no
 * hidden state. That matters because the dispatcher deduplicates on incident ID,
 * so IDs must be stable across polls — a jammed lift that is still jammed five
 * minutes later has to produce the *same* incident, not a new one.
 */

import type { ResolvedSnapshot } from "../types.js";
import {
  DEFAULT_THRESHOLDS,
  computeSiteMetrics,
  isStale,
  toUtcIso,
  type MetricThresholds,
} from "../metrics/standardMetrics.js";

export type IncidentSeverity = "critical" | "warning" | "info";

export type IncidentType =
  | "robot_error"
  | "robot_offline"
  | "stale_telemetry"
  | "battery_critical"
  | "site_degraded"
  | "telemetry_gap";

export interface Incident {
  /** Deterministic: same fault produces the same ID on every poll. */
  id: string;
  type: IncidentType;
  severity: IncidentSeverity;
  siteId: string;
  siteName: string;
  robotId?: string;
  message: string;
  detectedAtUtc: string;
  evidence: Record<string, string | number>;
}

const SEVERITY_RANK: Record<IncidentSeverity, number> = {
  critical: 0,
  warning: 1,
  info: 2,
};

function incidentId(siteId: string, type: IncidentType, subject: string): string {
  return `${siteId}:${type}:${subject}`;
}

/** Critical first, then by site, then by robot, so the top of the list is the work to do now. */
export function sortIncidents(incidents: Incident[]): Incident[] {
  return [...incidents].sort(
    (a, b) =>
      SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] ||
      a.siteId.localeCompare(b.siteId) ||
      (a.robotId ?? "").localeCompare(b.robotId ?? "") ||
      a.type.localeCompare(b.type),
  );
}

export function detectSiteIncidents(
  resolved: ResolvedSnapshot,
  thresholds: MetricThresholds = DEFAULT_THRESHOLDS,
): Incident[] {
  const { site, snapshot } = resolved;
  const detectedAtUtc = toUtcIso(snapshot.capturedAt);
  const referenceUtcMs = new Date(detectedAtUtc).getTime();
  const incidents: Incident[] = [];

  for (const robot of snapshot.robots) {
    if (robot.status === "error") {
      incidents.push({
        id: incidentId(site.siteId, "robot_error", robot.robotId),
        type: "robot_error",
        severity: "critical",
        siteId: site.siteId,
        siteName: site.name,
        robotId: robot.robotId,
        message: `${robot.robotId} reported an error (${robot.errorCode ?? "unknown"})`,
        detectedAtUtc,
        evidence: { status: robot.status, errorCode: robot.errorCode ?? "unknown" },
      });
    }

    if (robot.status === "offline") {
      incidents.push({
        id: incidentId(site.siteId, "robot_offline", robot.robotId),
        type: "robot_offline",
        severity: "critical",
        siteId: site.siteId,
        siteName: site.name,
        robotId: robot.robotId,
        message: `${robot.robotId} is offline`,
        detectedAtUtc,
        evidence: { status: robot.status, lastHeartbeat: toUtcIso(robot.lastHeartbeat) },
      });
    }

    // A robot that still claims to be working but has stopped reporting is its
    // own failure mode: the dashboard looks healthy while the truth is unknown.
    if (robot.status !== "offline" && isStale(robot, referenceUtcMs, thresholds)) {
      incidents.push({
        id: incidentId(site.siteId, "stale_telemetry", robot.robotId),
        type: "stale_telemetry",
        severity: "warning",
        siteId: site.siteId,
        siteName: site.name,
        robotId: robot.robotId,
        message: `${robot.robotId} has not reported for over ${thresholds.staleHeartbeatSeconds}s`,
        detectedAtUtc,
        evidence: { status: robot.status, lastHeartbeat: toUtcIso(robot.lastHeartbeat) },
      });
    }

    // Charging robots are excluded: low battery while charging is the system
    // working as intended, and alerting on it trains people to ignore alerts.
    if (robot.status !== "charging" && robot.batteryPercent <= thresholds.criticalBatteryPercent) {
      incidents.push({
        id: incidentId(site.siteId, "battery_critical", robot.robotId),
        type: "battery_critical",
        severity: "warning",
        siteId: site.siteId,
        siteName: site.name,
        robotId: robot.robotId,
        message: `${robot.robotId} battery at ${robot.batteryPercent}% and not charging`,
        detectedAtUtc,
        evidence: { batteryPercent: robot.batteryPercent, status: robot.status },
      });
    }
  }

  const metrics = computeSiteMetrics(resolved, thresholds);
  if (metrics.robotCount > 0 && metrics.availabilityPct <= thresholds.degradedAvailabilityPct) {
    incidents.push({
      id: incidentId(site.siteId, "site_degraded", "site"),
      type: "site_degraded",
      severity: "critical",
      siteId: site.siteId,
      siteName: site.name,
      message: `${site.name} availability at ${metrics.availabilityPct}% (threshold ${thresholds.degradedAvailabilityPct}%)`,
      detectedAtUtc,
      evidence: {
        availabilityPct: metrics.availabilityPct,
        robotCount: metrics.robotCount,
        offline: metrics.statusCounts.offline,
        error: metrics.statusCounts.error,
      },
    });
  }

  return sortIncidents(incidents);
}

/** A site in scope that reported nothing is itself an incident worth raising. */
export function telemetryGapIncident(
  siteId: string,
  siteName: string,
  detectedAtUtc: string,
): Incident {
  return {
    id: incidentId(siteId, "telemetry_gap", "site"),
    type: "telemetry_gap",
    severity: "warning",
    siteId,
    siteName,
    message: `${siteName} reported no telemetry in the requested window`,
    detectedAtUtc,
    evidence: { siteId },
  };
}

export function detectIncidents(
  resolvedSnapshots: ResolvedSnapshot[],
  thresholds: MetricThresholds = DEFAULT_THRESHOLDS,
): Incident[] {
  return sortIncidents(resolvedSnapshots.flatMap((resolved) => detectSiteIncidents(resolved, thresholds)));
}
