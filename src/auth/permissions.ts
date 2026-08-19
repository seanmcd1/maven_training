/**
 * Permission scoping.
 *
 * A cross-site view is only safe if it is bounded by what the viewer is entitled
 * to see. Two rules, both enforced here rather than in route handlers:
 *
 *  1. A viewer never sees a site outside their grant, even when they ask for it
 *     explicitly by ID.
 *  2. Asking for a forbidden site by ID is a 403, not a silent empty result —
 *     silently dropping sites would make a cross-site total quietly wrong.
 *
 * The viewer table stands in for real authentication; swapping it for a token or
 * session lookup does not change any calling code.
 */

export interface Viewer {
  viewerId: string;
  displayName: string;
  /** Site grant. `"all"` is reserved for internal operators. */
  siteIds: string[] | "all";
  canExport: boolean;
}

export class ForbiddenError extends Error {
  readonly status = 403;
  constructor(message: string) {
    super(message);
    this.name = "ForbiddenError";
  }
}

export class UnauthorizedError extends Error {
  readonly status = 401;
  constructor(message: string) {
    super(message);
    this.name = "UnauthorizedError";
  }
}

export const VIEWERS: readonly Viewer[] = [
  {
    viewerId: "pw-ops-lead",
    displayName: "Pacific Warehousing — Ops Lead",
    siteIds: ["pw-oak", "pw-tac", "pw-phx"],
    canExport: true,
  },
  {
    viewerId: "pw-site-oakland",
    displayName: "Pacific Warehousing — Oakland Supervisor",
    siteIds: ["pw-oak"],
    canExport: false,
  },
  {
    viewerId: "ml-ops-lead",
    displayName: "Meridian Logistics — Ops Lead",
    siteIds: ["ml-chi", "ml-atl"],
    canExport: true,
  },
  {
    viewerId: "internal-operator",
    displayName: "Internal Operator",
    siteIds: "all",
    canExport: true,
  },
];

export function resolveViewer(viewerId: string | undefined): Viewer {
  if (!viewerId) {
    throw new UnauthorizedError("Missing x-viewer-id header");
  }
  const viewer = VIEWERS.find((candidate) => candidate.viewerId === viewerId);
  if (!viewer) {
    throw new UnauthorizedError(`Unknown viewer: ${viewerId}`);
  }
  return viewer;
}

/** The full set of sites a viewer may see, intersected with what exists. */
export function grantedSiteIds(viewer: Viewer, allSiteIds: string[]): string[] {
  if (viewer.siteIds === "all") {
    return [...allSiteIds];
  }
  const existing = new Set(allSiteIds);
  return viewer.siteIds.filter((siteId) => existing.has(siteId));
}

/**
 * Resolves a requested site filter against a viewer's grant.
 *
 * With no filter the viewer gets their whole grant. With a filter, every
 * requested site must be within the grant or the whole request is rejected.
 */
export function authorizeSiteScope(
  viewer: Viewer,
  allSiteIds: string[],
  requestedSiteIds?: string[],
): string[] {
  const granted = grantedSiteIds(viewer, allSiteIds);
  if (!requestedSiteIds || requestedSiteIds.length === 0) {
    return granted;
  }

  const grantedSet = new Set(granted);
  const denied = requestedSiteIds.filter((siteId) => !grantedSet.has(siteId));
  if (denied.length > 0) {
    throw new ForbiddenError(`Viewer ${viewer.viewerId} may not access site(s): ${denied.sort().join(", ")}`);
  }
  return requestedSiteIds;
}

export function assertExportAllowed(viewer: Viewer): void {
  if (!viewer.canExport) {
    throw new ForbiddenError(`Viewer ${viewer.viewerId} may not export fleet data`);
  }
}
