import { getDb } from "./db";
import { ensureSeeded } from "./seed";
import type {
  AlertRecord,
  AlertStatus,
  AlertWithLink,
  EvidenceItem,
  IncidentRecord,
  IncidentStatus,
  OnCallShift,
  ServiceRecord,
  Severity,
  SimulationRun,
  TimelineEvent,
} from "./types";

type Row = Record<string, unknown>;

const str = (v: unknown, fallback = "") => (typeof v === "string" ? v : fallback);
const num = (v: unknown, fallback = 0) => (typeof v === "number" ? v : Number(v ?? fallback));
const nullableStr = (v: unknown) => (typeof v === "string" ? v : null);
const nullableNum = (v: unknown) => (typeof v === "number" ? v : v === null ? null : Number(v));
const parseJson = <T,>(v: unknown, fallback: T): T => {
  if (typeof v !== "string") return fallback;
  try {
    return JSON.parse(v) as T;
  } catch {
    return fallback;
  }
};

export type IncidentWithStats = IncidentRecord & {
  alert_count: number;
  service_count: number;
};

export type HomeStats = {
  anchor: number;
  onCall: OnCallShift[];
  activeIncidents: IncidentWithStats[];
  recentIncidents: IncidentWithStats[];
  stats: {
    alerts24h: number;
    firingAlerts: number;
    criticalAlerts: number;
    pagesPrevented24h: number;
    pagesSent24h: number;
    mttaMinutes: number | null;
    mttrMinutes: number | null;
    noiseScore: number;
    duplicateRate: number;
    servicesImpacted: number;
  };
  recentAlerts: AlertWithLink[];
  hourly: { label: string; total: number; critical: number; warning: number; info: number }[];
  topServices: { name: string; alerts: number }[];
};

function parseIncident(row: Row): IncidentWithStats {
  return {
    id: str(row.id),
    title: str(row.title),
    status: str(row.status, "open") as IncidentStatus,
    severity: str(row.severity, "info") as Severity,
    started_at: str(row.started_at),
    resolved_at: nullableStr(row.resolved_at),
    acknowledged_at: nullableStr(row.acknowledged_at),
    acknowledged_by: nullableStr(row.acknowledged_by),
    root_cause_hypothesis: str(row.root_cause_hypothesis),
    confidence_score: num(row.confidence_score),
    affected_services: parseJson<string[]>(row.affected_services, []),
    recommended_action: str(row.recommended_action),
    user_impact: str(row.user_impact),
    evidence: parseJson<EvidenceItem[]>(row.evidence, []),
    checklist: parseJson<string[]>(row.checklist, []),
    correlation_summary: str(row.correlation_summary),
    primary_alert_id: nullableNum(row.primary_alert_id),
    created_by: str(row.created_by, "correlation-engine"),
    suppressed_count: num(row.suppressed_count),
    alert_count: num(row.alert_count),
    service_count: num(row.service_count),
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
    resolved_at: nullableStr(row.resolved_at),
    alert_source: str(row.alert_source),
    raw_message: str(row.raw_message),
    metric_name: nullableStr(row.metric_name),
    metric_value: nullableNum(row.metric_value),
    threshold: nullableNum(row.threshold),
    tags: parseJson<string[]>(row.tags, []),
    rule_name: nullableStr(row.rule_name),
    fingerprint: nullableStr(row.fingerprint),
    endpoint: nullableStr(row.endpoint),
    deployment: nullableStr(row.deployment),
    region: nullableStr(row.region),
  };
}

export async function getAnchor(): Promise<number> {
  await ensureSeeded();
  const db = await getDb();
  const [seed, latest] = await Promise.all([
    db.prepare("SELECT value FROM meta WHERE key = 'seed_anchor'").first<{ value: string }>(),
    db.prepare("SELECT MAX(fired_at) AS t FROM alerts").first<{ t: string | null }>(),
  ]);
  const seedMs = seed ? new Date(seed.value).getTime() : 0;
  const latestMs = latest?.t ? new Date(latest.t).getTime() : 0;
  return Math.max(seedMs, latestMs, Date.now() - 1000);
}

const INCIDENT_SELECT = `
  SELECT i.*,
    (SELECT COUNT(*) FROM alert_incident_links l WHERE l.incident_id = i.id) AS alert_count,
    (SELECT COUNT(DISTINCT a.service_id) FROM alert_incident_links l JOIN alerts a ON a.id = l.alert_id WHERE l.incident_id = i.id) AS service_count
  FROM incidents i`;

