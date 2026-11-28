import { getDb, runBatch } from "./db";

export const SCHEMA_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS meta (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS services (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL UNIQUE,
    tier TEXT NOT NULL,
    owner_team TEXT NOT NULL,
    environment TEXT NOT NULL,
    description TEXT NOT NULL,
    dependencies TEXT NOT NULL DEFAULT '[]',
    baseline_error_rate REAL NOT NULL DEFAULT 0.4,
    baseline_p99_ms INTEGER NOT NULL DEFAULT 400,
    baseline_saturation REAL NOT NULL DEFAULT 40
  )`,
  `CREATE TABLE IF NOT EXISTS alerts (
    id INTEGER PRIMARY KEY,
    title TEXT NOT NULL,
    severity TEXT NOT NULL,
    service_id INTEGER NOT NULL,
    status TEXT NOT NULL,
    fired_at TEXT NOT NULL,
    resolved_at TEXT,
    alert_source TEXT NOT NULL,
    raw_message TEXT NOT NULL,
    metric_name TEXT,
    metric_value REAL,
    threshold REAL,
    tags TEXT NOT NULL DEFAULT '[]',
    rule_name TEXT,
    fingerprint TEXT,
    endpoint TEXT,
    deployment TEXT,
    region TEXT
  )`,
  `CREATE INDEX IF NOT EXISTS idx_alerts_fired ON alerts(fired_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_alerts_service ON alerts(service_id)`,
  `CREATE TABLE IF NOT EXISTS incidents (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    status TEXT NOT NULL,
    severity TEXT NOT NULL,
    started_at TEXT NOT NULL,
    resolved_at TEXT,
    acknowledged_at TEXT,
    acknowledged_by TEXT,
    root_cause_hypothesis TEXT NOT NULL,
    confidence_score INTEGER NOT NULL,
    affected_services TEXT NOT NULL,
    recommended_action TEXT NOT NULL,
    user_impact TEXT NOT NULL,
    evidence TEXT NOT NULL,
    checklist TEXT NOT NULL,
    correlation_summary TEXT NOT NULL,
    primary_alert_id INTEGER,
    created_by TEXT NOT NULL DEFAULT 'correlation-engine',
    suppressed_count INTEGER NOT NULL DEFAULT 0
  )`,
  `CREATE INDEX IF NOT EXISTS idx_incidents_started ON incidents(started_at DESC)`,
  `CREATE TABLE IF NOT EXISTS alert_incident_links (
    alert_id INTEGER NOT NULL,
    incident_id TEXT NOT NULL,
    correlation_reason TEXT NOT NULL,
    similarity_score INTEGER NOT NULL,
    signals TEXT NOT NULL,
    PRIMARY KEY (alert_id, incident_id)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_links_incident ON alert_incident_links(incident_id)`,
  `CREATE TABLE IF NOT EXISTS timeline_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    incident_id TEXT NOT NULL,
    timestamp TEXT NOT NULL,
    event_type TEXT NOT NULL,
    description TEXT NOT NULL,
    actor TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_timeline_incident ON timeline_events(incident_id, timestamp)`,
  `CREATE TABLE IF NOT EXISTS on_call_shifts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    engineer_name TEXT NOT NULL,
    role TEXT NOT NULL,
    start_time TEXT NOT NULL,
    end_time TEXT NOT NULL,
    team TEXT NOT NULL,
    contact TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS notifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    alert_id INTEGER NOT NULL,
    incident_id TEXT,
    channel TEXT NOT NULL,
    recipient TEXT NOT NULL,
    sent_at TEXT NOT NULL,
    status TEXT NOT NULL,
    suppressed_reason TEXT
  )`,
  `CREATE INDEX IF NOT EXISTS idx_notifications_status ON notifications(status)`,
  `CREATE TABLE IF NOT EXISTS simulation_runs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    scenario TEXT NOT NULL,
    started_at TEXT NOT NULL,
    alert_count INTEGER NOT NULL,
    incident_id TEXT,
    summary TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS replay_runs (
    id TEXT PRIMARY KEY,
    status TEXT NOT NULL,
    started_at TEXT NOT NULL,
    ends_at TEXT NOT NULL,
    incident_id TEXT,
    committed INTEGER NOT NULL DEFAULT 0,
    plan TEXT NOT NULL,
    finished_at TEXT
  )`,
];

let schemaReady: Promise<void> | null = null;

/** Create all tables once per isolate. Safe to call on every request. */
export async function ensureSchema(): Promise<void> {
  if (!schemaReady) {
    schemaReady = (async () => {
      const db = await getDb();
      await runBatch(SCHEMA_STATEMENTS.map((sql) => db.prepare(sql)));
    })().catch((error) => {
      schemaReady = null;
      throw error;
    });
  }
  return schemaReady;
}
