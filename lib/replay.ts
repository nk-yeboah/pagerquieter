import { correlate, scorePair, toEngineAlert, type Signal } from "./correlation";
import { getDb, runBatch, type Db } from "./db";
import { analyzeCluster } from "./rootcause";
import { ensureSchema } from "./schema";
import { reseedDatabase } from "./seed";
import type { AlertRecord, AlertStatus, Severity, ServiceRecord } from "./types";

/**
 * Incident replay.
 *
 * A replay is a *recorded* 14-minute database outage played back in ~25
 * seconds. The alert sequence, the correlation decisions and the incident id
 * are fixed, so the same replay always produces exactly the same incident.
 * Progress lives in D1 (`replay_runs`), which is what lets a page refresh
 * mid-replay pick the timeline back up instead of starting over or creating a
 * second incident.
 */

export const REPLAY_ID = "database-outage";
export const REPLAY_INCIDENT_ID = "INC-2044";
export const REPLAY_DURATION_MS = 25000;
export const REPLAY_FINGERPRINT_PREFIX = "replay:database-outage";
export const REPLAY_THRESHOLD = 3; // correlation engine: 3 alerts incl. one critical

/** A claimed-but-never-started run older than this is treated as abandoned. */
const START_CLAIM_STALE_MS = 15000;

const ARRIVAL_STEP_MS = 3000;
const SIMULATED_START_MS = -14 * 60000;
const SIMULATED_STEP_MS = 2 * 60000;

type ReplayAlertSpec = {
  service: string;
  title: string;
  severity: Severity;
  source: string;
  message: string;
  metric?: [string, number, number];
  tags: string[];
  rule: string;
  endpoint?: string;
};

const prod = (...extra: string[]) => ["env:production", "region:us-east-1", ...extra];

/** The recorded outage: database-primary plus the four services that depend on it. */
export const REPLAY_ALERTS: ReplayAlertSpec[] = [
  {
    service: "database-primary",
    title: "PostgresConnectionPoolExhausted",
    severity: "critical",
    source: "prometheus",
    message:
      "database-primary connection pool at 200/200 (max_connections=200). 147 sessions idle in transaction; new connections queue for >900ms before failing.",
    metric: ["db_pool_used_pct", 100, 90],
    tags: prod("service:database-primary", "dependency:database-primary"),
    rule: "ConnectionPoolExhausted",
  },
  {
    service: "checkout-api",
    title: "HighErrorRate",
    severity: "critical",
    source: "datadog",
    message:
      "checkout-api 5xx rate 9.2% over 5m (threshold 2%). 63% of failures are 'timeout acquiring connection to database-primary' on POST /v2/checkout.",
    metric: ["error_rate_pct", 9.2, 2],
    tags: prod("dependency:database-primary", "endpoint:/v2/checkout"),
    rule: "HighErrorRate",
    endpoint: "/v2/checkout",
  },
  {
    service: "payments-service",
    title: "DBConnectionTimeout",
    severity: "critical",
    source: "datadog",
    message:
      "58 failed connection acquisitions to database-primary in 5m. Authorization circuit breaker opened for new requests.",
    metric: ["db_connection_timeouts", 58, 5],
    tags: prod("dependency:database-primary"),
    rule: "DBConnectionTimeout",
  },
  {
    service: "inventory-service",
    title: "HighErrorRate",
    severity: "critical",
    source: "prometheus",
    message:
      "inventory-service 5xx rate 5.4% on POST /v1/reservations (threshold 1%). Errors are 'could not obtain connection within 900ms' against database-primary.",
    metric: ["error_rate_pct", 5.4, 1],
    tags: prod("dependency:database-primary", "endpoint:/v1/reservations"),
    rule: "HighErrorRate",
    endpoint: "/v1/reservations",
  },
  {
    service: "notification-worker",
    title: "QueueBacklogGrowing",
    severity: "warning",
    source: "cloudwatch",
    message:
      "queue:notifications depth 19,800 (threshold 5,000). Consumers are blocked on order-confirmation writes to database-primary.",
    metric: ["queue_depth", 19800, 5000],
    tags: prod("dependency:database-primary"),
    rule: "QueueBacklogGrowing",
  },
  {
    service: "checkout-api",
    title: "P99LatencyBreach",
    severity: "critical",
    source: "prometheus",
    message:
      "p99 latency 4.6s on /v2/checkout (SLO 1.2s). 41% of request time is pool wait on database-primary.",
    metric: ["p99_latency_ms", 4600, 1200],
    tags: prod("dependency:database-primary", "endpoint:/v2/checkout"),
    rule: "P99LatencyBreach",
    endpoint: "/v2/checkout",
  },
  {
    service: "payments-service",
    title: "P99LatencyBreach",
    severity: "critical",
    source: "prometheus",
    message:
      "p99 authorization latency 3.9s (SLO 900ms); database-primary connection acquisition accounts for 3.2s of it.",
    metric: ["p99_latency_ms", 3900, 900],
    tags: prod("dependency:database-primary", "endpoint:/v1/authorize"),
    rule: "P99LatencyBreach",
    endpoint: "/v1/authorize",
  },
  {
    service: "inventory-service",
    title: "DBConnectionTimeout",
    severity: "warning",
    source: "datadog",
    message:
      "44 database-primary connection timeouts in 5m; stock reservation retries are amplifying pool pressure.",
    metric: ["db_connection_timeouts", 44, 3],
    tags: prod("dependency:database-primary"),
    rule: "DBConnectionTimeout",
  },
];

