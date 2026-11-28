import type { IncidentRecord, LinkedAlert, Severity } from "./types";

/**
 * Presentation-layer explanations derived from the stored correlation data.
 * These do not re-cluster anything — they make the deterministic scores and
 * evidence inspectable on the incident page.
 */

export type ConfidenceRow = {
  label: string;
  points: number;
  evidence: string;
  kind: "base" | "positive" | "neutral" | "rule";
};

const ruleLabelFor = (title: string): string => {
  const t = title.toLowerCase();
  if (t.includes("pool")) return "Pool-exhaustion rule";
  if (t.includes("queue")) return "Queue-backlog rule";
  if (t.includes("cache")) return "Cache-degradation rule";
  if (t.includes("edge")) return "Edge-regression rule";
  if (t.includes("latency")) return "Latency rule";
  if (t.includes("5xx") || t.includes("healthy dependencies")) return "Service-local rule";
  return "Shared-dependency rule";
};

const ruleEvidenceFor = (title: string, alerts: LinkedAlert[], serviceCount: number): string => {
  const t = title.toLowerCase();
  const has = (pattern: RegExp) => alerts.some((a) => pattern.test(`${a.title} ${a.metric_name ?? ""} ${a.raw_message}`));
  const maxMetric = (metric: string) => {
    const values = alerts.filter((a) => a.metric_name === metric && a.metric_value !== null).map((a) => a.metric_value as number);
    return values.length ? Math.max(...values) : null;
  };

  if (t.includes("pool")) {
    const pool = maxMetric("db_connections") ?? maxMetric("db_pool_used_pct");
    const idle = maxMetric("idle_in_transaction");
    return `Pool saturation${pool ? ` at ${pool}` : ""}${idle ? `, ${idle} idle-in-transaction sessions` : ""}; ${serviceCount} services share database-primary.`;
  }
  if (t.includes("queue")) {
    const depth = maxMetric("queue_depth");
    const cpu = maxMetric("cpu_utilization_pct");
    return `Queue depth${depth ? ` ${depth.toLocaleString()}` : ""}${cpu ? ` with consumer CPU at ${Math.round(cpu)}%` : ""} — throughput-bound backlog.`;
  }
  if (t.includes("cache")) {
    return "Cache hit-ratio collapse plus downstream database reads across multiple services.";
  }
  if (t.includes("edge")) {
    return "Edge 5xx spike, cache-hit drop and an edge config rollout inside the same window.";
  }
  if (t.includes("latency")) {
    return "p99 growth without a matching 5xx increase points at a slow dependency.";
  }
  if (has(/5xx|error rate/i)) {
    return "Single service failing while shared dependencies stayed healthy.";
  }
  return "Shared dependency signals without a single named failing component.";
};

export function confidenceBreakdown(
  incident: IncidentRecord,
  alerts: LinkedAlert[],
): { rows: ConfidenceRow[]; total: number; ruleLabel: string } {
  const services = [...new Set(alerts.map((a) => a.service_name))];
  const serviceCount = services.length;
  const spanMinutes =
    alerts.length > 1
      ? Math.round(
          (new Date(alerts[alerts.length - 1].fired_at).getTime() - new Date(alerts[0].fired_at).getTime()) / 60000,
        )
      : 0;

  const releases = [...new Set(alerts.map((a) => a.deployment ?? a.tags.find((t) => t.startsWith("release:"))?.slice(8)).filter(Boolean))] as string[];
  const releaseAlerts = alerts.filter((a) => a.deployment || a.tags.some((t) => t.startsWith("release:"))).length;

  const base = 52;
  const spread = Math.min(20, Math.max(0, (serviceCount - 1) * 4));
  const releasePoints = releases.length > 0 ? 8 : 0;
  const timingPoints = spanMinutes > 0 && spanMinutes <= 15 ? 4 : 0;
  const rulePoints = Math.max(0, incident.confidence_score - (base + spread + releasePoints + timingPoints));
  const ruleLabel = ruleLabelFor(incident.title);

  const rows: ConfidenceRow[] = [
    {
      label: "Multi-alert cluster base",
      points: base,
      evidence: `${alerts.length} alerts grouped into ${incident.id} with at least one critical signal.`,
      kind: "base",
    },
    {
      label: "Service spread",
      points: spread,
      evidence: `${serviceCount} services affected: ${services.join(", ")}. ${spread === 20 ? "Capped at +20." : "4 points per additional service."}`,
      kind: spread > 0 ? "positive" : "neutral",
    },
    {
      label: "Release / deployment evidence",
      points: releasePoints,
      evidence:
        releasePoints > 0
          ? `${releases.join(", ")} appears on ${releaseAlerts} of ${alerts.length} alerts.`
          : "No shared release tag in the evidence — correlation rests on infrastructure and error signatures.",
      kind: releasePoints > 0 ? "positive" : "neutral",
    },
    {
      label: "Time compression",
      points: timingPoints,
      evidence:
        timingPoints > 0
          ? `First to last alert spans ${spanMinutes} minutes (≤15 min earns +4).`
          : `Alerts span ${spanMinutes} minutes, above the 15-minute bonus window.`,
      kind: timingPoints > 0 ? "positive" : "neutral",
    },
    {
      label: `${ruleLabel} · specific evidence`,
      points: rulePoints,
      evidence: ruleEvidenceFor(incident.title, alerts, serviceCount),
      kind: "rule",
    },
  ];

  const total = rows.reduce((sum, row) => sum + row.points, 0);
  return { rows, total, ruleLabel };
}

