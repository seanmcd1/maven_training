/**
 * Single-page dashboard.
 *
 * Deliberately one dependency-free HTML string. The point of the PRD requirement
 * is that one screen shows every site at once; a separate frontend build would
 * add a lot of machinery without changing that outcome. Drilldown navigates to
 * the site endpoint, keeping the API as the single source of truth.
 */

export const DASHBOARD_HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Cross-site fleet overview</title>
<style>
  :root { color-scheme: light dark; }
  body { font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif; margin: 0; padding: 2rem; line-height: 1.5; }
  h1 { font-size: 1.4rem; margin: 0 0 0.25rem; }
  .sub { color: #6b7280; font-size: 0.85rem; margin-bottom: 1.5rem; }
  .controls { display: flex; flex-wrap: wrap; gap: 0.75rem; align-items: end; margin-bottom: 1.5rem; }
  label { display: block; font-size: 0.75rem; text-transform: uppercase; letter-spacing: 0.04em; color: #6b7280; margin-bottom: 0.25rem; }
  input, select, button { font: inherit; padding: 0.4rem 0.6rem; border: 1px solid #d1d5db; border-radius: 6px; background: transparent; color: inherit; }
  button { cursor: pointer; }
  .cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 0.75rem; margin-bottom: 1.5rem; }
  .card { border: 1px solid #e5e7eb; border-radius: 8px; padding: 0.75rem 1rem; }
  .card .value { font-size: 1.5rem; font-weight: 600; }
  .card .label { font-size: 0.7rem; text-transform: uppercase; letter-spacing: 0.04em; color: #6b7280; }
  table { width: 100%; border-collapse: collapse; font-size: 0.9rem; }
  th, td { text-align: left; padding: 0.5rem 0.6rem; border-bottom: 1px solid #e5e7eb; }
  th { font-size: 0.72rem; text-transform: uppercase; letter-spacing: 0.04em; color: #6b7280; }
  td.num, th.num { text-align: right; font-variant-numeric: tabular-nums; }
  tr.drill { cursor: pointer; }
  tr.drill:hover { background: rgba(127,127,127,0.08); }
  .pill { display: inline-block; padding: 0.1rem 0.45rem; border-radius: 999px; font-size: 0.72rem; font-weight: 600; }
  .critical { background: #fee2e2; color: #991b1b; }
  .warning { background: #fef3c7; color: #92400e; }
  .ok { background: #dcfce7; color: #166534; }
  .error-box { border: 1px solid #fca5a5; background: #fef2f2; color: #991b1b; padding: 0.75rem 1rem; border-radius: 8px; }
  section { margin-bottom: 2rem; }
  h2 { font-size: 1rem; margin: 0 0 0.6rem; }
  pre { background: rgba(127,127,127,0.1); padding: 1rem; border-radius: 8px; overflow-x: auto; font-size: 0.8rem; }
</style>
</head>
<body>
<h1>Cross-site fleet overview</h1>
<div class="sub" id="meta">Loading…</div>

<div class="controls">
  <div>
    <label for="viewer">Viewer</label>
    <select id="viewer">
      <option value="internal-operator">Internal Operator (all sites)</option>
      <option value="pw-ops-lead">Pacific Warehousing — Ops Lead</option>
      <option value="pw-site-oakland">Pacific Warehousing — Oakland Supervisor</option>
      <option value="ml-ops-lead">Meridian Logistics — Ops Lead</option>
    </select>
  </div>
  <div>
    <label for="siteIds">Sites (comma separated, blank = all granted)</label>
    <input id="siteIds" placeholder="pw-oak,pw-tac" size="24" />
  </div>
  <div>
    <label for="from">From</label>
    <input id="from" type="date" />
  </div>
  <div>
    <label for="to">To</label>
    <input id="to" type="date" />
  </div>
  <button id="refresh">Refresh</button>
  <button id="export">Export CSV</button>
</div>

<div id="error" hidden class="error-box"></div>

<section>
  <div class="cards" id="cards"></div>
</section>

<section>
  <h2>Sites <span class="sub">(click a row to drill down)</span></h2>
  <table>
    <thead>
      <tr>
        <th>Site</th><th>Account</th>
        <th class="num">Robots</th><th class="num">Availability</th>
        <th class="num">Utilisation</th><th class="num">Avg battery</th>
        <th class="num">Tasks</th><th class="num">Per hour</th><th>Status</th>
      </tr>
    </thead>
    <tbody id="siteRows"></tbody>
  </table>
</section>

<section>
  <h2>Incidents</h2>
  <table>
    <thead>
      <tr><th>Severity</th><th>Site</th><th>Type</th><th>Detail</th><th>Detected (UTC)</th></tr>
    </thead>
    <tbody id="incidentRows"></tbody>
  </table>
</section>

<section id="drilldown" hidden>
  <h2>Site drilldown</h2>
  <pre id="drilldownBody"></pre>
</section>

<script>
  const $ = (id) => document.getElementById(id);

  function queryString() {
    const params = new URLSearchParams();
    const siteIds = $("siteIds").value.trim();
    if (siteIds) params.set("siteIds", siteIds);
    if ($("from").value) params.set("from", $("from").value);
    if ($("to").value) params.set("to", $("to").value);
    const qs = params.toString();
    return qs ? "?" + qs : "";
  }

  async function api(path) {
    const response = await fetch(path, { headers: { "x-viewer-id": $("viewer").value } });
    const body = await response.json();
    if (!response.ok) throw new Error(body.error || response.statusText);
    return body;
  }

  function card(label, value) {
    return '<div class="card"><div class="value">' + value + '</div><div class="label">' + label + '</div></div>';
  }

  function statusPill(site) {
    if (site.statusCounts.error > 0 || site.statusCounts.offline > 0) {
      return '<span class="pill critical">' + (site.statusCounts.error + site.statusCounts.offline) + ' down</span>';
    }
    if (site.staleHeartbeatCount > 0) return '<span class="pill warning">stale</span>';
    return '<span class="pill ok">healthy</span>';
  }

  async function drilldown(siteId) {
    const detail = await api("/api/fleet/sites/" + encodeURIComponent(siteId) + queryString());
    $("drilldownBody").textContent = JSON.stringify(detail, null, 2);
    $("drilldown").hidden = false;
    $("drilldown").scrollIntoView({ behavior: "smooth" });
  }

  async function load() {
    $("error").hidden = true;
    try {
      const [overview, incidents] = await Promise.all([
        api("/api/fleet/overview" + queryString()),
        api("/api/incidents" + queryString()),
      ]);
      const t = overview.totals;

      $("meta").textContent =
        "Generated " + overview.generatedAtUtc + " · " + t.siteCount + " site(s)" +
        (overview.sitesWithoutData.length ? " · no telemetry: " + overview.sitesWithoutData.join(", ") : "");

      $("cards").innerHTML = [
        card("Robots", t.robotCount),
        card("Availability", t.availabilityPct + "%"),
        card("Utilisation", t.utilisationPct + "%"),
        card("Avg battery", t.avgBatteryPct + "%"),
        card("Tasks", t.tasksCompleted),
        card("Per hour", t.throughputPerHour),
      ].join("");

      $("siteRows").innerHTML = overview.sites.map((site) =>
        '<tr class="drill" data-site="' + site.siteId + '">' +
        "<td>" + site.siteName + "</td><td>" + site.account + "</td>" +
        '<td class="num">' + site.robotCount + "</td>" +
        '<td class="num">' + site.availabilityPct + "%</td>" +
        '<td class="num">' + site.utilisationPct + "%</td>" +
        '<td class="num">' + site.avgBatteryPct + "%</td>" +
        '<td class="num">' + site.tasksCompleted + "</td>" +
        '<td class="num">' + site.throughputPerHour + "</td>" +
        "<td>" + statusPill(site) + "</td></tr>"
      ).join("") || '<tr><td colspan="9">No sites reported telemetry in this window.</td></tr>';

      for (const row of document.querySelectorAll("tr.drill")) {
        row.addEventListener("click", () => drilldown(row.dataset.site).catch(showError));
      }

      $("incidentRows").innerHTML = incidents.incidents.map((incident) =>
        '<tr><td><span class="pill ' + incident.severity + '">' + incident.severity + "</span></td>" +
        "<td>" + incident.siteName + "</td><td>" + incident.type + "</td>" +
        "<td>" + incident.message + "</td><td>" + incident.detectedAtUtc + "</td></tr>"
      ).join("") || '<tr><td colspan="5">No incidents.</td></tr>';
    } catch (error) {
      showError(error);
    }
  }

  function showError(error) {
    $("error").hidden = false;
    $("error").textContent = error.message;
  }

  $("refresh").addEventListener("click", load);
  $("viewer").addEventListener("change", load);
  $("export").addEventListener("click", async () => {
    try {
      const response = await fetch("/api/exports/fleet.csv" + queryString(), {
        headers: { "x-viewer-id": $("viewer").value },
      });
      if (!response.ok) throw new Error((await response.json()).error || response.statusText);
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = "fleet.csv";
      link.click();
      URL.revokeObjectURL(url);
    } catch (error) {
      showError(error);
    }
  });

  load();
</script>
</body>
</html>
`;