export type ReplayDecision = "anchor" | "holding" | "threshold" | "joined";

export type ReplayEval = {
  /** Weighted similarity score of this alert against the group, 0–100. */
  score: number;
  /** The signals that produced the score. */
  signals: Signal[];
  /** Alerts grouped when this alert was evaluated. */
  clusterSize: number;
  decision: ReplayDecision;
  explanation: string;
};

export type ReplayStep = {
  index: number;
  /** Wall-clock arrival offset during the 25-second playback. */
  arrivalMs: number;
  /** Simulated firing offset relative to the replay start (recorded timeline). */
  simulatedOffsetMs: number;
  service: string;
  title: string;
  severity: Severity;
  source: string;
  message: string;
  tags: string[];
  rule: string;
  endpoint: string | null;
  metric: { name: string; value: number; threshold: number } | null;
  eval: ReplayEval;
};

export type ReplayCounters = {
  activeIncidents: number;
  alertsCorrelated: number;
  pagesPrevented: number;
  duplicatesSuppressed: number;
  pagesSent: number;
};

export type ReplayIncidentSummary = {
  id: string;
  title: string;
  confidence: number;
  services: string[];
  action: string;
  status: string;
};

export type ReplaySnapshot = {
  status: "idle" | "running" | "complete";
  incidentId: string | null;
  startedAt: string | null;
  endsAt: string | null;
  elapsedMs: number;
  durationMs: number;
  committed: number;
  total: number;
  skipped: boolean;
  steps: (ReplayStep & { committed: boolean })[];
  counters: ReplayCounters;
  incident: ReplayIncidentSummary | null;
  summary: string | null;
};

type StoredPlan = {
  durationMs: number;
  incidentId: string;
  steps: ReplayStep[];
};

type Row = Record<string, unknown>;
type ReplayRow = {
  id: string;
  status: string;
  started_at: string;
  ends_at: string;
  incident_id: string | null;
  committed: number;
  plan: string;
};

const str = (value: unknown, fallback = "") => (typeof value === "string" ? value : fallback);
const num = (value: unknown, fallback = 0) => (typeof value === "number" ? value : Number(value ?? fallback));

