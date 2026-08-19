/**
 * Cross-site rollup.
 *
 * Takes per-site metrics and produces one fleet-wide view. The important detail
 * is that fleet-level figures are recomputed from robot totals rather than
 * averaged from site percentages: a three-robot site and a forty-robot site must
 * not carry equal weight. Averaging site averages is the single most common way
 * a hand-stitched multi-site report goes wrong.
 */

import type { SiteRepository, SnapshotQuery } from "../data/siteRepository.js";
import {
  DEFAULT_THRESHOLDS,
  computeSiteMetrics,
  emptyStatusCounts,
  round2,
  type MetricThresholds,
  type SiteMetrics,
  type StatusCounts,
} from "../metrics/standardMetrics.js";
import { ROBOT_STATUSES } from "../types.js";

export interface FleetTotals {
  siteCount: number;
  robotCount: number;
  statusCounts: StatusCounts;
  availabilityPct: number;
  utilisationPct: number;
  avgBatteryPct: number;
  tasksCompleted: number;
  throughputPerHour: number;
  staleHeartbeatCount: number;
}

export interface FleetOverview {
  generatedAtUtc: string;
  query: {
    siteIds: string[];
    from: string | null;
    to: string | null;
  };
  totals: FleetTotals;
  sites: SiteMetrics[];
  /** Sites in scope that reported no telemetry in the window. */
  sitesWithoutData: string[];
}

export interface RollupOptions {
  thresholds?: MetricThresholds;
  /** Injectable clock so tests and reports are deterministic. */
  now?: () => Date;
}

/**
 * Aggregates site metrics into fleet totals.
 *
 * Utilisation is reconstructed from each site's own window length, because sites
 * on different shift patterns contribute different amounts of robot-time. A site
 * running a four-hour window cannot be compared to an eight-hour one without
 * this weighting.
 */
export function aggregateTotals(sites: SiteMetrics[]): FleetTotals {
  const statusCounts = emptyStatusCounts();
  let robotCount = 0;
  let availableRobots = 0;
  let batteryWeightedTotal = 0;
  let activeSeconds = 0;
  let robotSecondsAvailable = 0;
  let tasksCompleted = 0;
  let windowSecondsTotal = 0;
  let staleHeartbeatCount = 0;

  for (const site of sites) {
    robotCount += site.robotCount;
    for (const status of ROBOT_STATUSES) {
      statusCounts[status] += site.statusCounts[status];
    }
    // Reverse the per-site percentages into absolute quantities so the fleet
    // figure is robot-weighted rather than site-weighted.
    availableRobots += (site.availabilityPct / 100) * site.robotCount;
    batteryWeightedTotal += site.avgBatteryPct * site.robotCount;
    const siteRobotSeconds = site.robotCount * site.windowSeconds;
    robotSecondsAvailable += siteRobotSeconds;
    activeSeconds += (site.utilisationPct / 100) * siteRobotSeconds;
    tasksCompleted += site.tasksCompleted;
    windowSecondsTotal = Math.max(windowSecondsTotal, site.windowSeconds);
    staleHeartbeatCount += site.staleHeartbeatCount;
  }

  return {
    siteCount: sites.length,
    robotCount,
    statusCounts,
    availabilityPct: robotCount === 0 ? 0 : round2((availableRobots / robotCount) * 100),
    utilisationPct: robotSecondsAvailable === 0 ? 0 : round2((activeSeconds / robotSecondsAvailable) * 100),
    avgBatteryPct: robotCount === 0 ? 0 : round2(batteryWeightedTotal / robotCount),
    tasksCompleted,
    throughputPerHour: windowSecondsTotal === 0 ? 0 : round2(tasksCompleted / (windowSecondsTotal / 3600)),
    staleHeartbeatCount,
  };
}

/**
 * Builds the cross-site overview for the given scope. `scopedSiteIds` is the
 * already-authorised set of sites; this function does not make access decisions.
 */
export function buildFleetOverview(
  repository: SiteRepository,
  scopedSiteIds: string[],
  query: Omit<SnapshotQuery, "siteIds"> = {},
  options: RollupOptions = {},
): FleetOverview {
  const thresholds = options.thresholds ?? DEFAULT_THRESHOLDS;
  const now = options.now ?? (() => new Date());

  const resolved = repository.latestSnapshotPerSite({ ...query, siteIds: scopedSiteIds });
  const sites = resolved.map((entry) => computeSiteMetrics(entry, thresholds));

  const reporting = new Set(sites.map((site) => site.siteId));
  const sitesWithoutData = scopedSiteIds.filter((siteId) => !reporting.has(siteId)).sort();

  return {
    generatedAtUtc: now().toISOString(),
    query: {
      siteIds: [...scopedSiteIds].sort(),
      from: query.from ?? null,
      to: query.to ?? null,
    },
    totals: aggregateTotals(sites),
    sites,
    sitesWithoutData,
  };
}
