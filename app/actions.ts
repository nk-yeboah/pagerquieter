"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { correlate, type Cluster } from "@/lib/correlation";
import { getDb, runBatch, type Db } from "@/lib/db";
import { getAnchor, getIncident } from "@/lib/queries";
import { analyzeCluster } from "@/lib/rootcause";
import { ensureSeeded } from "@/lib/seed";
import { getScenario } from "@/lib/scenarios";
import type { AlertRecord, AlertStatus, ServiceRecord, Severity } from "@/lib/types";

function refresh() {
  revalidatePath("/", "layout");
}

async function currentActor(): Promise<string> {
  const db = await getDb();
  const now = new Date().toISOString();
  const shift = await db
    .prepare(
      "SELECT engineer_name FROM on_call_shifts WHERE role = 'Primary on-call' AND start_time <= ? AND end_time >= ? LIMIT 1",
    )
    .bind(now, now)
    .first<{ engineer_name: string }>();
  return shift?.engineer_name ?? "Priya Raman";
}

async function nextIncidentId(db: Db): Promise<string> {
  const row = await db
    .prepare("SELECT id FROM incidents ORDER BY CAST(SUBSTR(id, 5) AS INTEGER) DESC LIMIT 1")
    .first<{ id: string }>();
  const last = row?.id ? Number(row.id.replace("INC-", "")) : 2040;
  return `INC-${(Number.isFinite(last) ? last : 2040) + 1}`;
}

export async function acknowledgeIncident(formData: FormData) {
  await ensureSeeded();
  const id = String(formData.get("incidentId") ?? "");
  if (!id) return;
  const db = await getDb();
  const actor = await currentActor();
  const incident = await getIncident(id);
  if (!incident) return;

  const now = new Date().toISOString();
  await runBatch([
    db
      .prepare(
        "UPDATE incidents SET status = CASE WHEN status = 'open' THEN 'acknowledged' ELSE status END, acknowledged_at = COALESCE(acknowledged_at, ?), acknowledged_by = COALESCE(acknowledged_by, ?) WHERE id = ?",
      )
      .bind(now, actor, id),
    db
      .prepare("UPDATE alerts SET status = 'acknowledged' WHERE status = 'firing' AND id IN (SELECT alert_id FROM alert_incident_links WHERE incident_id = ?)")
      .bind(id),
    db
      .prepare(
        "INSERT INTO timeline_events (incident_id, timestamp, event_type, description, actor) VALUES (?, ?, 'acknowledge', ?, ?)",
      )
      .bind(id, now, `${actor} acknowledged ${id} from the incident view — one acknowledgement for ${incident.alerts.length} alerts.`, actor),
  ]);
  refresh();
}

export async function resolveIncident(formData: FormData) {
  await ensureSeeded();
  const id = String(formData.get("incidentId") ?? "");
  if (!id) return;
  const db = await getDb();
  const actor = await currentActor();
  const now = new Date().toISOString();

  await runBatch([
    db
      .prepare("UPDATE incidents SET status = 'resolved', resolved_at = ? WHERE id = ?")
      .bind(now, id),
    db
      .prepare(
        "UPDATE alerts SET status = 'resolved', resolved_at = ? WHERE status != 'resolved' AND id IN (SELECT alert_id FROM alert_incident_links WHERE incident_id = ?)",
      )
      .bind(now, id),
    db
      .prepare(
        "INSERT INTO timeline_events (incident_id, timestamp, event_type, description, actor) VALUES (?, ?, 'resolved', ?, ?)",
      )
      .bind(id, now, `${actor} resolved ${id}. All correlated alerts closed together.`, actor),
  ]);
  refresh();
}

export async function suppressDuplicates(formData: FormData) {
  await ensureSeeded();
  const id = String(formData.get("incidentId") ?? "");
  if (!id) return;
  const db = await getDb();
  const actor = await currentActor();
  const now = new Date().toISOString();

  const result = (await db
    .prepare(
      `UPDATE notifications SET status = 'suppressed', suppressed_reason = ?
       WHERE incident_id = ? AND status = 'sent'
       AND alert_id NOT IN (SELECT alert_id FROM alert_incident_links WHERE incident_id = ?)`,
    )
    .bind("Manually suppressed as a duplicate from the incident view.", id, id)
    .run()) as { meta?: { changes?: number } };

  const changed = result?.meta?.changes ?? 0;
  await db
    .prepare(
      "INSERT INTO timeline_events (incident_id, timestamp, event_type, description, actor) VALUES (?, ?, 'suppress', ?, ?)",
    )
    .bind(
      id,
      now,
      changed > 0
        ? `${actor} suppressed ${changed} remaining duplicate page${changed === 1 ? "" : "s"} for ${id}.`
        : `${actor} confirmed duplicate suppression — no pending pages remained for ${id}.`,
      actor,
    )
    .run();
  refresh();
}