const SEVERITY_ORDER = `CASE i.severity WHEN 'critical' THEN 0 WHEN 'warning' THEN 1 ELSE 2 END`;

export async function getIncidents(): Promise<IncidentWithStats[]> {
  await ensureSeeded();
  const db = await getDb();
  const rows = await db
    .prepare(`${INCIDENT_SELECT} ORDER BY ${SEVERITY_ORDER}, i.started_at DESC`)
    .all<Row>();
  return rows.results.map(parseIncident);
}

export async function getIncident(id: string): Promise<{
  incident: IncidentWithStats;
  alerts: (AlertRecord & {
    correlation_reason: string;
    similarity_score: number;
    signals: { label: string; points: number }[];
    is_primary: boolean;
  })[];
  timeline: TimelineEvent[];
  suppressedNotifications: number;
  sentNotifications: number;
  primaryAlert: AlertRecord | null;
} | null> {
  await ensureSeeded();
  const db = await getDb();
  const row = await db.prepare(`${INCIDENT_SELECT} WHERE i.id = ?`).bind(id).first<Row>();
  if (!row) return null;

  const alertRows = await db
    .prepare(
      `SELECT a.*, s.name AS service_name, l.correlation_reason, l.similarity_score, l.signals
       FROM alert_incident_links l
       JOIN alerts a ON a.id = l.alert_id
       JOIN services s ON s.id = a.service_id
       WHERE l.incident_id = ?
       ORDER BY a.fired_at ASC`,
    )
    .bind(id)
    .all<Row>();

  const incident = parseIncident(row);
  const alerts = alertRows.results.map((r) => ({
    ...parseAlert(r),
    correlation_reason: str(r.correlation_reason),
    similarity_score: num(r.similarity_score),
    signals: parseJson<{ label: string; points: number }[]>(r.signals, []),
    is_primary: num(r.id) === incident.primary_alert_id,
  }));

  const timelineRows = await db
    .prepare("SELECT * FROM timeline_events WHERE incident_id = ? ORDER BY timestamp ASC, id ASC")
    .bind(id)
    .all<Row>();

  const notificationRows = await db
    .prepare(
      `SELECT status, COUNT(*) AS n FROM notifications WHERE incident_id = ? GROUP BY status`,
    )
    .bind(id)
    .all<{ status: string; n: number }>();

  const suppressed = notificationRows.results.find((r) => r.status === "suppressed")?.n ?? 0;
  const sent = notificationRows.results.find((r) => r.status === "sent")?.n ?? 0;

  return {
    incident,
    alerts,
    timeline: timelineRows.results.map((r) => ({
      id: num(r.id),
      incident_id: str(r.incident_id),
      timestamp: str(r.timestamp),
      event_type: str(r.event_type),
      description: str(r.description),
      actor: str(r.actor),
    })),
    suppressedNotifications: suppressed,
    sentNotifications: sent,
    primaryAlert: alerts.find((a) => a.is_primary) ?? null,
  };
}

export async function getOnCall(anchor: number): Promise<OnCallShift[]> {
  await ensureSeeded();
  const db = await getDb();
  const iso = new Date(anchor).toISOString();
  const rows = await db
    .prepare("SELECT * FROM on_call_shifts WHERE start_time <= ? AND end_time >= ? ORDER BY role ASC")
    .bind(iso, iso)
    .all<Row>();
  return rows.results.map((r) => ({
    id: num(r.id),
    engineer_name: str(r.engineer_name),
    role: str(r.role),
    start_time: str(r.start_time),
    end_time: str(r.end_time),
    team: str(r.team),
    contact: str(r.contact),
  }));
}

export async function getNextShift(anchor: number): Promise<OnCallShift | null> {
  await ensureSeeded();
  const db = await getDb();
  const row = await db
    .prepare("SELECT * FROM on_call_shifts WHERE start_time > ? ORDER BY start_time ASC LIMIT 1")
    .bind(new Date(anchor).toISOString())
    .first<Row>();
  if (!row) return null;
  return {
    id: num(row.id),
    engineer_name: str(row.engineer_name),
    role: str(row.role),
    start_time: str(row.start_time),
    end_time: str(row.end_time),
    team: str(row.team),
    contact: str(row.contact),
  };
}

