/**
 * Site registry and telemetry store.
 *
 * In-memory and seeded so the service runs without external infrastructure.
 * Onboarding a site during an account expansion means adding an entry to `SITES`
 * and feeding snapshots in — no changes to the aggregation, reporting or
 * alerting code, which is the property Meridian asked for.
 */

import type { ResolvedSnapshot, Site, SiteSnapshot } from "../types.js";

export const SITES: readonly Site[] = [
  {
    siteId: "pw-oak",
    name: "Pacific Warehousing — Oakland",
    account: "Pacific Warehousing Co",
    region: "us-west",
    timezone: "America/Los_Angeles",
  },
  {
    siteId: "pw-tac",
    name: "Pacific Warehousing — Tacoma",
    account: "Pacific Warehousing Co",
    region: "us-west",
    timezone: "America/Los_Angeles",
  },
  {
    siteId: "pw-phx",
    name: "Pacific Warehousing — Phoenix",
    account: "Pacific Warehousing Co",
    region: "us-southwest",
    timezone: "America/Phoenix",
  },
  {
    siteId: "ml-chi",
    name: "Meridian Logistics — Chicago",
    account: "Meridian Logistics",
    region: "us-central",
    timezone: "America/Chicago",
  },
  {
    siteId: "ml-atl",
    name: "Meridian Logistics — Atlanta",
    account: "Meridian Logistics",
    region: "us-east",
    timezone: "America/New_York",
  },
];

const EIGHT_HOUR_SHIFT = 8 * 60 * 60;

/**
 * Seeded snapshots. Two shifts per site so time-range filtering has something to
 * bite on, with Tacoma deliberately degraded to exercise incident detection.
 */
export const SEEDED_SNAPSHOTS: readonly SiteSnapshot[] = [
  {
    siteId: "pw-oak",
    capturedAt: "2026-08-18T14:00:00-07:00",
    windowSeconds: EIGHT_HOUR_SHIFT,
    robots: [
      { robotId: "oak-01", status: "active", batteryPercent: 74, tasksCompleted: 132, activeSeconds: 25_400, lastHeartbeat: "2026-08-18T13:59:40-07:00" },
      { robotId: "oak-02", status: "active", batteryPercent: 61, tasksCompleted: 118, activeSeconds: 23_900, lastHeartbeat: "2026-08-18T13:59:52-07:00" },
      { robotId: "oak-03", status: "charging", batteryPercent: 38, tasksCompleted: 74, activeSeconds: 14_100, lastHeartbeat: "2026-08-18T13:59:31-07:00" },
      { robotId: "oak-04", status: "idle", batteryPercent: 88, tasksCompleted: 96, activeSeconds: 18_700, lastHeartbeat: "2026-08-18T13:59:58-07:00" },
    ],
  },
  {
    siteId: "pw-oak",
    capturedAt: "2026-08-18T22:00:00-07:00",
    windowSeconds: EIGHT_HOUR_SHIFT,
    robots: [
      { robotId: "oak-01", status: "active", batteryPercent: 69, tasksCompleted: 140, activeSeconds: 26_100, lastHeartbeat: "2026-08-18T21:59:44-07:00" },
      { robotId: "oak-02", status: "active", batteryPercent: 55, tasksCompleted: 127, activeSeconds: 24_800, lastHeartbeat: "2026-08-18T21:59:50-07:00" },
      { robotId: "oak-03", status: "active", batteryPercent: 91, tasksCompleted: 121, activeSeconds: 24_200, lastHeartbeat: "2026-08-18T21:59:36-07:00" },
      { robotId: "oak-04", status: "idle", batteryPercent: 84, tasksCompleted: 88, activeSeconds: 16_900, lastHeartbeat: "2026-08-18T21:59:59-07:00" },
    ],
  },
  {
    siteId: "pw-tac",
    capturedAt: "2026-08-18T22:00:00-07:00",
    windowSeconds: EIGHT_HOUR_SHIFT,
    robots: [
      { robotId: "tac-01", status: "error", batteryPercent: 52, tasksCompleted: 41, activeSeconds: 7_800, lastHeartbeat: "2026-08-18T21:59:48-07:00", errorCode: "LIFT_JAM" },
      { robotId: "tac-02", status: "offline", batteryPercent: 12, tasksCompleted: 18, activeSeconds: 3_200, lastHeartbeat: "2026-08-18T20:41:12-07:00" },
      { robotId: "tac-03", status: "active", batteryPercent: 63, tasksCompleted: 109, activeSeconds: 22_400, lastHeartbeat: "2026-08-18T21:59:55-07:00" },
      { robotId: "tac-04", status: "active", batteryPercent: 14, tasksCompleted: 97, activeSeconds: 21_100, lastHeartbeat: "2026-08-18T21:59:41-07:00" },
    ],
  },
  {
    siteId: "pw-phx",
    capturedAt: "2026-08-18T22:00:00-07:00",
    windowSeconds: EIGHT_HOUR_SHIFT,
    robots: [
      { robotId: "phx-01", status: "active", batteryPercent: 78, tasksCompleted: 151, activeSeconds: 27_300, lastHeartbeat: "2026-08-18T21:59:47-07:00" },
      { robotId: "phx-02", status: "active", batteryPercent: 66, tasksCompleted: 143, activeSeconds: 26_600, lastHeartbeat: "2026-08-18T21:59:53-07:00" },
      { robotId: "phx-03", status: "charging", batteryPercent: 44, tasksCompleted: 81, activeSeconds: 15_400, lastHeartbeat: "2026-08-18T21:59:38-07:00" },
    ],
  },
  {
    siteId: "ml-chi",
    capturedAt: "2026-08-18T23:00:00-05:00",
    windowSeconds: EIGHT_HOUR_SHIFT,
    robots: [
      { robotId: "chi-01", status: "active", batteryPercent: 81, tasksCompleted: 126, activeSeconds: 24_700, lastHeartbeat: "2026-08-18T22:59:51-05:00" },
      { robotId: "chi-02", status: "idle", batteryPercent: 72, tasksCompleted: 84, activeSeconds: 15_800, lastHeartbeat: "2026-08-18T22:59:57-05:00" },
      { robotId: "chi-03", status: "active", batteryPercent: 58, tasksCompleted: 133, activeSeconds: 25_900, lastHeartbeat: "2026-08-18T22:59:44-05:00" },
    ],
  },
  {
    siteId: "ml-atl",
    capturedAt: "2026-08-19T00:00:00-04:00",
    windowSeconds: EIGHT_HOUR_SHIFT,
    robots: [
      { robotId: "atl-01", status: "active", batteryPercent: 69, tasksCompleted: 118, activeSeconds: 23_400, lastHeartbeat: "2026-08-18T23:59:49-04:00" },
      { robotId: "atl-02", status: "charging", batteryPercent: 27, tasksCompleted: 62, activeSeconds: 11_900, lastHeartbeat: "2026-08-18T23:59:33-04:00" },
    ],
  },
];