export type ChainNode = { label: string; detail: string; count?: number; severity?: Severity };

export type IncidentChain = {
  root: ChainNode;
  affected: ChainNode[];
  impact: { label: string; stats: string[] };
};

export function incidentChain(incident: IncidentRecord, alerts: LinkedAlert[]): IncidentChain {
  const primary = alerts.find((a) => a.is_primary) ?? alerts[0];
  const rootService = primary?.service_name ?? incident.affected_services[0] ?? "unknown";
  const rootAlert = alerts.find((a) => a.service_name === rootService) ?? primary;

  const rootDetail = rootAlert?.metric_name
    ? `${rootAlert.metric_name} ${rootAlert.metric_value ?? ""}${rootAlert.threshold !== null ? ` / ${rootAlert.threshold}` : ""}`
    : rootAlert?.title ?? "primary signal";

  const byService = new Map<string, { count: number; severity: Severity }>();
  for (const alert of alerts) {
    if (alert.service_name === rootService) continue;
    const entry = byService.get(alert.service_name) ?? {
      count: 0,
      severity: alert.severity,
    };
    entry.count += 1;
    if (alert.severity === "critical") entry.severity = "critical";
    else if (alert.severity === "warning" && entry.severity !== "critical") entry.severity = "warning";
    byService.set(alert.service_name, entry);
  }

  const affected: ChainNode[] = [...byService.entries()]
    .sort((a, b) => b[1].count - a[1].count)
    .map(([name, value]) => ({
      label: name,
      detail: `${value.count} alert${value.count === 1 ? "" : "s"} in the cluster`,
      count: value.count,
      severity: value.severity,
    }));

  const metric = (name: string) => {
    const values = alerts
      .filter((a) => a.metric_name === name && a.metric_value !== null)
      .map((a) => a.metric_value as number);
    return values.length ? Math.max(...values) : null;
  };

  const stats: string[] = [];
  const success = metric("checkout_success_rate_pct");
  if (success !== null) stats.push(`Checkout success ${success}% (SLO 99%)`);
  const auth = metric("payment_auth_failure_pct");
  if (auth !== null) stats.push(`Authorization failures ${auth}%`);
  const p99 = metric("p99_latency_ms");
  if (p99 !== null && stats.length < 3) stats.push(`Peak p99 ${Math.round(p99)}ms`);
  const queue = metric("queue_depth");
  if (queue !== null && stats.length < 3) stats.push(`Queue depth ${queue.toLocaleString()}`);
  const edge5xx = metric("http_5xx_rate_pct");
  if (edge5xx !== null && stats.length < 3) stats.push(`Edge 5xx ${edge5xx}%`);
  if (stats.length === 0) stats.push(`${incident.affected_services.length} services degraded`);

  return {
    root: { label: rootService, detail: rootDetail, severity: primary?.severity ?? incident.severity },
    affected,
    impact: {
      label: success !== null ? "Customer checkout impact" : queue !== null ? "Customer delivery impact" : "User impact",
      stats: stats.slice(0, 3),
    },
  };
}
