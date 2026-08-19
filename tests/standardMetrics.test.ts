import { describe, expect, it } from "vitest";

import { computeSiteMetrics, toUtcIso } from "../src/metrics/standardMetrics.js";
import type { ResolvedSnapshot, Site } from "../src/types.js";

const site: Site = {
  siteId: "test-site",
  name: "Test Site",
  account: "Test Account",
  region: "us-west",
  timezone: "America/Los_Angeles",
};

const ONE_HOUR = 3600;

function snapshot(overrides: Partial<ResolvedSnapshot["snapshot"]> = {}): ResolvedSnapshot {
  return {
    site,
    snapshot: {
      siteId: site.siteId,
      capturedAt: "2026-08-18T22:00:00-07:00",
      windowSeconds: ONE_HOUR,
      robots: [],
      ...overrides,
    },
  };
}

describe("toUtcIso", () => {
  it("normalises site-local offsets to the same UTC instant", () => {
    expect(toUtcIso("2026-08-18T22:00:00-07:00")).toBe("2026-08-19T05:00:00.000Z");
    expect(toUtcIso("2026-08-19T00:00:00-05:00")).toBe("2026-08-19T05:00:00.000Z");
  });

  it("rejects unparseable timestamps rather than silently producing NaN", () => {
    expect(() => toUtcIso("not-a-timestamp")).toThrow(/Invalid timestamp/);
  });
});

describe("computeSiteMetrics", () => {
  it("counts offline and error robots as unavailable", () => {
    const metrics = computeSiteMetrics(
      snapshot({
        robots: [
          { robotId: "r1", status: "active", batteryPercent: 80, tasksCompleted: 10, activeSeconds: ONE_HOUR, lastHeartbeat: "2026-08-18T21:59:50-07:00" },
          { robotId: "r2", status: "idle", batteryPercent: 60, tasksCompleted: 0, activeSeconds: 0, lastHeartbeat: "2026-08-18T21:59:50-07:00" },
          { robotId: "r3", status: "offline", batteryPercent: 40, tasksCompleted: 0, activeSeconds: 0, lastHeartbeat: "2026-08-18T21:59:50-07:00" },
          { robotId: "r4", status: "error", batteryPercent: 20, tasksCompleted: 0, activeSeconds: 0, lastHeartbeat: "2026-08-18T21:59:50-07:00" },
        ],
      }),
    );

    expect(metrics.robotCount).toBe(4);
    expect(metrics.availabilityPct).toBe(50);
    expect(metrics.statusCounts).toMatchObject({ active: 1, idle: 1, offline: 1, error: 1, charging: 0 });
  });

  it("derives utilisation from total robot-time available, not just active robots", () => {
    // Two robots, one busy the whole hour, one idle: 50% of robot-time used.
    const metrics = computeSiteMetrics(
      snapshot({
        robots: [
          { robotId: "r1", status: "active", batteryPercent: 80, tasksCompleted: 12, activeSeconds: ONE_HOUR, lastHeartbeat: "2026-08-18T21:59:50-07:00" },
          { robotId: "r2", status: "idle", batteryPercent: 80, tasksCompleted: 0, activeSeconds: 0, lastHeartbeat: "2026-08-18T21:59:50-07:00" },
        ],
      }),
    );

    expect(metrics.utilisationPct).toBe(50);
    expect(metrics.throughputPerHour).toBe(12);
  });

  it("scales throughput by window length", () => {
    const metrics = computeSiteMetrics(
      snapshot({
        windowSeconds: 4 * ONE_HOUR,
        robots: [
          { robotId: "r1", status: "active", batteryPercent: 80, tasksCompleted: 40, activeSeconds: 2 * ONE_HOUR, lastHeartbeat: "2026-08-18T21:59:50-07:00" },
        ],
      }),
    );

    expect(metrics.throughputPerHour).toBe(10);
    expect(metrics.utilisationPct).toBe(50);
  });

  it("measures staleness against the snapshot's own capture time", () => {
    const metrics = computeSiteMetrics(
      snapshot({
        robots: [
          { robotId: "fresh", status: "active", batteryPercent: 70, tasksCompleted: 5, activeSeconds: 100, lastHeartbeat: "2026-08-18T21:59:00-07:00" },
          { robotId: "stale", status: "active", batteryPercent: 70, tasksCompleted: 5, activeSeconds: 100, lastHeartbeat: "2026-08-18T21:40:00-07:00" },
        ],
      }),
    );

    expect(metrics.staleHeartbeatCount).toBe(1);
  });

  it("returns zeroes rather than NaN for a site with no robots", () => {
    const metrics = computeSiteMetrics(snapshot({ robots: [] }));

    expect(metrics.robotCount).toBe(0);
    expect(metrics.availabilityPct).toBe(0);
    expect(metrics.utilisationPct).toBe(0);
    expect(metrics.avgBatteryPct).toBe(0);
  });
});
