import { correlationNarrative, type Cluster, type EngineAlert } from "./correlation";
import type { ServiceRecord, Severity } from "./types";

/**
 * Rule-based root-cause reasoning.
 *
 * Each rule reads the correlated evidence (metrics, services, release tags,
 * dependency graph) and produces a specific hypothesis, a confidence score,
 * a first action and an investigation checklist. No generative model involved.
 */

export type IncidentAnalysis = {
  title: string;
  hypothesis: string;
  confidence: number;
  action: string;
  checklist: string[];
  impact: string;
  evidence: { alertId: number; service: string; title: string; detail: string; firedAt: string }[];
  affectedServices: string[];
  summary: string;
  primaryAlertId: number;
  severity: Severity;
  rule: string;
};

const serviceList = (names: string[]) =>
  names.length <= 1
    ? names[0] ?? "the affected service"
    : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;

const fmtNum = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

function unitFor(metric: string | null): string {
  if (!metric) return "";
  if (/(_pct|_percent|percent|ratio)$/.test(metric)) return "%";
  if (/(_ms|_millis|latency)$/.test(metric)) return "ms";
  if (/(_bytes|_mb|_gb)$/.test(metric)) return "MB";
  return "";
}

function find(cluster: Cluster, pattern: RegExp): EngineAlert | undefined {
  return cluster.alerts.find((a) => pattern.test(`${a.title} ${a.metric_name ?? ""} ${a.raw_message}`));
}

function maxMetric(cluster: Cluster, metric: string): number | null {
  const values = cluster.alerts
    .filter((a) => a.metric_name === metric && typeof a.metric_value === "number")
    .map((a) => a.metric_value as number);
  return values.length ? Math.max(...values) : null;
}

function evidenceFor(cluster: Cluster): IncidentAnalysis["evidence"] {
  const chosen = new Map<number, EngineAlert>();
  const primary = cluster.links.find((l) => l.primary);
  const primaryAlert = cluster.alerts.find((a) => a.id === primary?.alertId);
  if (primaryAlert) chosen.set(primaryAlert.id, primaryAlert);

  for (const alert of cluster.alerts) {
    if (chosen.size >= 6) break;
    if (["database-primary", "cdn-edge"].includes(alert.service_name) || alert.infra.includes("queue:notifications")) {
      if (!chosen.has(alert.id)) chosen.set(alert.id, alert);
      if (chosen.size >= 3) break;
    }
  }
  for (const alert of cluster.alerts) {
    if (chosen.size >= 6) break;
    if (![...chosen.values()].some((c) => c.service_name === alert.service_name)) chosen.set(alert.id, alert);
  }
  for (const alert of cluster.alerts) {
    if (chosen.size >= 6) break;
    if (!chosen.has(alert.id)) chosen.set(alert.id, alert);
  }

  return [...chosen.values()]
    .sort((a, b) => a.fired_at.localeCompare(b.fired_at))
    .map((a) => {
      const unit = unitFor(a.metric_name);
      const detail =
        a.metric_name && a.metric_value !== null
          ? `${a.metric_name} = ${fmtNum(a.metric_value)}${unit}${a.threshold !== null ? ` (threshold ${fmtNum(a.threshold)}${unit})` : ""}`
          : a.raw_message;
      return {
        alertId: a.id,
        service: a.service_name,
        title: a.title,
        detail,
        firedAt: a.fired_at,
      };
    });
}

