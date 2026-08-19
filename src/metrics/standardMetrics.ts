/**
 * Standardised metric definitions.
 *
 * The whole point of this module is that every site computes the same number the
 * same way. When Pacific Warehousing stitched three dashboards by hand, each
 * dashboard defined "utilisation" slightly differently and the numbers could not
 * be added up. These definitions are the single source of truth: sites supply
 * raw telemetry, and only this module turns it into metrics.
 */

import { ROBOT_STATUSES, type ResolvedSnapshot, type RobotStatus, type RobotTelemetry } from "../types.js";

/** A robot in one of these states cannot accept work. */
const UNAVAILABLE_STATUSES: readonly RobotStatus[] = ["offline", "error"];

export type StatusCounts = Record<RobotStatus, number>;

export interface SiteMetrics {
  siteId: string;
  siteName: string;
  account: string;
  region: string;
  timezone: string;
  /** End of the measurement window, normalised to UTC. */
  capturedAtUtc: string;
  windowSeconds: number;
  robotCount: number;
  statusCounts: StatusCounts;
  /** Share of robots able to accept work, 0-100. */
  availabilityPct: number;
  /** Productive time as a share of total robot-time available, 0-100. */
  utilisationPct: number;
  /** Robot-weighted mean battery level, 0-100. */
  avgBatteryPct: number;
  tasksCompleted: number;
  /** Tasks completed per hour of window. */
  throughputPerHour: number;
  /** Robots whose heartbeat is older than the staleness threshold. */
  staleHeartbeatCount: number;
}

export interface MetricThresholds {
  /** A heartbeat older than this is treated as stale. */
  staleHeartbeatSeconds: number;
  /** Battery at or below this is critically low. */
  criticalBatteryPercent: number;
  /** Site availability at or below this counts as degraded. */
  degradedAvailabilityPct: number;
}

export const DEFAULT_THRESHOLDS: MetricThresholds = {
  staleHeartbeatSeconds: 300,
  criticalBatteryPercent: 15,
  degradedAvailabilityPct: 80,
};

export function emptyStatusCounts(): StatusCounts {
  return ROBOT_STATUSES.reduce((counts, status) => {
    counts[status] = 0;
    return counts;
  }, {} as StatusCounts);
}

/** Rounds to two decimals so that reports and API payloads agree exactly. */
export function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * Normalises a site-local ISO timestamp to UTC. Sites report with their own
 * offset (`2026-08-19T06:00:00-07:00`); comparing those strings directly would
 * order Pacific ahead of Meridian purely because of the offset.
 */
export function toUtcIso(siteLocalIso: string): string {
  const parsed = new Date(siteLocalIso);
  if (Number.isNaN(parsed.getTime())) {
    throw new Error(`Invalid timestamp: ${siteLocalIso}`);
  }
  return parsed.toISOString();
}

export function isStale(robot: RobotTelemetry, referenceUtcMs: number, thresholds: MetricThresholds): boolean {
  const heartbeatMs = new Date(robot.lastHeartbeat).getTime();
  if (Number.isNaN(heartbeatMs)) {
    return true;
  }
  return referenceUtcMs - heartbeatMs > thresholds.staleHeartbeatSeconds * 1000;
}

export function isAvailable(robot: RobotTelemetry): boolean {
  return !UNAVAILABLE_STATUSES.includes(robot.status);
}

/**
 * Computes the standardised metric set for a single site.
 *
 * Staleness is measured against the snapshot's own capture time rather than wall
 * clock, so a metric computed today over last week's snapshot yields the same
 * answer it did last week.
 */
export function computeSiteMetrics(
  resolved: ResolvedSnapshot,
  thresholds: MetricThresholds = DEFAULT_THRESHOLDS,
): SiteMetrics {
  const { site, snapshot } = resolved;
  const capturedAtUtc = toUtcIso(snapshot.capturedAt);
  const referenceUtcMs = new Date(capturedAtUtc).getTime();

  const statusCounts = emptyStatusCounts();
  let availableCount = 0;
  let activeSeconds = 0;
  let batteryTotal = 0;
  let tasksCompleted = 0;
  let staleHeartbeatCount = 0;

  for (const robot of snapshot.robots) {
    statusCounts[robot.status] += 1;
    if (isAvailable(robot)) {
      availableCount += 1;
    }
    activeSeconds += robot.activeSeconds;
    batteryTotal += robot.batteryPercent;
    tasksCompleted += robot.tasksCompleted;
    if (isStale(robot, referenceUtcMs, thresholds)) {
      staleHeartbeatCount += 1;
    }
  }

  const robotCount = snapshot.robots.length;
  const robotSecondsAvailable = robotCount * snapshot.windowSeconds;

  return {
    siteId: site.siteId,
    siteName: site.name,
    account: site.account,
    region: site.region,
    timezone: site.timezone,
    capturedAtUtc,
    windowSeconds: snapshot.windowSeconds,
    robotCount,
    statusCounts,
    availabilityPct: robotCount === 0 ? 0 : round2((availableCount / robotCount) * 100),
    utilisationPct: robotSecondsAvailable === 0 ? 0 : round2((activeSeconds / robotSecondsAvailable) * 100),
    avgBatteryPct: robotCount === 0 ? 0 : round2(batteryTotal / robotCount),
    tasksCompleted,
    throughputPerHour:
      snapshot.windowSeconds === 0 ? 0 : round2(tasksCompleted / (snapshot.windowSeconds / 3600)),
    staleHeartbeatCount,
  };
}