/** Rows changed by a D1 statement; used for compare-and-set locks. */
const changesOf = (result: unknown): number => {
  const meta = (result as { meta?: { changes?: number } } | null)?.meta;
  return typeof meta?.changes === "number" ? meta.changes : 0;
};

function parseIntList(value: unknown): string[] {
  if (typeof value !== "string") return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

async function loadServices(db: Db): Promise<ServiceRecord[]> {
  const rows = await db.prepare("SELECT * FROM services ORDER BY id").all<Row>();
  return rows.results.map((row) => ({
    id: num(row.id),
    name: str(row.name),
    tier: str(row.tier),
    owner_team: str(row.owner_team),
    environment: str(row.environment),
    description: str(row.description),
    dependencies: parseIntList(row.dependencies),
    baseline_error_rate: num(row.baseline_error_rate),
    baseline_p99_ms: num(row.baseline_p99_ms),
    baseline_saturation: num(row.baseline_saturation),
  }));
}

function toRecord(spec: ReplayAlertSpec, index: number, services: ServiceRecord[]): AlertRecord {
  const service = services.find((s) => s.name === spec.service);
  // Synthetic ids and a fixed epoch keep plan evaluation fully deterministic;
  // correlation only ever compares relative timestamps.
  return {
    id: index + 1,
    title: spec.title,
    severity: spec.severity,
    service_id: service?.id ?? 1,
    service_name: spec.service,
    status: "firing" as AlertStatus,
    fired_at: new Date(Date.UTC(2026, 0, 1) + index * SIMULATED_STEP_MS).toISOString(),
    resolved_at: null,
    alert_source: spec.source,
    raw_message: spec.message,
    metric_name: spec.metric?.[0] ?? null,
    metric_value: spec.metric?.[1] ?? null,
    threshold: spec.metric?.[2] ?? null,
    tags: spec.tags,
    rule_name: spec.rule,
    fingerprint: `${REPLAY_FINGERPRINT_PREFIX}:${index + 1}`,
    endpoint: spec.endpoint ?? null,
    deployment: null,
    region: "us-east-1",
  };
}

/** Deterministic plan: the alert sequence plus the engine's decision at each step. */
function buildPlan(services: ServiceRecord[]): StoredPlan {
  const records = REPLAY_ALERTS.map((spec, index) => toRecord(spec, index, services));

  const steps: ReplayStep[] = records.map((record, index) => {
    const spec = REPLAY_ALERTS[index];
    const slice = records.slice(0, index + 1);
    const cluster = correlate(slice, services).clusters.find((c) => c.alerts.some((a) => a.id === record.id));

    let evaluation: ReplayEval;
    if (cluster) {
      const link = cluster.links.find((l) => l.alertId === record.id);
      const score = link?.score ?? 0;
      const threshold = cluster.alerts.length === REPLAY_THRESHOLD;
      evaluation = {
        score,
        signals: link?.signals ?? [],
        clusterSize: cluster.alerts.length,
        decision: threshold ? "threshold" : "joined",
        explanation: threshold
          ? `Similarity ${score}/100 — the group reached ${cluster.alerts.length} alerts including a critical, so the engine opens ${REPLAY_INCIDENT_ID}.`
          : `Similarity ${score}/100 — folded into ${REPLAY_INCIDENT_ID} (${cluster.alerts.length} alerts grouped now).`,
      };
    } else {
      const engine = slice.map((alert) => toEngineAlert(alert, services));
      const current = engine[engine.length - 1];
      let best: { score: number; signals: Signal[]; other: string | null } = {
        score: 0,
        signals: [],
        other: null,
      };
      for (const other of engine.slice(0, -1)) {
        const pair = scorePair(current, other);
        if (pair.score > best.score) best = { score: pair.score, signals: pair.signals, other: other.service_name };
      }
      evaluation =
        index === 0
          ? {
              score: 0,
              signals: [],
              clusterSize: 1,
              decision: "anchor",
              explanation: "First signal in the window — opens a candidate group; nothing to compare against yet.",
            }
          : {
              score: best.score,
              signals: best.signals,
              clusterSize: slice.length,
              decision: "holding",
              explanation: `Similarity ${best.score}/100 against ${best.other ?? "the earlier alert"}, but a group needs ${REPLAY_THRESHOLD} alerts including one critical before it pages. Holding.`,
            };
    }

    return {
      index,
      arrivalMs: index * ARRIVAL_STEP_MS,
      simulatedOffsetMs: SIMULATED_START_MS + index * SIMULATED_STEP_MS,
      service: spec.service,
      title: spec.title,
      severity: spec.severity,
      source: spec.source,
      message: spec.message,
      tags: spec.tags,
      rule: spec.rule,
      endpoint: spec.endpoint ?? null,
      metric: spec.metric ? { name: spec.metric[0], value: spec.metric[1], threshold: spec.metric[2] } : null,
      eval: evaluation,
    };
  });

  return { durationMs: REPLAY_DURATION_MS, incidentId: REPLAY_INCIDENT_ID, steps };
}

function parsePlan(raw: string): StoredPlan {
  return JSON.parse(raw) as StoredPlan;
}

async function loadCounters(db: Db): Promise<ReplayCounters> {
  const [incidents, links, prevented, suppressed, sent] = await Promise.all([
    db.prepare("SELECT COUNT(*) AS n FROM incidents WHERE status != 'resolved'").first<{ n: number }>(),
    db.prepare("SELECT COUNT(*) AS n FROM alert_incident_links").first<{ n: number }>(),
    db
      .prepare("SELECT COUNT(*) AS n FROM notifications WHERE status = 'suppressed' AND incident_id IS NOT NULL")
      .first<{ n: number }>(),
    db.prepare("SELECT COUNT(*) AS n FROM notifications WHERE status = 'suppressed'").first<{ n: number }>(),
    db.prepare("SELECT COUNT(*) AS n FROM notifications WHERE status = 'sent'").first<{ n: number }>(),
  ]);
  return {
    activeIncidents: incidents?.n ?? 0,
    alertsCorrelated: links?.n ?? 0,
    pagesPrevented: prevented?.n ?? 0,
    duplicatesSuppressed: suppressed?.n ?? 0,
    pagesSent: sent?.n ?? 0,
  };
}

function parseAlert(row: Row): AlertRecord {
  return {
    id: num(row.id),
    title: str(row.title),
    severity: str(row.severity, "info") as Severity,
    service_id: num(row.service_id),
    service_name: str(row.service_name),
    status: str(row.status, "firing") as AlertStatus,
    fired_at: str(row.fired_at),
    resolved_at: typeof row.resolved_at === "string" ? row.resolved_at : null,
    alert_source: str(row.alert_source),
    raw_message: str(row.raw_message),
    metric_name: typeof row.metric_name === "string" ? row.metric_name : null,
    metric_value: row.metric_value === null || row.metric_value === undefined ? null : Number(row.metric_value),
    threshold: row.threshold === null || row.threshold === undefined ? null : Number(row.threshold),
    tags: parseIntList(row.tags),
    rule_name: typeof row.rule_name === "string" ? row.rule_name : null,
    fingerprint: typeof row.fingerprint === "string" ? row.fingerprint : null,
    endpoint: typeof row.endpoint === "string" ? row.endpoint : null,
    deployment: typeof row.deployment === "string" ? row.deployment : null,
    region: typeof row.region === "string" ? row.region : null,
  };
}

async function getReplayRow(db: Db): Promise<ReplayRow | null> {
  const row = await db.prepare("SELECT * FROM replay_runs WHERE id = ?").bind(REPLAY_ID).first<Row>();
  if (!row) return null;
  return {
    id: str(row.id),
    status: str(row.status, "running"),
    started_at: str(row.started_at),
    ends_at: str(row.ends_at),
    incident_id: typeof row.incident_id === "string" ? row.incident_id : null,
    committed: num(row.committed),
    plan: str(row.plan),
  };
}

/** Create or update INC-2044 from the alerts committed so far. */
async function syncIncident(db: Db, plan: StoredPlan, upTo: number): Promise<void> {
  if (upTo < REPLAY_THRESHOLD) return;

  const [services, alertRows] = await Promise.all([
    loadServices(db),
    db
      .prepare(
        `SELECT a.*, s.name AS service_name FROM alerts a JOIN services s ON s.id = a.service_id
         WHERE a.fingerprint LIKE ? ORDER BY a.fired_at ASC`,
      )
      .bind(`${REPLAY_FINGERPRINT_PREFIX}:%`)
      .all<Row>(),
  ]);

  const alerts = alertRows.results.map(parseAlert);
  const cluster = correlate(alerts, services).clusters[0];
  if (!cluster) return;

  const analysis = analyzeCluster(cluster, services);
  const incidentId = plan.incidentId;
  const suppressed = cluster.alerts.length - 1;
  const now = new Date().toISOString();

  await db
    .prepare(
      `INSERT INTO incidents (
         id, title, status, severity, started_at, resolved_at, acknowledged_at, acknowledged_by,
         root_cause_hypothesis, confidence_score, affected_services, recommended_action, user_impact,
         evidence, checklist, correlation_summary, primary_alert_id, created_by, suppressed_count
       ) VALUES (?, ?, 'open', ?, ?, NULL, NULL, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'incident-replay', ?)
       ON CONFLICT(id) DO UPDATE SET
         title = excluded.title,
         severity = excluded.severity,
         started_at = excluded.started_at,
         root_cause_hypothesis = excluded.root_cause_hypothesis,
         confidence_score = excluded.confidence_score,
         affected_services = excluded.affected_services,
         recommended_action = excluded.recommended_action,
         user_impact = excluded.user_impact,
         evidence = excluded.evidence,
         checklist = excluded.checklist,
         correlation_summary = excluded.correlation_summary,
         primary_alert_id = excluded.primary_alert_id,
         suppressed_count = excluded.suppressed_count`,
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

  const linked = cluster.alerts;
  const linkStatements = cluster.links.map((link) =>
    db
      .prepare(
        `INSERT OR REPLACE INTO alert_incident_links (alert_id, incident_id, correlation_reason, similarity_score, signals)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .bind(link.alertId, incidentId, link.reason, link.score, JSON.stringify(link.signals)),
  );

  const notificationStatements = linked.flatMap((alert) => {
    const primary = alert.id === analysis.primaryAlertId;
    return [
      db.prepare("DELETE FROM notifications WHERE alert_id = ?").bind(alert.id),
      db
        .prepare(
          `INSERT INTO notifications (alert_id, incident_id, channel, recipient, sent_at, status, suppressed_reason)
           VALUES (?, ?, 'pagerduty', ?, ?, ?, ?)`,
        )
        .bind(
          alert.id,
          incidentId,
          primary ? "Primary on-call" : "Suppressed by correlation",
          alert.fired_at,
          primary ? "sent" : "suppressed",
          primary ? null : `Duplicate page folded into ${incidentId} — ${linked.length} related alerts grouped into one page.`,
        ),
    ];
  });

  await runBatch([...linkStatements, ...notificationStatements]);

  await runBatch([
    db.prepare("DELETE FROM timeline_events WHERE incident_id = ?").bind(incidentId),
    db
      .prepare(
        `INSERT INTO timeline_events (incident_id, timestamp, event_type, description, actor)
         VALUES (?, ?, 'detected', ?, 'correlation-engine')`,
      )
      .bind(
        incidentId,
        cluster.startedAt,
        `Incident replay re-emitted ${linked.length} recorded alert${linked.length === 1 ? "" : "s"} across ${analysis.affectedServices.length} services. Correlation grouped them into ${incidentId} with ${analysis.confidence}% confidence.`,
      ),
    db
      .prepare(
        `INSERT INTO timeline_events (incident_id, timestamp, event_type, description, actor)
         VALUES (?, ?, 'notification', ?, 'paging-gateway')`,
      )
      .bind(
        incidentId,
        now,
        `1 primary page routed. ${suppressed} duplicate page${suppressed === 1 ? "" : "s"} suppressed.`,
      ),
  ]);

  await db.prepare("UPDATE replay_runs SET incident_id = ? WHERE id = ?").bind(incidentId, REPLAY_ID).run();
}

async function commitUpTo(db: Db, startedAt: number, committed: number, plan: StoredPlan, target: number): Promise<number> {
  const services = await loadServices(db);
  const serviceId = (name: string) => services.find((s) => s.name === name)?.id ?? 1;
  let done = committed;

  for (let index = committed; index < target; index += 1) {
    // Atomically reserve this step. A second tab, isolate or overlapping tick
    // that reaches the same index loses the compare-and-set and writes nothing,
    // so an alert, its notification and its timeline entry exist exactly once.
    const reserved = await db
      .prepare("UPDATE replay_runs SET committed = ? WHERE id = ? AND committed = ? AND status = 'running'")
      .bind(index + 1, REPLAY_ID, index)
      .run();
    if (changesOf(reserved) === 0) return done;

    try {
      const step = plan.steps[index];
      const fingerprint = `${REPLAY_FINGERPRINT_PREFIX}:${index + 1}`;
      const existing = await db.prepare("SELECT id FROM alerts WHERE fingerprint = ?").bind(fingerprint).first<{ id: number }>();
      if (!existing) {
        const firedAt = new Date(startedAt + step.simulatedOffsetMs).toISOString();
        await db
          .prepare(
            `INSERT INTO alerts (title, severity, service_id, status, fired_at, resolved_at, alert_source, raw_message, metric_name, metric_value, threshold, tags, rule_name, fingerprint, endpoint, deployment, region)
             VALUES (?, ?, ?, 'firing', ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 'us-east-1')`,
          )
          .bind(
            step.title,
            step.severity,
            serviceId(step.service),
            firedAt,
            step.source,
            step.message,
            step.metric?.name ?? null,
            step.metric?.value ?? null,
            step.metric?.threshold ?? null,
            JSON.stringify(step.tags),
            step.rule,
            fingerprint,
            step.endpoint,
          )
          .run();
      }

      await syncIncident(db, plan, index + 1);
    } catch (error) {
      // Release the reservation so the next tick can retry this step.
      await db
        .prepare("UPDATE replay_runs SET committed = ? WHERE id = ? AND committed = ?")
        .bind(index, REPLAY_ID, index + 1)
        .run();
      throw error;
    }

    done = index + 1;
  }

  return done;
}

function buildSnapshot(
  row: ReplayRow | null,
  plan: StoredPlan | null,
  counters: ReplayCounters,
  incident: ReplayIncidentSummary | null,
): ReplaySnapshot {
  if (!row || !plan) {
    return {
      status: "idle",
      incidentId: null,
      startedAt: null,
      endsAt: null,
      elapsedMs: 0,
      durationMs: REPLAY_DURATION_MS,
      committed: 0,
      total: REPLAY_ALERTS.length,
      skipped: false,
      steps: [],
      counters,
      incident: null,
      summary: null,
    };
  }

  const started = new Date(row.started_at).getTime();
  const elapsed = Math.max(0, Math.min(plan.durationMs, Date.now() - started));
  // `starting` is a claimed run whose owner is still resetting the demo; the UI
  // joins it as a running replay at 0 of 8 alerts.
  const running = row.status === "running" || row.status === "starting";

  return {
    status: running ? "running" : "complete",
    incidentId: incident ? plan.incidentId : null,
    startedAt: row.started_at,
    endsAt: row.ends_at,
    elapsedMs: elapsed,
    durationMs: plan.durationMs,
    committed: row.committed,
    total: plan.steps.length,
    skipped: row.status === "skipped",
    steps: plan.steps.map((step, index) => ({ ...step, committed: index < row.committed })),
    counters,
    incident,
    summary: running
      ? null
      : `${plan.steps.length} alerts correlated into 1 incident. ${plan.steps.length - 1} duplicate pages suppressed.`,
  };
}

async function readIncident(db: Db, plan: StoredPlan): Promise<ReplayIncidentSummary | null> {
  const row = await db
    .prepare(
      "SELECT id, title, confidence_score, affected_services, recommended_action, status FROM incidents WHERE id = ?",
    )
    .bind(plan.incidentId)
    .first<Row>();
  if (!row) return null;
  return {
    id: str(row.id),
    title: str(row.title),
    confidence: num(row.confidence_score),
    services: parseIntList(row.affected_services),
    action: str(row.recommended_action),
    status: str(row.status, "open"),
  };
}

async function snapshotFromRow(db: Db, row: ReplayRow | null): Promise<ReplaySnapshot> {
  const counters = await loadCounters(db);
  if (!row) return buildSnapshot(null, null, counters, null);
  const plan = parsePlan(row.plan);
  const incident = row.committed >= REPLAY_THRESHOLD ? await readIncident(db, plan) : null;
  return buildSnapshot(row, plan, counters, incident);
}

/** Read-only view — pages render this on the server without advancing anything. */
export async function getReplaySnapshot(): Promise<ReplaySnapshot> {
  await ensureSchema();
  const db = await getDb();
  return snapshotFromRow(db, await getReplayRow(db));
}

/** Advance the playback to whatever should have arrived by now (idempotent). */
export async function advanceReplay(): Promise<ReplaySnapshot> {
  await ensureSchema();
  const db = await getDb();
  const row = await getReplayRow(db);
  if (!row) return snapshotFromRow(db, null);
  if (row.status !== "running") return snapshotFromRow(db, row);

  const plan = parsePlan(row.plan);
  const started = new Date(row.started_at).getTime();
  const now = Date.now();
  const due = plan.steps.filter((step) => started + step.arrivalMs <= now).length;

  if (due > row.committed) {
    await commitUpTo(db, started, row.committed, plan, due);
  }

  const committed = Math.max(row.committed, due);
  if (committed >= plan.steps.length && now >= new Date(row.ends_at).getTime()) {
    await db
      .prepare("UPDATE replay_runs SET status = 'complete', finished_at = ? WHERE id = ? AND status = 'running'")
      .bind(new Date().toISOString(), REPLAY_ID)
      .run();
  }

  return snapshotFromRow(db, await getReplayRow(db));
}

/** Jump straight to the end: every alert, the incident and the suppression counters. */
export async function skipReplay(): Promise<ReplaySnapshot> {
  await ensureSchema();
  const db = await getDb();
  const row = await getReplayRow(db);
  if (!row) return snapshotFromRow(db, null);
  if (row.status !== "running") return snapshotFromRow(db, row);

  const plan = parsePlan(row.plan);
  const started = new Date(row.started_at).getTime();

  // Finish the remaining steps through the same compare-and-set as regular
  // ticks. A tick that is already mid-step keeps its reservation; we retry and
  // only record the count we actually committed, never a forced total.
  let committed = row.committed;
  for (let attempt = 0; attempt < 12 && committed < plan.steps.length; attempt += 1) {
    const next = await commitUpTo(db, started, committed, plan, plan.steps.length);
    const fresh = await getReplayRow(db);
    if (!fresh || fresh.status !== "running") break;
    const advanced = Math.max(next, fresh.committed);
    const stalled = advanced === committed;
    committed = advanced;
    if (stalled && committed < plan.steps.length) {
      await new Promise((resolve) => setTimeout(resolve, 30));
    }
  }

  const now = new Date().toISOString();
  await db
    .prepare(
      "UPDATE replay_runs SET status = 'skipped', committed = ?, ends_at = ?, finished_at = ? WHERE id = ? AND status = 'running'",
    )
    .bind(committed, now, now, REPLAY_ID)
    .run();

  return snapshotFromRow(db, await getReplayRow(db));
}

let queue: Promise<unknown> = Promise.resolve();

/** Serialize replay mutations so double clicks and overlapping polls cannot interleave. */
function withLock<T>(task: () => Promise<T>): Promise<T> {
  const result = queue.then(task, task);
  queue = result.then(
    () => undefined,
    () => undefined,
  );
  return result;
}

/**
 * Reset to the three-incident baseline, then start the 25-second playback.
 *
 * Two tabs (or two Worker isolates) can call this in the same second. The D1
 * row is the single source of truth: one request atomically claims it as
 * `starting`, resets the demo without dropping that claim, and only then flips
 * it to `running`. Every other request sees the active claim and joins the run
 * instead of reseeding and replaying a second time. A completed run is only
 * replaced by a fresh, fully reset one.
 */
export async function startReplay(): Promise<ReplaySnapshot> {
  return withLock(async () => {
    await ensureSchema();
    const db = await getDb();
    const tentativePlan = buildPlan(await loadServices(db));
    const claimedAt = Date.now();
    const claimedIso = new Date(claimedAt).toISOString();
    const claimedEndsIso = new Date(claimedAt + tentativePlan.durationMs).toISOString();
    const staleBeforeIso = new Date(claimedAt - START_CLAIM_STALE_MS).toISOString();

    const claim = await db
      .prepare(
        `INSERT INTO replay_runs (id, status, started_at, ends_at, incident_id, committed, plan, finished_at)
         VALUES (?, 'starting', ?, ?, NULL, 0, ?, NULL)
         ON CONFLICT(id) DO UPDATE SET
           status = 'starting',
           started_at = excluded.started_at,
           ends_at = excluded.ends_at,
           incident_id = NULL,
           committed = 0,
           plan = excluded.plan,
           finished_at = NULL
         WHERE replay_runs.status NOT IN ('starting', 'running')
            OR (replay_runs.status = 'running' AND replay_runs.ends_at <= ?)
            OR (replay_runs.status = 'starting' AND replay_runs.started_at <= ?)`,
      )
      .bind(
        REPLAY_ID,
        claimedIso,
        claimedEndsIso,
        JSON.stringify(tentativePlan),
        claimedIso,
        staleBeforeIso,
      )
      .run();

    if (changesOf(claim) === 0) {
      // Another request owns the active run. Join it as-is; never reset or
      // replay a second copy of the incident.
      return snapshotFromRow(db, await getReplayRow(db));
    }

    // We own the claim: reset the demo, keeping only the lock row.
    await reseedDatabase({ preserveReplayRun: true });

    const plan = buildPlan(await loadServices(db));
    const startedAt = Date.now();
    const startedIso = new Date(startedAt).toISOString();
    const endsAt = new Date(startedAt + plan.durationMs).toISOString();

    const started = await db
      .prepare(
        `UPDATE replay_runs SET status = 'running', started_at = ?, ends_at = ?, incident_id = NULL,
           committed = 0, plan = ?, finished_at = NULL
         WHERE id = ? AND status = 'starting'`,
      )
      .bind(startedIso, endsAt, JSON.stringify(plan), REPLAY_ID)
      .run();

    if (changesOf(started) === 0) {
      // A demo reset (or a stale-claim takeover) replaced the row mid-flight.
      return snapshotFromRow(db, await getReplayRow(db));
    }

    // The first alert is due at t+0, so it is on screen immediately.
    await commitUpTo(db, startedAt, 0, plan, 1);
    return snapshotFromRow(db, await getReplayRow(db));
  });
}