export interface SnapshotQuery {
  siteIds?: string[];
  /** Inclusive lower bound on capture time, ISO-8601. */
  from?: string;
  /** Inclusive upper bound on capture time, ISO-8601. */
  to?: string;
}

export class SiteRepository {
  private readonly sites: Map<string, Site>;
  private readonly snapshots: SiteSnapshot[];

  constructor(sites: readonly Site[] = SITES, snapshots: readonly SiteSnapshot[] = SEEDED_SNAPSHOTS) {
    this.sites = new Map(sites.map((site) => [site.siteId, site]));
    this.snapshots = [...snapshots];
  }

  listSites(): Site[] {
    return [...this.sites.values()];
  }

  listSiteIds(): string[] {
    return [...this.sites.keys()];
  }

  getSite(siteId: string): Site | undefined {
    return this.sites.get(siteId);
  }

  ingest(snapshot: SiteSnapshot): void {
    if (!this.sites.has(snapshot.siteId)) {
      throw new Error(`Unknown site: ${snapshot.siteId}`);
    }
    this.snapshots.push(snapshot);
  }

  /**
   * Returns the most recent snapshot per site within the query window. A site
   * with no snapshot in range is simply absent — callers surface that as a
   * telemetry gap rather than silently averaging over a missing site.
   */
  latestSnapshotPerSite(query: SnapshotQuery = {}): ResolvedSnapshot[] {
    const fromMs = query.from ? new Date(query.from).getTime() : Number.NEGATIVE_INFINITY;
    const toMs = query.to ? new Date(query.to).getTime() : Number.POSITIVE_INFINITY;
    const wanted = query.siteIds ? new Set(query.siteIds) : null;

    const newest = new Map<string, SiteSnapshot>();
    for (const snapshot of this.snapshots) {
      if (wanted && !wanted.has(snapshot.siteId)) {
        continue;
      }
      const capturedMs = new Date(snapshot.capturedAt).getTime();
      if (capturedMs < fromMs || capturedMs > toMs) {
        continue;
      }
      const incumbent = newest.get(snapshot.siteId);
      if (!incumbent || capturedMs > new Date(incumbent.capturedAt).getTime()) {
        newest.set(snapshot.siteId, snapshot);
      }
    }

    const resolved: ResolvedSnapshot[] = [];
    for (const [siteId, snapshot] of newest) {
      const site = this.sites.get(siteId);
      if (site) {
        resolved.push({ site, snapshot });
      }
    }
    return resolved.sort((a, b) => a.site.siteId.localeCompare(b.site.siteId));
  }
}