const ALERT_SELECT = `
  SELECT a.*, s.name AS service_name, l.incident_id AS link_incident_id, l.similarity_score,
         l.correlation_reason, i.title AS incident_title, i.status AS incident_status
  FROM alerts a
  JOIN services s ON s.id = a.service_id
  LEFT JOIN alert_incident_links l ON l.alert_id = a.id
  LEFT JOIN incidents i ON i.id = l.incident_id`;

export type AlertFilters = {
  service?: string;
  severity?: string;
  status?: string;
  source?: string;
  incident?: string;
  q?: string;
  hours?: number;
  limit?: number;
  /** Reuse an anchor already resolved by the caller instead of re-reading it. */
  anchorMs?: number;
};

export async function getAlerts(filters: AlertFilters = {}): Promise<AlertWithLink[]> {
  await ensureSeeded();
  const db = await getDb();
  // Callers that already resolved the anchor (the home page) avoid two
  // extra D1 round trips per request.
  const anchor = filters.anchorMs ?? (await getAnchor());
  const clauses: string[] = [];
  const binds: unknown[] = [];

  if (filters.service) {
    clauses.push("s.name = ?");
    binds.push(filters.service);
  }
  if (filters.severity) {
    clauses.push("a.severity = ?");
    binds.push(filters.severity);
  }
  if (filters.status) {
    clauses.push("a.status = ?");
    binds.push(filters.status);
  }
  if (filters.source) {
    clauses.push("a.alert_source = ?");
    binds.push(filters.source);
  }
  if (filters.incident === "none") {
    clauses.push("l.incident_id IS NULL");
  } else if (filters.incident) {
    clauses.push("l.incident_id = ?");
    binds.push(filters.incident);
  }
  if (filters.q) {
    clauses.push("(LOWER(a.title) LIKE ? OR LOWER(a.raw_message) LIKE ? OR LOWER(a.metric_name) LIKE ?)");
    const needle = `%${filters.q.toLowerCase()}%`;
    binds.push(needle, needle, needle);
  }
  if (filters.hours) {
    clauses.push("a.fired_at >= ?");
    binds.push(new Date(anchor - filters.hours * 3600000).toISOString());
  }

  const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
  const limit = Math.min(filters.limit ?? 250, 500);
  const rows = await db
    .prepare(`${ALERT_SELECT} ${where} ORDER BY a.fired_at DESC LIMIT ${limit}`)
    .bind(...binds)
    .all<Row>();

  return rows.results.map((r) => ({
    ...parseAlert(r),
    incident_id: nullableStr(r.link_incident_id),
    incident_title: nullableStr(r.incident_title),
    incident_status: (nullableStr(r.incident_status) as IncidentStatus | null) ?? null,
    similarity_score: nullableNum(r.similarity_score),
    correlation_reason: nullableStr(r.correlation_reason),
  }));
}

export async function getAlertFilterOptions(): Promise<{
  services: { name: string; count: number }[];
  sources: string[];
  incidents: { id: string; title: string }[];
}> {
  await ensureSeeded();
  const db = await getDb();
  const [serviceRows, sourceRows, incidentRows] = await Promise.all([
    db
      .prepare(
        `SELECT s.name, COUNT(*) AS n FROM alerts a JOIN services s ON s.id = a.service_id GROUP BY s.name ORDER BY n DESC`,
      )
      .all<{ name: string; n: number }>(),
    db.prepare("SELECT DISTINCT alert_source AS source FROM alerts ORDER BY alert_source").all<{ source: string }>(),
    db.prepare("SELECT id, title FROM incidents ORDER BY started_at DESC").all<{ id: string; title: string }>(),
  ]);

  return {
    services: serviceRows.results.map((r) => ({ name: r.name, count: r.n })),
    sources: sourceRows.results.map((r) => r.source),
    incidents: incidentRows.results,
  };
}

export type ServiceHealth = ServiceRecord & {
  status: "critical" | "degraded" | "healthy";
  firing_alerts: number;
  alerts_24h: number;
  critical_alerts_24h: number;
  last_alert_at: string | null;
  open_incidents: { id: string; title: string; severity: Severity }[];
  current_error_rate: number;
  current_p99_ms: number;
  saturation: number;
  trend: number[];
};

