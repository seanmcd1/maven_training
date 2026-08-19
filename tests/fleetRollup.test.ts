import { describe, expect, it } from "vitest";

import { aggregateTotals, buildFleetOverview } from "../src/aggregation/fleetRollup.js";
import { SiteRepository } from "../src/data/siteRepository.js";
import { computeSiteMetrics } from "../src/metrics/standardMetrics.js";
import type { Site, SiteSnapshot } from "../src/types.js";

const ONE_HOUR = 3600;

const smallSite: Site = {
  siteId: "small",
  name: "Small Site",
  account: "Acme",
  region: "us-west",
  timezone: "America/Los_Angeles",
};

const largeSite: Site = {
  siteId: "large",
  name: "Large Site",
  account: "Acme",
  region: "us-east",
  timezone: "America/New_York",
};

/** One robot, fully busy: 100% availability and utilisation. */
const smallSnapshot: SiteSnapshot = {
  siteId: "small",
  capturedAt: "2026-08-18T22:00:00-07:00",
  windowSeconds: ONE_HOUR,
  robots: [
    { robotId: "s1", status: "active", batteryPercent: 100, tasksCompleted: 10, activeSeconds: ONE_HOUR, lastHeartbeat: "2026-08-18T21:59:50-07:00" },
  ],
};

/**
 * Nine robots, all idle and offline-free but doing nothing: 0% utilisation.
 * Captured an hour after the small site (06:00Z vs 05:00Z) so that time-range
 * filtering has two distinguishable instants to select between.
 */
const largeSnapshot: SiteSnapshot = {
  siteId: "large",
  capturedAt: "2026-08-19T02:00:00-04:00",
  windowSeconds: ONE_HOUR,
  robots: Array.from({ length: 9 }, (_unused, index) => ({
    robotId: `l${index + 1}`,
    status: "idle" as const,
    batteryPercent: 50,
    tasksCompleted: 0,
    activeSeconds: 0,
    lastHeartbeat: "2026-08-19T01:59:50-04:00",
  })),
};

describe("aggregateTotals", () => {
  it("weights fleet figures by robot count, not by site", () => {
    const sites = [
      computeSiteMetrics({ site: smallSite, snapshot: smallSnapshot }),
      computeSiteMetrics({ site: largeSite, snapshot: largeSnapshot }),
    ];

    const totals = aggregateTotals(sites);

    // Site-averaging would give (100 + 0) / 2 = 50%. Robot-weighting gives
    // 1 busy robot-hour out of 10 available = 10%.
    expect(totals.utilisationPct).toBe(10);
    expect(totals.robotCount).toBe(10);
    expect(totals.avgBatteryPct).toBe(55);
  });

  it("sums status counts across sites", () => {
    const sites = [
      computeSiteMetrics({ site: smallSite, snapshot: smallSnapshot }),
      computeSiteMetrics({ site: largeSite, snapshot: largeSnapshot }),
    ];

    expect(aggregateTotals(sites).statusCounts).toMatchObject({ active: 1, idle: 9, offline: 0, error: 0 });
  });

  it("returns zeroes for an empty scope", () => {
    const totals = aggregateTotals([]);

    expect(totals).toMatchObject({ siteCount: 0, robotCount: 0, availabilityPct: 0, utilisationPct: 0 });
  });
});

describe("buildFleetOverview", () => {
  const repository = new SiteRepository([smallSite, largeSite], [smallSnapshot, largeSnapshot]);
  const now = () => new Date("2026-08-19T06:00:00.000Z");

  it("includes only the sites in scope", () => {
    const overview = buildFleetOverview(repository, ["small"], {}, { now });

    expect(overview.sites.map((site) => site.siteId)).toEqual(["small"]);
    expect(overview.totals.robotCount).toBe(1);
  });

  it("flags sites in scope that reported no telemetry in the window", () => {
    // Window covers the large site's capture (06:00Z) but not the small site's (05:00Z).
    const overview = buildFleetOverview(
      repository,
      ["small", "large"],
      { from: "2026-08-19T05:30:00.000Z", to: "2026-08-19T06:30:00.000Z" },
      { now },
    );

    expect(overview.sites.map((site) => site.siteId)).toEqual(["large"]);
    expect(overview.sitesWithoutData).toEqual(["small"]);
  });

  it("excludes silent sites from totals rather than counting them as zero-availability", () => {
    const overview = buildFleetOverview(
      repository,
      ["small", "large"],
      { from: "2026-08-19T04:00:00.000Z", to: "2026-08-19T04:30:00.000Z" },
      { now },
    );

    expect(overview.sites).toHaveLength(0);
    expect(overview.sitesWithoutData).toEqual(["large", "small"]);
    expect(overview.totals.siteCount).toBe(0);
  });

  it("picks the most recent snapshot per site inside the window", () => {
    const earlier: SiteSnapshot = { ...smallSnapshot, capturedAt: "2026-08-18T14:00:00-07:00" };
    const scoped = new SiteRepository([smallSite], [earlier, smallSnapshot]);

    const overview = buildFleetOverview(scoped, ["small"], {}, { now });

    expect(overview.sites[0]?.capturedAtUtc).toBe("2026-08-19T05:00:00.000Z");
  });
});
