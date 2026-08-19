/**
 * Domain types for cross-site fleet visibility.
 *
 * Everything a site reports arrives as a `SiteSnapshot`: a bounded measurement
 * window plus the state of every robot at the end of it. Sites report in their
 * own local time, so `capturedAt` always carries a UTC offset and is normalised
 * before any cross-site comparison happens.
 */

export type RobotStatus = "active" | "idle" | "charging" | "offline" | "error";

export const ROBOT_STATUSES: readonly RobotStatus[] = [
  "active",
  "idle",
  "charging",
  "offline",
  "error",
];

export interface Site {
  siteId: string;
  name: string;
  /** Customer account the site belongs to. Drives permission scoping. */
  account: string;
  region: string;
  /** IANA timezone, used for shift labelling in reports. */
  timezone: string;
}

export interface RobotTelemetry {
  robotId: string;
  status: RobotStatus;
  batteryPercent: number;
  /** Tasks completed within the snapshot window. */
  tasksCompleted: number;
  /** Seconds spent doing productive work within the snapshot window. */
  activeSeconds: number;
  /** ISO-8601 timestamp with UTC offset, as reported by the site. */
  lastHeartbeat: string;
  errorCode?: string;
}

export interface SiteSnapshot {
  siteId: string;
  /** ISO-8601 timestamp with UTC offset marking the end of the window. */
  capturedAt: string;
  /** Length of the measurement window this snapshot summarises. */
  windowSeconds: number;
  robots: RobotTelemetry[];
}

/** A snapshot joined to the site that produced it. */
export interface ResolvedSnapshot {
  site: Site;
  snapshot: SiteSnapshot;
}