export async function getServiceHealth(): Promise<{
  services: ServiceHealth[];
  dependencies: { from: string; to: string }[];
  anchor: number;
}> {
  await ensureSeeded();
  const db = await getDb();
  const anchor = await getAnchor();
  const since24 = new Date(anchor - 24 * 3600000).toISOString();
  const since1h = new Date(anchor - 60 * 60000).toISOString();

  const [serviceRows, alertRows, incidentRows] = await Promise.all([
    db.prepare("SELECT * FROM services ORDER BY id").all<Row>(),
    db
      .prepare(
        `SELECT a.*, s.name AS service_name FROM alerts a JOIN services s ON s.id = a.service_id WHERE a.fired_at >= ? ORDER BY a.fired_at ASC`,
      )
      .bind(since24)
      .all<Row>(),
    db.prepare("SELECT id, title, severity, affected_services FROM incidents WHERE status != 'resolved'").all<Row>(),
  ]);

  const alerts = alertRows.results.map(parseAlert);
  const openIncidents = incidentRows.results.map((r) => ({
    id: str(r.id),
    title: str(r.title),
    severity: str(r.severity) as Severity,
    services: parseJson<string[]>(r.affected_services, []),
  }));

  const services: ServiceHealth[] = serviceRows.results.map((row) => {
    const service = {
      id: num(row.id),
      name: str(row.name),
      tier: str(row.tier),
      owner_team: str(row.owner_team),
      environment: str(row.environment),
      description: str(row.description),
      dependencies: parseJson<string[]>(row.dependencies, []),
      baseline_error_rate: num(row.baseline_error_rate),
      baseline_p99_ms: num(row.baseline_p99_ms),
      baseline_saturation: num(row.baseline_saturation),
    } satisfies ServiceRecord;

    const mine = alerts.filter((a) => a.service_id === service.id);
    const recent = mine.filter((a) => a.fired_at >= since1h && a.status !== "resolved");
    const latestOf = (metric: string, fallback: number) => {
      const match = [...mine].reverse().find((a) => a.metric_name === metric && a.metric_value !== null);
      return match?.metric_value ?? fallback;
    };

    const hasCritical = recent.some((a) => a.severity === "critical");
    const hasWarning = recent.some((a) => a.severity === "warning");
    const incident = openIncidents.find((i) => i.services.includes(service.name));
    const status: ServiceHealth["status"] = hasCritical || incident ? "critical" : hasWarning ? "degraded" : "healthy";

    const hourly = Array.from({ length: 12 }, (_, bucket) => {
      const start = anchor - (12 - bucket) * 2 * 3600000;
      const end = start + 2 * 3600000;
      return mine.filter((a) => {
        const t = new Date(a.fired_at).getTime();
        return t >= start && t < end;
      }).length;
    });

    return {
      ...service,
      status,
      firing_alerts: recent.length,
      alerts_24h: mine.length,
      critical_alerts_24h: mine.filter((a) => a.severity === "critical").length,
      last_alert_at: mine.length ? mine[mine.length - 1].fired_at : null,
      open_incidents: openIncidents
        .filter((i) => i.services.includes(service.name))
        .map((i) => ({ id: i.id, title: i.title, severity: i.severity })),
      current_error_rate: latestOf("error_rate_pct", service.baseline_error_rate),
      current_p99_ms: latestOf("p99_latency_ms", service.baseline_p99_ms),
      saturation: latestOf("cpu_utilization_pct", service.baseline_saturation),
      trend: hourly,
    };
  });

  const dependencies = services.flatMap((s) =>
    s.dependencies
      .filter((dep) => services.some((other) => other.name === dep))
      .map((dep) => ({ from: s.name, to: dep })),
  );

  return { services, dependencies, anchor };
}

