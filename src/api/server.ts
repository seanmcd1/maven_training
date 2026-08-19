/**
 * HTTP surface.
 *
 * Every route follows the same shape: resolve the viewer, authorise the requested
 * site scope, then aggregate. Authorisation happens before any data is touched,
 * so there is no path where a rollup is computed over sites the viewer cannot see
 * and then filtered afterwards.
 */

import express, { type Express, type NextFunction, type Request, type Response } from "express";

import { buildFleetOverview } from "../aggregation/fleetRollup.js";
import {
  ForbiddenError,
  UnauthorizedError,
  assertExportAllowed,
  authorizeSiteScope,
  resolveViewer,
  type Viewer,
} from "../auth/permissions.js";
import { SiteRepository } from "../data/siteRepository.js";
import { detectIncidents, sortIncidents, telemetryGapIncident } from "../incidents/incidentDetector.js";
import { DEFAULT_THRESHOLDS, type MetricThresholds } from "../metrics/standardMetrics.js";
import { overviewToCsv } from "../reporting/csvExport.js";
import { buildShiftReport } from "../reporting/reportBuilder.js";
import { DASHBOARD_HTML } from "./dashboard.js";

export interface ServerOptions {
  repository?: SiteRepository;
  thresholds?: MetricThresholds;
  now?: () => Date;
}

class BadRequestError extends Error {
  readonly status = 400;
  constructor(message: string) {
    super(message);
    this.name = "BadRequestError";
  }
}

interface ParsedQuery {
  siteIds?: string[];
  from?: string;
  to?: string;
}

function parseIsoParam(value: unknown, name: string): string | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (typeof value !== "string" || Number.isNaN(new Date(value).getTime())) {
    throw new BadRequestError(`Invalid ${name}: expected an ISO-8601 date or datetime`);
  }
  return value;
}

function parseQuery(request: Request): ParsedQuery {
  const rawSiteIds = request.query.siteIds;
  let siteIds: string[] | undefined;
  if (typeof rawSiteIds === "string" && rawSiteIds.trim() !== "") {
    siteIds = rawSiteIds
      .split(",")
      .map((siteId) => siteId.trim())
      .filter((siteId) => siteId !== "");
  } else if (rawSiteIds !== undefined && typeof rawSiteIds !== "string") {
    throw new BadRequestError("Invalid siteIds: expected a comma-separated string");
  }

  return {
    siteIds,
    from: parseIsoParam(request.query.from, "from"),
    to: parseIsoParam(request.query.to, "to"),
  };
}

export function createServer(options: ServerOptions = {}): Express {
  const repository = options.repository ?? new SiteRepository();
  const thresholds = options.thresholds ?? DEFAULT_THRESHOLDS;
  const now = options.now ?? (() => new Date());

  const app = express();
  app.use(express.json());

  /** Resolves viewer and scope together — the only way routes get site access. */
  function scope(request: Request): { viewer: Viewer; siteIds: string[]; query: ParsedQuery } {
    const viewer = resolveViewer(request.header("x-viewer-id") ?? undefined);
    const query = parseQuery(request);
    const siteIds = authorizeSiteScope(viewer, repository.listSiteIds(), query.siteIds);
    return { viewer, siteIds, query };
  }

  function overviewFor(siteIds: string[], query: ParsedQuery) {
    return buildFleetOverview(repository, siteIds, { from: query.from, to: query.to }, { thresholds, now });
  }

  /** Incidents from reporting sites, plus a gap incident for each silent site. */
  function incidentsFor(siteIds: string[], query: ParsedQuery) {
    const resolved = repository.latestSnapshotPerSite({ siteIds, from: query.from, to: query.to });
    const detected = detectIncidents(resolved, thresholds);

    const reporting = new Set(resolved.map((entry) => entry.site.siteId));
    const detectedAtUtc = now().toISOString();
    const gaps = siteIds
      .filter((siteId) => !reporting.has(siteId))
      .map((siteId) =>
        telemetryGapIncident(siteId, repository.getSite(siteId)?.name ?? siteId, detectedAtUtc),
      );

    return sortIncidents([...detected, ...gaps]);
  }

  app.get("/", (_request, response) => {
    response.type("html").send(DASHBOARD_HTML);
  });

  app.get("/api/health", (_request, response) => {
    response.json({ status: "ok", sites: repository.listSiteIds().length });
  });

  app.get("/api/fleet/overview", (request, response, next) => {
    try {
      const { viewer, siteIds, query } = scope(request);
      response.json({ viewer: viewer.viewerId, ...overviewFor(siteIds, query) });
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/fleet/sites/:siteId", (request, response, next) => {
    try {
      const viewer = resolveViewer(request.header("x-viewer-id") ?? undefined);
      const query = parseQuery(request);
      const siteId = request.params.siteId;

      if (!repository.getSite(siteId)) {
        response.status(404).json({ error: `Unknown site: ${siteId}` });
        return;
      }

      // Requesting a single site is the same authorisation question as filtering
      // the overview to it, so it goes through the same check.
      const authorized = authorizeSiteScope(viewer, repository.listSiteIds(), [siteId]);
      const overview = overviewFor(authorized, query);
      const site = overview.sites[0];

      if (!site) {
        response.status(404).json({ error: `No telemetry for ${siteId} in the requested window` });
        return;
      }

      response.json({
        viewer: viewer.viewerId,
        generatedAtUtc: overview.generatedAtUtc,
        site,
        incidents: incidentsFor(authorized, query),
      });
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/incidents", (request, response, next) => {
    try {
      const { viewer, siteIds, query } = scope(request);
      const incidents = incidentsFor(siteIds, query);
      response.json({
        viewer: viewer.viewerId,
        generatedAtUtc: now().toISOString(),
        counts: {
          critical: incidents.filter((incident) => incident.severity === "critical").length,
          warning: incidents.filter((incident) => incident.severity === "warning").length,
          info: incidents.filter((incident) => incident.severity === "info").length,
        },
        incidents,
      });
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/reports/shift", (request, response, next) => {
    try {
      const { siteIds, query } = scope(request);
      const report = buildShiftReport(overviewFor(siteIds, query), incidentsFor(siteIds, query));

      if (request.query.format === "md") {
        response.type("text/markdown").send(report.markdown);
        return;
      }
      response.json(report);
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/exports/fleet.csv", (request, response, next) => {
    try {
      const { viewer, siteIds, query } = scope(request);
      assertExportAllowed(viewer);
      response
        .type("text/csv")
        .set("content-disposition", 'attachment; filename="fleet.csv"')
        .send(overviewToCsv(overviewFor(siteIds, query)));
    } catch (error) {
      next(error);
    }
  });

  app.use((error: unknown, _request: Request, response: Response, _next: NextFunction) => {
    if (error instanceof UnauthorizedError || error instanceof ForbiddenError || error instanceof BadRequestError) {
      response.status(error.status).json({ error: error.message });
      return;
    }
    response.status(500).json({ error: error instanceof Error ? error.message : "Unexpected error" });
  });

  return app;
}