export async function addTimelineNote(formData: FormData) {
  await ensureSeeded();
  const id = String(formData.get("incidentId") ?? "");
  const note = String(formData.get("note") ?? "").trim().slice(0, 600);
  if (!id || !note) return;
  const db = await getDb();
  const actor = await currentActor();
  await db
    .prepare(
      "INSERT INTO timeline_events (incident_id, timestamp, event_type, description, actor) VALUES (?, ?, 'note', ?, ?)",
    )
    .bind(id, new Date().toISOString(), note, actor)
    .run();
  refresh();
}

export async function linkAlertToIncident(formData: FormData) {
  await ensureSeeded();
  const alertId = Number(formData.get("alertId"));
  const incidentId = String(formData.get("incidentId") ?? "");
  if (!alertId || !incidentId) return;
  const db = await getDb();
  const actor = await currentActor();
  const now = new Date().toISOString();

  await runBatch([
    db
      .prepare(
        `INSERT OR REPLACE INTO alert_incident_links (alert_id, incident_id, correlation_reason, similarity_score, signals)
         VALUES (?, ?, ?, 100, ?)`,
      )
      .bind(
        alertId,
        incidentId,
        `Manually linked by ${actor} during triage — verified as the same underlying issue.`,
        JSON.stringify([{ label: `manual link by ${actor}`, points: 100 }]),
      ),
    db
      .prepare(
        `UPDATE notifications SET status = 'suppressed', incident_id = ?, suppressed_reason = ?
         WHERE alert_id = ?`,
      )
      .bind(incidentId, "Linked manually to the incident — duplicate page suppressed.", alertId),
    db
      .prepare(
        `UPDATE incidents SET suppressed_count = (SELECT COUNT(*) FROM alert_incident_links WHERE incident_id = ?) - 1 WHERE id = ?`,
      )
      .bind(incidentId, incidentId),
    db
      .prepare(
        "INSERT INTO timeline_events (incident_id, timestamp, event_type, description, actor) VALUES (?, ?, 'link', ?, ?)",
      )
      .bind(incidentId, now, `${actor} manually linked alert #${alertId} to ${incidentId}.`, actor),
  ]);
  refresh();
}

export async function unlinkAlert(formData: FormData) {
  await ensureSeeded();
  const alertId = Number(formData.get("alertId"));
  const incidentId = String(formData.get("incidentId") ?? "");
  if (!alertId || !incidentId) return;
  const db = await getDb();
  const actor = await currentActor();
  const now = new Date().toISOString();

  await runBatch([
    db
      .prepare("DELETE FROM alert_incident_links WHERE alert_id = ? AND incident_id = ?")
      .bind(alertId, incidentId),
    db
      .prepare(
        `UPDATE notifications SET
           status = CASE WHEN (SELECT severity FROM alerts WHERE id = ?) = 'info' THEN 'suppressed' ELSE 'sent' END,
           incident_id = NULL,
           suppressed_reason = CASE WHEN (SELECT severity FROM alerts WHERE id = ?) = 'info'
             THEN 'Below paging threshold (P3/info) — logged to #alerts-feed.' ELSE NULL END
         WHERE alert_id = ?`,
      )
      .bind(alertId, alertId, alertId),
    db
      .prepare(
        `UPDATE incidents SET suppressed_count = MAX(0, (SELECT COUNT(*) FROM alert_incident_links WHERE incident_id = ?) - 1) WHERE id = ?`,
      )
      .bind(incidentId, incidentId),
    db
      .prepare(
        "INSERT INTO timeline_events (incident_id, timestamp, event_type, description, actor) VALUES (?, ?, 'unlink', ?, ?)",
      )
      .bind(incidentId, now, `${actor} unlinked alert #${alertId} from ${incidentId}.`, actor),
  ]);
  refresh();
}

type ServiceRow = ServiceRecord;

async function loadServices(db: Db): Promise<ServiceRow[]> {
  const rows = await db.prepare("SELECT * FROM services ORDER BY id").all<Record<string, unknown>>();
  return rows.results.map((row) => ({
    id: Number(row.id),
    name: String(row.name),
    tier: String(row.tier),
    owner_team: String(row.owner_team),
    environment: String(row.environment),
    description: String(row.description),
    dependencies: JSON.parse(String(row.dependencies ?? "[]")) as string[],
    baseline_error_rate: Number(row.baseline_error_rate),
    baseline_p99_ms: Number(row.baseline_p99_ms),
    baseline_saturation: Number(row.baseline_saturation),
  }));
}

