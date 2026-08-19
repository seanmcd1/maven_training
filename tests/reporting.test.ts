import { describe, expect, it } from "vitest";

import { buildFleetOverview } from "../src/aggregation/fleetRollup.js";
import { SiteRepository } from "../src/data/siteRepository.js";
import { detectIncidents } from "../src/incidents/incidentDetector.js";
import { overviewToCsv } from "../src/reporting/csvExport.js";
import { buildShiftReport } from "../src/reporting/reportBuilder.js";

const now = () => new Date("2026-08-19T06:00:00.000Z");

function overviewFor(siteIds: string[]) {
  const repository = new SiteRepository();
  return {
    repository,
    overview: buildFleetOverview(repository, siteIds, {}, { now }),
  };
}

describe("buildShiftReport", () => {
  it("leads with the fleet summary and includes a section per site", () => {
    const { repository, overview } = overviewFor(["pw-oak", "pw-tac", "pw-phx"]);
    const incidents = detectIncidents(repository.latestSnapshotPerSite({ siteIds: ["pw-oak", "pw-tac", "pw-phx"] }));

    const report = buildShiftReport(overview, incidents);

    expect(report.markdown).toContain("# Cross-site fleet shift report");
    expect(report.markdown.indexOf("## Fleet summary")).toBeLessThan(report.markdown.indexOf("## Site detail"));
    expect(report.markdown).toContain("Pacific Warehousing — Oakland");
    expect(report.markdown).toContain("Pacific Warehousing — Tacoma");
    expect(report.markdown).toContain("Pacific Warehousing — Phoenix");
  });

  it("surfaces Tacoma's faults in the needs-attention section", () => {
    const { repository, overview } = overviewFor(["pw-tac"]);
    const incidents = detectIncidents(repository.latestSnapshotPerSite({ siteIds: ["pw-tac"] }));

    const report = buildShiftReport(overview, incidents);

    expect(report.markdown).toContain("## Needs attention");
    expect(report.markdown).toContain("LIFT_JAM");
    expect(report.incidents.some((incident) => incident.type === "site_degraded")).toBe(true);
  });

  it("says so plainly when there is nothing outstanding", () => {
    const { overview } = overviewFor(["pw-oak"]);

    expect(buildShiftReport(overview, []).markdown).toContain("Nothing outstanding across the fleet.");
  });

  it("renders each site's window end in its own timezone alongside UTC", () => {
    const { overview } = overviewFor(["pw-phx", "ml-atl"]);
    const report = buildShiftReport(overview, []);

    expect(report.markdown).toContain("site local");
    expect(report.markdown).toContain("2026-08-19T05:00:00.000Z");
  });

  it("calls out telemetry gaps for silent sites", () => {
    const repository = new SiteRepository();
    const overview = buildFleetOverview(
      repository,
      ["pw-oak", "pw-tac"],
      { from: "2026-08-18T20:00:00.000Z", to: "2026-08-18T21:30:00.000Z" },
      { now },
    );

    const report = buildShiftReport(overview, []);

    expect(report.markdown).toContain("## Telemetry gaps");
    expect(report.markdown).toContain("pw-tac");
  });
});

describe("overviewToCsv", () => {
  it("emits a header, one row per site, and a fleet total row", () => {
    const { overview } = overviewFor(["pw-oak", "pw-phx"]);
    const lines = overviewToCsv(overview).trim().split("\n");

    expect(lines[0]).toContain("site_id,site_name,account");
    expect(lines).toHaveLength(4);
    expect(lines[3]).toMatch(/^FLEET,/);
  });

  it("keeps the fleet row consistent with the overview totals", () => {
    const { overview } = overviewFor(["pw-oak", "pw-tac", "pw-phx"]);
    const fleetRow = overviewToCsv(overview).trim().split("\n").at(-1) ?? "";

    expect(fleetRow).toContain(String(overview.totals.tasksCompleted));
    expect(fleetRow).toContain(String(overview.totals.robotCount));
  });

  it("quotes site names containing a comma", () => {
    const repository = new SiteRepository(
      [{ siteId: "x", name: "Site, With Comma", account: "A", region: "r", timezone: "UTC" }],
      [
        {
          siteId: "x",
          capturedAt: "2026-08-18T22:00:00Z",
          windowSeconds: 3600,
          robots: [
            { robotId: "r1", status: "active", batteryPercent: 50, tasksCompleted: 1, activeSeconds: 60, lastHeartbeat: "2026-08-18T21:59:50Z" },
          ],
        },
      ],
    );

    const csv = overviewToCsv(buildFleetOverview(repository, ["x"], {}, { now }));

    expect(csv).toContain('"Site, With Comma"');
  });
});
