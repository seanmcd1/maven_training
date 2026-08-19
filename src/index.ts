/**
 * Service entrypoint.
 *
 * Starts the API and runs one alert sweep at boot so a fleet that is already
 * degraded when the service comes up is reported immediately rather than at the
 * next poll.
 */

import { createServer } from "./api/server.js";
import { SiteRepository } from "./data/siteRepository.js";
import { AlertDispatcher, createConsoleSink } from "./incidents/alertDispatcher.js";
import { detectIncidents } from "./incidents/incidentDetector.js";

const PORT = Number(process.env.PORT ?? 3000);
const SWEEP_INTERVAL_MS = Number(process.env.ALERT_SWEEP_MS ?? 60_000);

const repository = new SiteRepository();
const dispatcher = new AlertDispatcher([createConsoleSink()]);

async function sweep(): Promise<void> {
  const incidents = detectIncidents(repository.latestSnapshotPerSite());
  const result = await dispatcher.dispatch(incidents);
  if (result.sent.length > 0 || result.suppressed.length > 0) {
    console.log(
      `[alerts] ${result.sent.length} sent, ${result.suppressed.length} suppressed by cooldown, ${result.failures.length} failed`,
    );
  }
}

createServer({ repository }).listen(PORT, () => {
  console.log(`Cross-site fleet visibility listening on http://localhost:${PORT}`);
  console.log(`Dashboard: http://localhost:${PORT}/  (set the viewer selector to choose a permission scope)`);
  void sweep();
  setInterval(() => void sweep(), SWEEP_INTERVAL_MS);
});
