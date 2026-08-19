import { describe, expect, it } from "vitest";

import { AlertDispatcher, InMemorySink, type AlertSink } from "../src/incidents/alertDispatcher.js";
import { detectSiteIncidents, type Incident } from "../src/incidents/incidentDetector.js";
import type { ResolvedSnapshot, RobotTelemetry, Site } from "../src/types.js";

const site: Site = {
  siteId: "tac",
  name: "Tacoma",
  account: "Pacific Warehousing Co",
  region: "us-west",
  timezone: "America/Los_Angeles",
};

function resolved(robots: RobotTelemetry[]): ResolvedSnapshot {
  return {
    site,
    snapshot: {
      siteId: site.siteId,
      capturedAt: "2026-08-18T22:00:00-07:00",
      windowSeconds: 8 * 3600,
      robots,
    },
  };
}

const healthy: RobotTelemetry = {
  robotId: "ok",
  status: "active",
  batteryPercent: 80,
  tasksCompleted: 100,
  activeSeconds: 20_000,
  lastHeartbeat: "2026-08-18T21:59:50-07:00",
};

function typesFor(robots: RobotTelemetry[]): string[] {
  return detectSiteIncidents(resolved(robots)).map((incident) => incident.type);
}

describe("detectSiteIncidents", () => {
  it("finds nothing wrong with a healthy site", () => {
    expect(typesFor([healthy, { ...healthy, robotId: "ok2" }])).toEqual([]);
  });

  it("raises a critical incident for an errored robot and carries the error code", () => {
    const incidents = detectSiteIncidents(
      resolved([healthy, { ...healthy, robotId: "bad", status: "error", errorCode: "LIFT_JAM" }]),
    );
    const errorIncident = incidents.find((incident) => incident.type === "robot_error");

    expect(errorIncident?.severity).toBe("critical");
    expect(errorIncident?.evidence.errorCode).toBe("LIFT_JAM");
  });

  it("does not warn about low battery while a robot is charging", () => {
    expect(typesFor([{ ...healthy, robotId: "chg", status: "charging", batteryPercent: 5 }])).toEqual([]);
  });

  it("warns about low battery when a robot is not charging", () => {
    expect(typesFor([healthy, { ...healthy, robotId: "low", batteryPercent: 9 }])).toContain("battery_critical");
  });

  it("treats a robot that claims to be active but stopped reporting as stale", () => {
    const types = typesFor([healthy, { ...healthy, robotId: "quiet", lastHeartbeat: "2026-08-18T21:30:00-07:00" }]);

    expect(types).toContain("stale_telemetry");
  });

  it("does not double-report an offline robot as stale", () => {
    const types = typesFor([
      healthy,
      healthy,
      healthy,
      { ...healthy, robotId: "down", status: "offline", lastHeartbeat: "2026-08-18T20:00:00-07:00" },
    ]);

    expect(types).toContain("robot_offline");
    expect(types).not.toContain("stale_telemetry");
  });

  it("escalates to a site-wide incident once availability drops past the threshold", () => {
    const types = typesFor([
      healthy,
      { ...healthy, robotId: "down", status: "offline" },
      { ...healthy, robotId: "bad", status: "error" },
    ]);

    expect(types).toContain("site_degraded");
  });

  it("ranks critical incidents ahead of warnings", () => {
    const incidents = detectSiteIncidents(
      resolved([
        { ...healthy, robotId: "low", batteryPercent: 5 },
        { ...healthy, robotId: "bad", status: "error" },
      ]),
    );

    expect(incidents[0]?.severity).toBe("critical");
  });

  it("produces stable IDs so the same fault is recognisable across polls", () => {
    const first = detectSiteIncidents(resolved([{ ...healthy, robotId: "bad", status: "error" }]));
    const second = detectSiteIncidents(resolved([{ ...healthy, robotId: "bad", status: "error" }]));

    expect(first.map((incident) => incident.id)).toEqual(second.map((incident) => incident.id));
  });
});

function incident(overrides: Partial<Incident> = {}): Incident {
  return {
    id: "tac:robot_error:bad",
    type: "robot_error",
    severity: "critical",
    siteId: "tac",
    siteName: "Tacoma",
    robotId: "bad",
    message: "bad reported an error",
    detectedAtUtc: "2026-08-19T05:00:00.000Z",
    evidence: {},
    ...overrides,
  };
}

describe("AlertDispatcher", () => {
  it("sends a newly seen incident", async () => {
    const sink = new InMemorySink();
    const result = await new AlertDispatcher([sink]).dispatch([incident()]);

    expect(result.sent).toHaveLength(1);
    expect(sink.received).toHaveLength(1);
  });

  it("suppresses a repeat of the same incident inside the cooldown window", async () => {
    const sink = new InMemorySink();
    let clock = 0;
    const dispatcher = new AlertDispatcher([sink], { cooldownMs: 60_000, now: () => clock });

    await dispatcher.dispatch([incident()]);
    clock = 30_000;
    const second = await dispatcher.dispatch([incident()]);

    expect(second.sent).toHaveLength(0);
    expect(second.suppressed).toHaveLength(1);
    expect(sink.received).toHaveLength(1);
  });

  it("sends again once the cooldown has elapsed", async () => {
    const sink = new InMemorySink();
    let clock = 0;
    const dispatcher = new AlertDispatcher([sink], { cooldownMs: 60_000, now: () => clock });

    await dispatcher.dispatch([incident()]);
    clock = 60_000;
    await dispatcher.dispatch([incident()]);

    expect(sink.received).toHaveLength(2);
  });

  it("breaks cooldown when an incident escalates in severity", async () => {
    const sink = new InMemorySink();
    let clock = 0;
    const dispatcher = new AlertDispatcher([sink], { cooldownMs: 60_000, now: () => clock });

    await dispatcher.dispatch([incident({ severity: "warning" })]);
    clock = 1_000;
    const escalated = await dispatcher.dispatch([incident({ severity: "critical" })]);

    expect(escalated.sent).toHaveLength(1);
    expect(sink.received).toHaveLength(2);
  });

  it("does not break cooldown when severity de-escalates", async () => {
    const sink = new InMemorySink();
    let clock = 0;
    const dispatcher = new AlertDispatcher([sink], { cooldownMs: 60_000, now: () => clock });

    await dispatcher.dispatch([incident({ severity: "critical" })]);
    clock = 1_000;
    const result = await dispatcher.dispatch([incident({ severity: "warning" })]);

    expect(result.suppressed).toHaveLength(1);
  });

  it("records a sink failure without losing the other sinks", async () => {
    const working = new InMemorySink();
    const broken: AlertSink = {
      name: "broken",
      send() {
        throw new Error("webhook unreachable");
      },
    };

    const result = await new AlertDispatcher([broken, working]).dispatch([incident()]);

    expect(result.sent).toHaveLength(1);
    expect(working.received).toHaveLength(1);
    expect(result.failures[0]).toMatchObject({ sink: "broken", error: "webhook unreachable" });
  });
});