export async function getHomeData(): Promise<HomeStats> {
  await ensureSeeded();
  const db = await getDb();
  const anchor = await getAnchor();
  const since24 = new Date(anchor - 24 * 3600000).toISOString();
  const since1h = new Date(anchor - 3600000).toISOString();

  const [incidents, alerts, onCall, notificationRows] = await Promise.all([
    getIncidents(),
    getAlerts({ hours: 24, limit: 400, anchorMs: anchor }),
    getOnCall(anchor),
    db
      .prepare(
        `SELECT n.status, COUNT(*) AS n, SUM(CASE WHEN n.incident_id IS NOT NULL AND n.status = 'suppressed' THEN 1 ELSE 0 END) AS dupes
         FROM notifications n WHERE n.sent_at >= ? GROUP BY n.status`,
      )
      .bind(since24)
      .all<{ status: string; n: number; dupes: number }>(),
  ]);

  const sent = notificationRows.results.find((r) => r.status === "sent")?.n ?? 0;
  const suppressed = notificationRows.results.find((r) => r.status === "suppressed")?.n ?? 0;
  const pagesPrevented = notificationRows.results.reduce((sum, r) => sum + (r.dupes ?? 0), 0);
  const totalNotifications = sent + suppressed;

  const acknowledged = incidents.filter((i) => i.acknowledged_at);
  const mtta =
    acknowledged.length === 0
      ? null
      : acknowledged.reduce(
          (sum, i) =>
            sum + (new Date(i.acknowledged_at as string).getTime() - new Date(i.started_at).getTime()) / 60000,
          0,
        ) / acknowledged.length;

  const resolved = incidents.filter((i) => i.resolved_at);
  const mttr =
    resolved.length === 0
      ? null
      : resolved.reduce(
          (sum, i) => sum + (new Date(i.resolved_at as string).getTime() - new Date(i.started_at).getTime()) / 60000,
          0,
        ) / resolved.length;

  const firing = alerts.filter((a) => a.status === "firing" || a.status === "acknowledged");
  const critical = firing.filter((a) => a.severity === "critical");
  const servicesImpacted = new Set(
    incidents.filter((i) => i.status !== "resolved").flatMap((i) => i.affected_services),
  ).size;

  const hourly = Array.from({ length: 24 }, (_, index) => {
    const start = anchor - (24 - index) * 3600000;
    const end = start + 3600000;
    const bucket = alerts.filter((a) => {
      const t = new Date(a.fired_at).getTime();
      return t >= start && t < end;
    });
    return {
      label: new Date(start).toISOString().slice(11, 16),
      total: bucket.length,
      critical: bucket.filter((a) => a.severity === "critical").length,
      warning: bucket.filter((a) => a.severity === "warning").length,
      info: bucket.filter((a) => a.severity === "info").length,
    };
  });

  const byService = new Map<string, number>();
  for (const alert of alerts) byService.set(alert.service_name, (byService.get(alert.service_name) ?? 0) + 1);

  const duplicateRate =
    alerts.length === 0 ? 0 : Math.round((pagesPrevented / Math.max(1, alerts.length)) * 100);
  const noiseScore =
    totalNotifications === 0 ? 0 : Math.round((suppressed / totalNotifications) * 100);

  return {
    anchor,
    onCall,
    activeIncidents: incidents.filter((i) => i.status !== "resolved"),
    recentIncidents: incidents.filter((i) => i.status === "resolved").slice(0, 4),
    stats: {
      alerts24h: alerts.length,
      firingAlerts: firing.length,
      criticalAlerts: critical.length,
      pagesPrevented24h: pagesPrevented,
      pagesSent24h: sent,
      mttaMinutes: mtta,
      mttrMinutes: mttr,
      noiseScore,
      duplicateRate,
      servicesImpacted,
    },
    recentAlerts: alerts.slice(0, 9),
    hourly,
    topServices: [...byService.entries()]
      .map(([name, count]) => ({ name, alerts: count }))
      .sort((a, b) => b.alerts - a.alerts)
      .slice(0, 6),
  };
}