export type SimulationState =
  | { status: "incident"; incidentId: string; alerts: number; suppressed: number; label: string }
  | { status: "noise"; alerts: number; suppressed: number; label: string }
  | { status: "error"; message: string }
  | null;

export async function runSimulation(
  _previous: SimulationState,
  formData: FormData,
): Promise<SimulationState> {
  await ensureSeeded();
  const scenarioId = String(formData.get("scenario") ?? "");
  const scenario = getScenario(scenarioId);
  if (!scenario) {
    return { status: "error", message: "Unknown scenario. Pick one of the five scenarios and try again." };
  }

  const db = await getDb();
  const services = await loadServices(db);
  const serviceId = (name: string) => services.find((s) => s.name === name)?.id ?? 1;
  const actor = await currentActor();
  const runAt = Date.now();
  const incidentIdSeed = await nextIncidentId(db);
  const runTag = `run:${runAt}`;

  const insertStatements = scenario.alerts.map((alert) =>
    db
      .prepare(
        `INSERT INTO alerts (title, severity, service_id, status, fired_at, resolved_at, alert_source, raw_message, metric_name, metric_value, threshold, tags, rule_name, fingerprint, endpoint, deployment, region)
         VALUES (?, ?, ?, 'firing', ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'us-east-1')`,
      )
      .bind(
        alert.title,
        alert.severity,
        serviceId(alert.service),
        new Date(runAt - alert.secondsAgo * 1000).toISOString(),
        alert.source,
        alert.message,
        alert.metric?.[0] ?? null,
        alert.metric?.[1] ?? null,
        alert.metric?.[2] ?? null,
        JSON.stringify([...alert.tags, runTag]),
        alert.rule,
        `${alert.service}:${alert.rule}:sim:${runAt}`,
        alert.endpoint ?? null,
        alert.deployment ?? null,
      ),
  );
  await runBatch(insertStatements);

  const tagNeedle = `%${runTag}%`;
  const alertRows = await db
    .prepare(
      `SELECT a.*, s.name AS service_name FROM alerts a JOIN services s ON s.id = a.service_id
       WHERE a.tags LIKE ? ORDER BY a.fired_at ASC`,
    )
    .bind(tagNeedle)
    .all<Record<string, unknown>>();

  const newAlerts: AlertRecord[] = alertRows.results.map((row) => ({
    id: Number(row.id),
    title: String(row.title),
    severity: String(row.severity) as Severity,
    service_id: Number(row.service_id),
    service_name: String(row.service_name),
    status: String(row.status) as AlertStatus,
    fired_at: String(row.fired_at),
    resolved_at: null,
    alert_source: String(row.alert_source),
    raw_message: String(row.raw_message),
    metric_name: row.metric_name ? String(row.metric_name) : null,
    metric_value: row.metric_value === null ? null : Number(row.metric_value),
    threshold: row.threshold === null ? null : Number(row.threshold),
    tags: JSON.parse(String(row.tags ?? "[]")) as string[],
    rule_name: row.rule_name ? String(row.rule_name) : null,
    fingerprint: row.fingerprint ? String(row.fingerprint) : null,
    endpoint: row.endpoint ? String(row.endpoint) : null,
    deployment: row.deployment ? String(row.deployment) : null,
    region: row.region ? String(row.region) : null,
  }));

  const correlation = correlate(newAlerts, services);
  const cluster: Cluster | undefined = correlation.clusters[0];
  const suppressed = cluster ? cluster.alerts.length - 1 : newAlerts.length;

  if (!cluster) {
    // Everything was classified as canary/synthetic noise — the desired outcome
    // for the false-positive storm scenario.
    const noiseIds = new Set([...correlation.noise, ...correlation.isolated].map((a) => a.id));
    await runBatch(
      newAlerts.map((alert) =>
        db
          .prepare(
            `INSERT INTO notifications (alert_id, incident_id, channel, recipient, sent_at, status, suppressed_reason)
             VALUES (?, NULL, 'slack', '#alerts-canary', ?, 'suppressed', ?)`,
          )
          .bind(
            alert.id,
            alert.fired_at,
            noiseIds.has(alert.id)
              ? "Canary/staging signal — excluded by correlation policy. No page sent."
              : "Below paging threshold — logged to #alerts-feed.",
          ),
      ),
    );
    await db
      .prepare(
        `INSERT INTO simulation_runs (scenario, started_at, alert_count, incident_id, summary) VALUES (?, ?, ?, NULL, ?)`,
      )
      .bind(
        scenario.id,
        new Date(runAt).toISOString(),
        newAlerts.length,
        `Simulated “${scenario.label}”: ${newAlerts.length} alerts fired, 0 incidents created, 0 pages sent. All traffic was tagged canary/staging and suppressed.`,
      )
      .run();
    refresh();
    return { status: "noise", alerts: newAlerts.length, suppressed: 0, label: scenario.label };
  }

  const analysis = analyzeCluster(cluster, services);
  const incidentId = incidentIdSeed;
  const now = new Date().toISOString();

  await db
    .prepare(
      `INSERT INTO incidents (id, title, status, severity, started_at, resolved_at, acknowledged_at, acknowledged_by, root_cause_hypothesis, confidence_score, affected_services, recommended_action, user_impact, evidence, checklist, correlation_summary, primary_alert_id, created_by, suppressed_count)
       VALUES (?, ?, 'open', ?, ?, NULL, NULL, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'simulation-console', ?)`,
    )
    .bind(
      incidentId,
      analysis.title,
      analysis.severity,
      cluster.startedAt,
      analysis.hypothesis,
      analysis.confidence,
      JSON.stringify(analysis.affectedServices),
      analysis.action,
      analysis.impact,
      JSON.stringify(analysis.evidence),
      JSON.stringify(analysis.checklist),
      analysis.summary,
      analysis.primaryAlertId,
      suppressed,
    )
    .run();

  const linkStatements = cluster.links.map((link) =>
    db
      .prepare(
        `INSERT OR REPLACE INTO alert_incident_links (alert_id, incident_id, correlation_reason, similarity_score, signals)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .bind(link.alertId, incidentId, link.reason, link.score, JSON.stringify(link.signals)),
  );

  const notificationStatements = cluster.alerts.map((alert) => {
    const primary = alert.id === analysis.primaryAlertId;
    return db
      .prepare(
        `INSERT INTO notifications (alert_id, incident_id, channel, recipient, sent_at, status, suppressed_reason)
         VALUES (?, ?, 'pagerduty', ?, ?, ?, ?)`,
      )
      .bind(
        alert.id,
        incidentId,
        primary ? actor : "Suppressed by correlation",
        alert.fired_at,
        primary ? "sent" : "suppressed",
        primary ? null : `Duplicate page folded into ${incidentId} — ${cluster.alerts.length} related alerts grouped into one page.`,
      );
  });

  await runBatch([...linkStatements, ...notificationStatements]);
  await runBatch([
    db
      .prepare(
        `INSERT INTO timeline_events (incident_id, timestamp, event_type, description, actor)
         VALUES (?, ?, 'detected', ?, 'simulation-console')`,
      )
      .bind(
        incidentId,
        cluster.startedAt,
        `Simulation “${scenario.label}” fired ${newAlerts.length} alerts over ${Math.round((runAt - new Date(cluster.startedAt).getTime()) / 60000)} minutes. Correlation created ${incidentId} with ${analysis.confidence}% confidence.`,
      ),
    db
      .prepare(
        `INSERT INTO timeline_events (incident_id, timestamp, event_type, description, actor)
         VALUES (?, ?, 'notification', ?, 'paging-gateway')`,
      )
      .bind(
        incidentId,
        now,
        `1 primary page routed to ${actor}. ${suppressed} duplicate page${suppressed === 1 ? "" : "s"} suppressed.`,
      ),
    db
      .prepare(
        `INSERT INTO simulation_runs (scenario, started_at, alert_count, incident_id, summary) VALUES (?, ?, ?, ?, ?)`,
      )
      .bind(
        scenario.id,
        new Date(runAt).toISOString(),
        newAlerts.length,
        incidentId,
        `Simulated “${scenario.label}”: ${newAlerts.length} alerts → 1 incident (${incidentId}), ${suppressed} duplicate pages suppressed.`,
      ),
  ]);

  refresh();
  return { status: "incident", incidentId, alerts: newAlerts.length, suppressed, label: scenario.label };
}

export async function resetDemo() {
  const { reseedDatabase } = await import("@/lib/seed");
  await reseedDatabase();
  refresh();
  redirect("/");
}

export async function seedIfNeeded() {
  await ensureSeeded();
  await getAnchor();
  refresh();
}
