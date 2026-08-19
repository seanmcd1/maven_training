/**
 * Alert dispatch with deduplication.
 *
 * The failure mode this guards against is not missing an alert, it is sending the
 * same one every polling interval until someone mutes the channel. Each incident
 * is sent at most once per cooldown window, keyed by its deterministic ID.
 *
 * Escalation is the deliberate exception: if an incident's severity worsens, it
 * goes out immediately regardless of cooldown. A warning becoming critical is new
 * information and suppressing it would defeat the purpose.
 */

import type { Incident, IncidentSeverity } from "./incidentDetector.js";

export interface AlertSink {
  name: string;
  send(incident: Incident): Promise<void> | void;
}

export interface AlertDispatcherOptions {
  cooldownMs?: number;
  /** Injectable clock so cooldown behaviour is testable without waiting. */
  now?: () => number;
}

export interface DispatchResult {
  sent: Incident[];
  suppressed: Incident[];
  failures: { incidentId: string; sink: string; error: string }[];
}

const SEVERITY_RANK: Record<IncidentSeverity, number> = {
  info: 0,
  warning: 1,
  critical: 2,
};

interface DeliveryRecord {
  lastSentMs: number;
  severity: IncidentSeverity;
}

export const DEFAULT_COOLDOWN_MS = 15 * 60 * 1000;

export class AlertDispatcher {
  private readonly sinks: AlertSink[];
  private readonly cooldownMs: number;
  private readonly now: () => number;
  private readonly delivered = new Map<string, DeliveryRecord>();

  constructor(sinks: AlertSink[], options: AlertDispatcherOptions = {}) {
    this.sinks = sinks;
    this.cooldownMs = options.cooldownMs ?? DEFAULT_COOLDOWN_MS;
    this.now = options.now ?? (() => Date.now());
  }

  private shouldSend(incident: Incident): boolean {
    const previous = this.delivered.get(incident.id);
    if (!previous) {
      return true;
    }
    if (SEVERITY_RANK[incident.severity] > SEVERITY_RANK[previous.severity]) {
      return true;
    }
    return this.now() - previous.lastSentMs >= this.cooldownMs;
  }

  async dispatch(incidents: Incident[]): Promise<DispatchResult> {
    const result: DispatchResult = { sent: [], suppressed: [], failures: [] };

    for (const incident of incidents) {
      if (!this.shouldSend(incident)) {
        result.suppressed.push(incident);
        continue;
      }

      // Record before sending so a flapping sink cannot cause a retry storm.
      this.delivered.set(incident.id, { lastSentMs: this.now(), severity: incident.severity });

      for (const sink of this.sinks) {
        try {
          await sink.send(incident);
        } catch (error) {
          result.failures.push({
            incidentId: incident.id,
            sink: sink.name,
            error: error instanceof Error ? error.message : String(error),
          });
        }
      }
      result.sent.push(incident);
    }

    return result;
  }
}

export function createConsoleSink(logger: (line: string) => void = console.warn): AlertSink {
  return {
    name: "console",
    send(incident) {
      logger(`[${incident.severity.toUpperCase()}] ${incident.siteName}: ${incident.message}`);
    },
  };
}

/** Collects incidents in memory. Used by the API to expose recent alert activity. */
export class InMemorySink implements AlertSink {
  readonly name = "memory";
  readonly received: Incident[] = [];

  send(incident: Incident): void {
    this.received.push(incident);
  }
}