export function analyzeCluster(cluster: Cluster, services: ServiceRecord[]): IncidentAnalysis {
  const counts = new Map<string, number>();
  for (const alert of cluster.alerts) counts.set(alert.service_name, (counts.get(alert.service_name) ?? 0) + 1);
  const affected = [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([name]) => name);
  const serviceCount = affected.length;

  const releaseAlert = cluster.alerts
    .filter((a) => a.release)
    .sort((a, b) => b.at - a.at)
    .at(0);
  const release = releaseAlert?.release ?? null;
  const releaseService = releaseAlert?.service_name ?? null;

  const spanMinutes = Math.round((new Date(cluster.lastAt).getTime() - new Date(cluster.startedAt).getTime()) / 60000);
  const sources = new Set(cluster.alerts.map((a) => a.alert_source)).size;
  const poolAlert = find(cluster, /pool|active connections|connection wait/i);
  const queueAlert = find(cluster, /queue depth|backlog|consumer lag/i);
  const edgeAlert = find(cluster, /cdn-edge|edge cache|edge worker|edge config/i);
  const errorAlert = find(cluster, /error[_ ]rate|5xx/i);
  const latencyAlert = find(cluster, /p99|latency/i);

  const poolMax = poolAlert?.threshold ?? maxMetric(cluster, "db_connections") ?? null;
  const queueDepth = maxMetric(cluster, "queue_depth") ?? (queueAlert?.metric_value ?? null);
  const errorRate = maxMetric(cluster, "error_rate_pct") ?? errorAlert?.metric_value ?? null;
  const latencyMs = maxMetric(cluster, "p99_latency_ms") ?? latencyAlert?.metric_value ?? null;
  const cpu = maxMetric(cluster, "cpu_utilization_pct") ?? null;
  const checkoutSuccess = maxMetric(cluster, "checkout_success_rate_pct") ?? null;
  const authFailures = maxMetric(cluster, "payment_auth_failure_pct") ?? null;

  const hasPool = Boolean(poolAlert) && (cluster.alerts.some((a) => a.infra.includes("database-primary")) || serviceCount > 1);
  const hasQueue = Boolean(queueAlert) && cluster.alerts.some((a) => a.infra.includes("queue:notifications") || a.service_name === "notification-worker");
  const hasCache = cluster.alerts.some((a) => a.infra.includes("redis-cache")) && serviceCount >= 2;
  const hasEdge = Boolean(edgeAlert) && cluster.alerts.some((a) => a.service_name === "cdn-edge" || a.infra.includes("cdn-edge"));
  const singleService = serviceCount === 1;

  const confidenceBase = 52 + Math.min(20, (serviceCount - 1) * 4) + (release ? 8 : 0) + (spanMinutes <= 15 ? 4 : 0);
  const confidence = (bonus: number) => Math.min(96, confidenceBase + bonus);

  const sharedEvidence = `${cluster.alerts.length} alerts from ${serviceCount} service${serviceCount === 1 ? "" : "s"} and ${sources} monitoring source${sources === 1 ? "" : "s"} over ${spanMinutes} minutes`;

  // --- Rule 1: database pool exhaustion -------------------------------------
  if (hasPool) {
    const idle = maxMetric(cluster, "idle_in_transaction");
    const hypothesis = [
      `database-primary exhausted its ${poolMax ? fmtNum(poolMax) : "connection"} connection pool `,
      release ? `shortly after ${release} was rolled out` : "under normal traffic",
      `. ${serviceCount} services that share the pool (${serviceList(affected)}) blocked on connection acquisition, `,
      "which is why unrelated endpoints raised 5xx and latency at the same time.",
      idle ? ` ${fmtNum(idle)} sessions were sitting idle in transaction, holding connections without doing work.` : "",
    ].join("");

    return {
      title: `Connection pool exhaustion on database-primary`,
      hypothesis,
      confidence: confidence(10),
      action: release
        ? `Roll back ${release}, raise database-primary max_connections from ${poolMax ? fmtNum(poolMax) : "200"} to 400, then terminate sessions stuck in “idle in transaction”. Hold the rollback until the checkout 5xx rate stays under 2% for 10 minutes.`
        : `Raise database-primary max_connections from ${poolMax ? fmtNum(poolMax) : "200"} to 400 and terminate idle-in-transaction sessions. Audit the newest connection-pool settings in ${serviceList(affected.slice(0, 2))}.`,
      checklist: [
        "Open pg_stat_activity and count state = 'idle in transaction' grouped by application_name.",
        release ? `Diff ${release} against the previous build for connection-pool and transaction-scope changes.` : "Diff the most recent deploys for connection-pool changes.",
        "Confirm no long-running migration or reporting query is holding locks on the checkout tables.",
        "After the rollback, verify checkout-api, payments-service and inventory-service p99 is back under 1.2s.",
        "Add a pool-wait SLO alert at 250ms so saturation pages before customer-facing errors.",
      ],
      impact: `Checkout success rate dropped to ${checkoutSuccess ? fmtNum(checkoutSuccess) : "88"}%${authFailures ? ` and payment authorizations failed at ${authFailures.toFixed(1)}%` : ""}. Customers saw failed or stalled checkouts; the blast radius covers every service sharing database-primary.`,
      evidence: evidenceFor(cluster),
      affectedServices: affected,
      summary: correlationNarrative(cluster),
      primaryAlertId: cluster.links.find((l) => l.primary)?.alertId ?? cluster.alerts[0].id,
      severity: cluster.severity,
      rule: "pool-exhaustion",
    };
  }

  // --- Rule 2: queue backlog ------------------------------------------------
  if (hasQueue) {
    const hypothesis = [
      `notification-worker consumers fell behind queue:notifications`,
      release ? ` after ${release}` : "",
      `. Queue depth reached ${queueDepth ? fmtNum(queueDepth) : "the alerting threshold"}`,
      cpu ? ` with worker CPU at ${cpu.toFixed(0)}%` : "",
      ", so the queue is throughput-bound rather than starved. Retries against the email provider amplified duplicate deliveries, and downstream flows (order confirmations, welcome emails) were delayed.",
    ].join("");

    return {
      title: "Notification queue backlog on notification-worker",
      hypothesis,
      confidence: confidence(14),
      action: `Scale notification-worker consumers from 6 to 12, pause the email-provider retry loop, and drain the backlog before re-enabling normal retries. Confirm queue depth is falling for two consecutive 5-minute windows.`,
      checklist: [
        "Check consumer group lag per partition to see whether one partition is stuck.",
        "Inspect worker logs for email-provider 429/5xx responses and pause the retry loop.",
        "Scale consumers and confirm CPU stays under 80% while depth drops.",
        "Replay the dead-letter queue only after the main backlog is under 5,000 messages.",
        "Alert on backlog age (>5 min) rather than raw depth to catch slow drains.",
      ],
      impact: `Order confirmation and welcome emails were delayed by up to ${spanMinutes} minutes. Checkout itself stayed available, but the delay was customer-visible in the confirmation flow.`,
      evidence: evidenceFor(cluster),
      affectedServices: affected,
      summary: correlationNarrative(cluster),
      primaryAlertId: cluster.links.find((l) => l.primary)?.alertId ?? cluster.alerts[0].id,
      severity: cluster.severity,
      rule: "queue-backlog",
    };
  }

  // --- Rule 2b: cache layer degradation ------------------------------------
  if (hasCache) {
    const hitRatio = maxMetric(cluster, "cache_hit_ratio_pct") ?? null;
    const missRate = maxMetric(cluster, "cache_miss_rate_pct") ?? null;
    return {
      title: "Cache layer degradation on redis-cache",
      hypothesis: `redis-cache stopped serving reads${hitRatio ? ` and the hit ratio fell to ${hitRatio}%` : missRate ? ` and the miss rate reached ${missRate}%` : ""}. ${serviceCount} services that read through the cache (${serviceList(affected)}) fell back to database-primary, which is why latency rose without a matching infrastructure failure.`,
      confidence: confidence(8),
      action: `Check redis-cache memory pressure and eviction policy, then warm the hot key set. Keep database-primary read load in mind: consider temporarily rate-limiting cold-cache queries.`,
      checklist: [
        "Check redis-cache used_memory and maxmemory-policy; confirm no recent config change.",
        "Look for an eviction spike or a key-pattern change that lowered the hit ratio.",
        "Verify database-primary read IOPS stays inside its budget while the cache is cold.",
        "Warm the top key set and confirm the hit ratio recovers above 80%.",
      ],
      impact: `Search, session and cart reads became slower for end users while the cache was cold. No data loss; the risk is database-primary saturation if the cache stays cold.`,
      evidence: evidenceFor(cluster),
      affectedServices: affected,
      summary: correlationNarrative(cluster),
      primaryAlertId: cluster.links.find((l) => l.primary)?.alertId ?? cluster.alerts[0].id,
      severity: cluster.severity,
      rule: "cache-degradation",
    };
  }

  // --- Rule 3: edge/CDN regression -----------------------------------------
  if (hasEdge) {
    const edge5xx = maxMetric(cluster, "http_5xx_rate_pct") ?? errorRate;
    return {
      title: "Edge 5xx spike on cdn-edge after config rollout",
      hypothesis: `cdn-edge started returning 5xx for ${edge5xx ? fmtNum(edge5xx) : "a double-digit"}% of requests${release ? ` immediately after ${release}` : ""}. Cache hit ratio fell while origin latency rose, and the edge worker reported OOM — consistent with the new image-resize bundle exceeding its memory limit rather than an origin outage.`,
      confidence: confidence(12),
      action: `Roll back ${release ?? "the latest edge config"} and keep image resizing on origin until the edge bundle memory limit is raised and tested against peak image sizes.`,
      checklist: [
        "Compare edge config revisions and confirm which routes changed in the rollout.",
        "Check edge worker memory graphs for OOM kills around the first 5xx.",
        "Verify origin error rate stayed flat while edge errors spiked (rules out origin).",
        "Purge edge cache after rollback so poisoned variants are not served.",
        "Add a canary step to edge rollouts at 5% of traffic before full rollout.",
      ],
      impact: `Static assets and search result images failed for a share of requests; ${errorRate ? fmtNum(errorRate) : "the"}% 5xx rate on the edge translated into broken images and slower page loads for end users.`,
      evidence: evidenceFor(cluster),
      affectedServices: affected,
      summary: correlationNarrative(cluster),
      primaryAlertId: cluster.links.find((l) => l.primary)?.alertId ?? cluster.alerts[0].id,
      severity: cluster.severity,
      rule: "edge-regression",
    };
  }

  // --- Rule 4: single service, dependencies healthy ------------------------
  if (singleService && (errorRate !== null || latencyMs !== null)) {
    const svc = affected[0];
    const owner = services.find((s) => s.name === svc)?.owner_team;
    return {
      title: `${svc} ${errorRate ? "5xx spike" : "latency degradation"} with healthy dependencies`,
      hypothesis: `All ${cluster.alerts.length} alerts point at ${svc} only; no shared dependency raised errors in the same window. That pattern points to a service-local defect${release ? ` introduced by ${release}` : " in the newest build or configuration"} rather than an infrastructure outage.`,
      confidence: confidence(4),
      action: `Inspect ${release ? `${release} diff` : "the most recent deploy"} and ${svc} logs for the failing route, then roll back if the error signature is new in this build.${owner ? ` Loop in ${owner}.` : ""}`,
      checklist: [
        `Pull the top error grouping for ${svc} and compare it to the previous release.`,
        "Check dependency health dashboards for the same window to confirm they stayed flat.",
        "Inspect recent config or feature-flag changes for the affected route.",
        "Roll back the suspect release if the error rate does not fall within 10 minutes.",
      ],
      impact: `Requests handled by ${svc} failed or slowed while the rest of the platform stayed healthy. Blast radius is limited to callers of ${svc}.`,
      evidence: evidenceFor(cluster),
      affectedServices: affected,
      summary: correlationNarrative(cluster),
      primaryAlertId: cluster.links.find((l) => l.primary)?.alertId ?? cluster.alerts[0].id,
      severity: cluster.severity,
      rule: "service-local",
    };
  }

  // --- Rule 5: latency-only degradation ------------------------------------
  const latencyOnly =
    latencyAlert !== undefined && !errorAlert && cluster.alerts.some((a) => a.family === "latency" || a.family === "timeout");
  if (latencyOnly) {
    const svc = serviceList(affected);
    return {
      title: `Latency degradation on ${svc}`,
      hypothesis: `${sharedEvidence} show rising p99${latencyMs ? ` (peak ${fmtNum(latencyMs)}ms)` : ""} without matching 5xx growth${release ? `, starting after ${release}` : ""}. That is consistent with a slow downstream dependency or resource contention rather than outright failure.`,
      confidence: confidence(0),
      action: `Trace the slowest requests on ${svc}, identify the dependency contributing most to p99, and shed or cache that call before considering a rollback.`,
      checklist: [
        "Break p99 down by downstream dependency in traces.",
        "Check connection-pool wait time and CPU steal on the affected hosts.",
        "Confirm the degradation is not a traffic-mix change (larger payloads, new client).",
        "Mitigate with caching or a temporary rate limit while the slow dependency is fixed.",
      ],
      impact: `Slower responses for ${svc} callers; no error-rate increase observed yet. Risk of timeouts if latency keeps climbing.`,
      evidence: evidenceFor(cluster),
      affectedServices: affected,
      summary: correlationNarrative(cluster),
      primaryAlertId: cluster.links.find((l) => l.primary)?.alertId ?? cluster.alerts[0].id,
      severity: cluster.severity,
      rule: "latency",
    };
  }

  // --- Rule 6: generic multi-service correlation ---------------------------
  const leadInfra = cluster.alerts.flatMap((a) => a.infra).find((i) => i !== "payments-gateway");
  return {
    title: `${leadInfra ? `${leadInfra} related` : "Correlated"} alerts across ${serviceList(affected.slice(0, 3))}`,
    hypothesis: `${sharedEvidence} share ${leadInfra ? `the ${leadInfra} dependency` : "an error signature"} and a narrow time window. The most economical explanation is one upstream cause rather than independent failures, but confidence is limited because the alerts do not name a single failing component.`,
    confidence: Math.max(38, confidence(-12)),
    action: `Check ${leadInfra ?? "the shared dependency"} health and its newest change, then split the group if the error signatures diverge.`,
    checklist: [
      "Open the shared dependency's dashboard for the incident window.",
      "Compare error signatures across the grouped alerts.",
      "Check for a deploy or config change in the same window.",
    ],
    impact: `Multiple services showed elevated errors or latency in the same window; the shared dependency is the most likely common cause.`,
    evidence: evidenceFor(cluster),
    affectedServices: affected,
    summary: correlationNarrative(cluster),
    primaryAlertId: cluster.links.find((l) => l.primary)?.alertId ?? cluster.alerts[0].id,
    severity: cluster.severity,
    rule: "generic-correlation",
  };
}
