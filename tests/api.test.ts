import request from "supertest";
import { describe, expect, it } from "vitest";

import { createServer } from "../src/api/server.js";

const app = createServer({ now: () => new Date("2026-08-19T06:00:00.000Z") });

const OPERATOR = "internal-operator";
const PW_LEAD = "pw-ops-lead";
const OAKLAND_SUPERVISOR = "pw-site-oakland";
const ML_LEAD = "ml-ops-lead";

describe("authentication and authorisation", () => {
  it("rejects a request with no viewer header", async () => {
    const response = await request(app).get("/api/fleet/overview");

    expect(response.status).toBe(401);
  });

  it("rejects an unknown viewer", async () => {
    const response = await request(app).get("/api/fleet/overview").set("x-viewer-id", "nobody");

    expect(response.status).toBe(401);
  });

  it("scopes the overview to the viewer's granted sites", async () => {
    const response = await request(app).get("/api/fleet/overview").set("x-viewer-id", ML_LEAD);

    expect(response.status).toBe(200);
    expect(response.body.sites.map((site: { siteId: string }) => site.siteId)).toEqual(["ml-atl", "ml-chi"]);
  });

  it("returns 403 rather than silently dropping a forbidden site from the filter", async () => {
    const response = await request(app)
      .get("/api/fleet/overview?siteIds=pw-oak,ml-chi")
      .set("x-viewer-id", PW_LEAD);

    expect(response.status).toBe(403);
    expect(response.body.error).toContain("ml-chi");
  });

  it("blocks drilldown into a site outside the viewer's grant", async () => {
    const response = await request(app).get("/api/fleet/sites/pw-tac").set("x-viewer-id", OAKLAND_SUPERVISOR);

    expect(response.status).toBe(403);
  });

  it("allows drilldown into a granted site", async () => {
    const response = await request(app).get("/api/fleet/sites/pw-oak").set("x-viewer-id", OAKLAND_SUPERVISOR);

    expect(response.status).toBe(200);
    expect(response.body.site.siteId).toBe("pw-oak");
  });

  it("blocks export for a viewer without the export grant", async () => {
    const response = await request(app).get("/api/exports/fleet.csv").set("x-viewer-id", OAKLAND_SUPERVISOR);

    expect(response.status).toBe(403);
  });
});

describe("GET /api/fleet/overview", () => {
  it("returns fleet totals across every site for an operator", async () => {
    const response = await request(app).get("/api/fleet/overview").set("x-viewer-id", OPERATOR);

    expect(response.status).toBe(200);
    expect(response.body.totals.siteCount).toBe(5);
    expect(response.body.totals.robotCount).toBe(16);
  });

  it("honours a site filter within the grant", async () => {
    const response = await request(app).get("/api/fleet/overview?siteIds=pw-oak").set("x-viewer-id", PW_LEAD);

    expect(response.body.sites).toHaveLength(1);
    expect(response.body.sitesWithoutData).toEqual([]);
  });

  it("honours a time-range filter", async () => {
    const response = await request(app)
      .get("/api/fleet/overview?from=2026-08-18T20:00:00.000Z&to=2026-08-18T21:30:00.000Z")
      .set("x-viewer-id", PW_LEAD);

    expect(response.body.sites.map((site: { siteId: string }) => site.siteId)).toEqual(["pw-oak"]);
    expect(response.body.sitesWithoutData).toEqual(["pw-phx", "pw-tac"]);
  });

  it("rejects a malformed date filter", async () => {
    const response = await request(app).get("/api/fleet/overview?from=yesterday").set("x-viewer-id", OPERATOR);

    expect(response.status).toBe(400);
  });
});

describe("GET /api/fleet/sites/:siteId", () => {
  it("404s for a site that does not exist", async () => {
    const response = await request(app).get("/api/fleet/sites/nope").set("x-viewer-id", OPERATOR);

    expect(response.status).toBe(404);
  });

  it("404s when a real site has no telemetry in the window", async () => {
    const response = await request(app)
      .get("/api/fleet/sites/pw-tac?from=2026-08-18T20:00:00.000Z&to=2026-08-18T21:30:00.000Z")
      .set("x-viewer-id", PW_LEAD);

    expect(response.status).toBe(404);
  });

  it("includes the site's incidents alongside its metrics", async () => {
    const response = await request(app).get("/api/fleet/sites/pw-tac").set("x-viewer-id", PW_LEAD);

    expect(response.status).toBe(200);
    expect(response.body.incidents.some((incident: { type: string }) => incident.type === "robot_error")).toBe(true);
  });
});

describe("GET /api/incidents", () => {
  it("returns severity counts and a ranked list", async () => {
    const response = await request(app).get("/api/incidents").set("x-viewer-id", OPERATOR);

    expect(response.status).toBe(200);
    expect(response.body.counts.critical).toBeGreaterThan(0);
    expect(response.body.incidents[0].severity).toBe("critical");
  });

  it("raises a telemetry gap for a scoped site that reported nothing", async () => {
    const response = await request(app)
      .get("/api/incidents?from=2026-08-18T20:00:00.000Z&to=2026-08-18T21:30:00.000Z")
      .set("x-viewer-id", PW_LEAD);

    const gaps = response.body.incidents.filter((incident: { type: string }) => incident.type === "telemetry_gap");
    expect(gaps.map((gap: { siteId: string }) => gap.siteId).sort()).toEqual(["pw-phx", "pw-tac"]);
  });

  it("does not leak incidents from sites outside the grant", async () => {
    const response = await request(app).get("/api/incidents").set("x-viewer-id", ML_LEAD);

    const siteIds = new Set(response.body.incidents.map((incident: { siteId: string }) => incident.siteId));
    expect([...siteIds].every((siteId) => String(siteId).startsWith("ml-"))).toBe(true);
  });
});

describe("GET /api/reports/shift", () => {
  it("returns JSON by default", async () => {
    const response = await request(app).get("/api/reports/shift").set("x-viewer-id", PW_LEAD);

    expect(response.status).toBe(200);
    expect(response.body.overview.totals.siteCount).toBe(3);
    expect(typeof response.body.markdown).toBe("string");
  });

  it("returns markdown when asked", async () => {
    const response = await request(app).get("/api/reports/shift?format=md").set("x-viewer-id", PW_LEAD);

    expect(response.headers["content-type"]).toContain("text/markdown");
    expect(response.text).toContain("# Cross-site fleet shift report");
  });
});

describe("GET /api/exports/fleet.csv", () => {
  it("returns a CSV attachment scoped to the viewer", async () => {
    const response = await request(app).get("/api/exports/fleet.csv").set("x-viewer-id", ML_LEAD);

    expect(response.status).toBe(200);
    expect(response.headers["content-type"]).toContain("text/csv");
    expect(response.headers["content-disposition"]).toContain("fleet.csv");
    expect(response.text).toContain("ml-chi");
    expect(response.text).not.toContain("pw-oak");
  });
});

describe("dashboard and health", () => {
  it("serves the dashboard page", async () => {
    const response = await request(app).get("/");

    expect(response.status).toBe(200);
    expect(response.text).toContain("Cross-site fleet overview");
  });

  it("reports health without authentication", async () => {
    const response = await request(app).get("/api/health");

    expect(response.body).toMatchObject({ status: "ok", sites: 5 });
  });
});