export async function getAnalytics(): Promise<{
  anchor: number;
  hourly: { label: string; total: number; critical: number; warning: number; info: number; prevented: number }[];
  byService: { name: string; count: number; critical: number }[];
  bySeverity: { severity: Severity; count: number }[];
  bySource: { source: string; count: number }[];
  topRules: { rule: string; service: string; count: number; suppressed: number }[];
  totals: {
    alerts: number;
    incidents: number;
    pagesSent: number;
    pagesPrevented: number;
    duplicateRate: number;
    noiseScore: number;
    avgGroupSize: number;
    alertsWithoutCorrelation: number;
  };
}> {
  await ensureSeeded();
  const db = await getDb();
  const anchor = await getAnchor();
  const since24 = new Date(anchor - 24 * 3600000).toISOString();

  const [alerts, incidents, notificationRows] = await Promise.all([
    getAlerts({ hours: 24, limit: 400 }),
    getIncidents(),
    db
      .prepare("SELECT status, incident_id, sent_at, suppressed_reason FROM notifications WHERE sent_at >= ?")
      .bind(since24)
      .all<{ status: string; incident_id: string | null; sent_at: string; suppressed_reason: string | null }>(),
  ]);

  const suppressedDupes = notificationRows.results.filter((n) => n.status === "suppressed" && n.incident_id);
  const pagesSent = notificationRows.results.filter((n) => n.status === "sent").length;
  const pagesPrevented = suppressedDupes.length;

  const hourly = Array.from({ length: 24 }, (_, index) => {
    const start = anchor - (24 - index) * 3600000;
    const end = start + 3600000;
    const inBucket = (iso: string) => {
      const t = new Date(iso).getTime();
      return t >= start && t < end;
    };
    const bucket = alerts.filter((a) => inBucket(a.fired_at));
    return {
      label: new Date(start).toISOString().slice(11, 16),
      total: bucket.length,
      critical: bucket.filter((a) => a.severity === "critical").length,
      warning: bucket.filter((a) => a.severity === "warning").length,
      info: bucket.filter((a) => a.severity === "info").length,
      prevented: suppressedDupes.filter((n) => inBucket(n.sent_at)).length,
    };
  });

  const serviceMap = new Map<string, { count: number; critical: number }>();
  for (const alert of alerts) {
    const entry = serviceMap.get(alert.service_name) ?? { count: 0, critical: 0 };
    entry.count += 1;
    if (alert.severity === "critical") entry.critical += 1;
    serviceMap.set(alert.service_name, entry);
  }

  const ruleMap = new Map<string, { count: number; suppressed: number; service: string }>();
  for (const alert of alerts) {
    const rule = alert.rule_name ?? alert.title;
    const entry = ruleMap.get(rule) ?? { count: 0, suppressed: 0, service: alert.service_name };
    entry.count += 1;
    if (alert.incident_id) entry.suppressed += 1;
    ruleMap.set(rule, entry);
  }

  const sourceMap = new Map<string, number>();
  for (const alert of alerts) sourceMap.set(alert.alert_source, (sourceMap.get(alert.alert_source) ?? 0) + 1);

  const withoutCorrelation = alerts.filter((a) => !a.incident_id).length;
  const linked = alerts.filter((a) => a.incident_id).length;

  return {
    anchor,
    hourly,
    byService: [...serviceMap.entries()]
      .map(([name, value]) => ({ name, ...value }))
      .sort((a, b) => b.count - a.count),
    bySeverity: (["critical", "warning", "info"] as Severity[]).map((severity) => ({
      severity,
      count: alerts.filter((a) => a.severity === severity).length,
    })),
    bySource: [...sourceMap.entries()].map(([source, count]) => ({ source, count })).sort((a, b) => b.count - a.count),
    topRules: [...ruleMap.entries()]
      .map(([rule, value]) => ({ rule, ...value }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 8),
    totals: {
      alerts: alerts.length,
      incidents: incidents.length,
      pagesSent,
      pagesPrevented,
      duplicateRate: alerts.length ? Math.round((pagesPrevented / alerts.length) * 100) : 0,
      noiseScore: alerts.length ? Math.round((pagesPrevented / Math.max(1, pagesSent + pagesPrevented)) * 100) : 0,
      avgGroupSize: incidents.length ? Number((linked / incidents.length).toFixed(1)) : 0,
      alertsWithoutCorrelation: withoutCorrelation,
    },
  };
}

export async function getSimulationRuns(): Promise<SimulationRun[]> {
  await ensureSeeded();
  const db = await getDb();
  const rows = await db
    .prepare("SELECT * FROM simulation_runs ORDER BY started_at DESC LIMIT 8")
    .all<Row>();
  return rows.results.map((r) => ({
    id: num(r.id),
    scenario: str(r.scenario),
    started_at: str(r.started_at),
    alert_count: num(r.alert_count),
    incident_id: nullableStr(r.incident_id),
    summary: str(r.summary),
  }));
}

export async function getGeoSummary(): Promise<{ total: number; incidents: number; suppressed: number }> {
  await ensureSeeded();
  const db = await getDb();
  const [alerts, incidents, suppressed] = await Promise.all([
    db.prepare("SELECT COUNT(*) AS n FROM alerts").first<{ n: number }>(),
    db.prepare("SELECT COUNT(*) AS n FROM incidents").first<{ n: number }>(),
    db
      .prepare("SELECT COUNT(*) AS n FROM notifications WHERE status = 'suppressed' AND incident_id IS NOT NULL")
      .first<{ n: number }>(),
  ]);
  return { total: alerts?.n ?? 0, incidents: incidents?.n ?? 0, suppressed: suppressed?.n ?? 0 };
}
