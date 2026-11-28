import type { AlertRecord, ServiceRecord, Severity } from "./types";

/**
 * Explainable alert correlation.
 *
 * Every decision is a weighted, inspectable signal — no ML, no external API.
 * Signals: infrastructure overlap, service dependency overlap, shared release
 * tag, error-signature similarity, time proximity, metric direction and
 * alert-source agreement.
 */

export type Signal = { label: string; points: number };

export type EngineAlert = AlertRecord & {
  dependencies: string[];
  infra: string[];
  family: string;
  signature: string;
  release: string | null;
  isNoise: boolean;
  at: number;
};

export type CorrelationLink = {
  alertId: number;
  score: number;
  reason: string;
  signals: Signal[];
  primary: boolean;
};

export type Cluster = {
  alerts: EngineAlert[];
  links: CorrelationLink[];
  severity: Severity;
  startedAt: string;
  lastAt: string;
};

export type CorrelationResult = {
  clusters: Cluster[];
  isolated: EngineAlert[];
  noise: EngineAlert[];
};

const INFRA_KEYWORDS: Record<string, string[]> = {
  "database-primary": [
    "database-primary",
    "postgres",
    "connection pool",
    "db connection",
    "database connection",
    "rds",
    "idle in transaction",
  ],
  "cdn-edge": ["cdn-edge", "edge cache", "edge worker", "cdn", "image resize"],
  "queue:notifications": [
    "queue:notifications",
    "notification queue",
    "queue depth",
    "consumer lag",
    "backlog",
    "dlq",
    "notifications-queue",
  ],
  "redis-cache": ["redis", "redis-cache"],
  "payments-gateway": ["payments-gateway", "payment gateway", "acquirer"],
};

const KNOWN_INFRA = Object.keys(INFRA_KEYWORDS);

/** Error families used for signature similarity. */
const FAMILY_RULES: { family: string; match: RegExp }[] = [
  { family: "db_connection", match: /pool|connection|too many clients|idle in transaction|pg_/i },
  { family: "timeout", match: /timeout|timed out|deadline exceeded/i },
  { family: "availability", match: /\b5xx\b|error[_ ]rate|fail(ed|ure)|non-2xx|http 5\d\d/i },
  { family: "latency", match: /p99|latency|slow|degraded performance/i },
  { family: "saturation", match: /cpu|memory|saturat|disk|oom|throttl/i },
  { family: "queue", match: /queue|backlog|consumer lag|dlq|depth/i },
  { family: "cache", match: /cache|miss rate|hit ratio/i },
  { family: "deploy", match: /deploy|rollout|release|build/i },
  { family: "certificate", match: /cert|tls|ssl|expir/i },
  { family: "quota", match: /\b429\b|rate limit|quota/i },
];

export function normalizeText(input: string): string {
  return input
    .toLowerCase()
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{3}-[0-9a-f]{4}-[0-9a-f]{12}/g, " ")
    .replace(/\b\d+(\.\d+)?(ms|s|m|%|k|mb|gb|rps)?\b/g, " ")
    .replace(/[^a-z0-9:._/\- ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function classifyFamily(alert: AlertRecord): string {
  const haystack = `${alert.title} ${alert.metric_name ?? ""} ${alert.raw_message}`;
  for (const rule of FAMILY_RULES) {
    if (rule.match.test(haystack)) return rule.family;
  }
  return "other";
}

function infraOf(alert: AlertRecord): string[] {
  const found = new Set<string>();
  if (KNOWN_INFRA.includes(alert.service_name)) found.add(alert.service_name);

  const haystack = `${alert.title} ${alert.raw_message} ${alert.metric_name ?? ""} ${alert.tags.join(" ")}`.toLowerCase();
  for (const [component, needles] of Object.entries(INFRA_KEYWORDS)) {
    if (needles.some((needle) => haystack.includes(needle))) found.add(component);
  }
  return [...found];
}

function releaseOf(alert: AlertRecord): string | null {
  if (alert.deployment) return alert.deployment;
  const tag = alert.tags.find((t) => t.startsWith("release:"));
  return tag ? tag.slice("release:".length) : null;
}

export function toEngineAlert(alert: AlertRecord, services: ServiceRecord[]): EngineAlert {
  const service = services.find((s) => s.name === alert.service_name);
  const haystack = `${alert.title} ${alert.raw_message} ${alert.tags.join(" ")}`.toLowerCase();
  const isNoise =
    alert.tags.includes("canary") ||
    haystack.includes("environment:staging") ||
    haystack.includes("env:staging") ||
    haystack.includes("canary") ||
    haystack.includes("synthetic-monitor");

  return {
    ...alert,
    dependencies: service?.dependencies ?? [],
    infra: infraOf(alert),
    family: classifyFamily(alert),
    signature: `${alert.service_name}:${alert.metric_name ?? normalizeText(alert.title)}`,
    release: releaseOf(alert),
    isNoise,
    at: new Date(alert.fired_at).getTime(),
  };
}

const overlap = (a: string[], b: string[]) => a.filter((x) => b.includes(x));

function directionMatches(a: EngineAlert, b: EngineAlert): boolean {
  const rising = new Set(["latency", "availability", "saturation", "queue", "db_connection", "timeout"]);
  return rising.has(a.family) && rising.has(b.family) && a.family !== b.family;
}

function minToLabel(ms: number): string {
  const mins = Math.max(1, Math.round(ms / 60000));
  return `${mins} min`;
}

/** Weighted pairwise similarity, 0–100, with a human-readable signal list. */
export function scorePair(a: EngineAlert, b: EngineAlert): { score: number; signals: Signal[] } {
  const signals: Signal[] = [];
  const aInfra = a.infra;
  const bInfra = b.infra;
  const sharedInfra = overlap(aInfra, bInfra);
  const aDeps = a.dependencies.filter((d) => KNOWN_INFRA.includes(d));
  const bDeps = b.dependencies.filter((d) => KNOWN_INFRA.includes(d));
  const depBridge = [
    ...new Set([
      ...overlap(aDeps, bInfra),
      ...overlap(bDeps, aInfra),
      ...overlap(aDeps, bDeps),
      ...overlap(a.dependencies, [b.service_name]),
      ...overlap(b.dependencies, [a.service_name]),
    ]),
  ];

  if (sharedInfra.length > 0) {
    signals.push({
      label: `same infrastructure component ${sharedInfra.join(", ")}`,
      points: 34,
    });
  } else if (depBridge.length > 0) {
    const bridge = depBridge[0];
    signals.push({
      label:
        bridge === b.service_name || bridge === a.service_name
          ? `direct service dependency ${a.service_name} ↔ ${b.service_name}`
          : `both alerts trace to ${bridge} (shared dependency)`,
      points: 28,
    });
  }

  if (a.release && b.release && a.release === b.release) {
    signals.push({ label: `same release tag ${a.release}`, points: 22 });
  }

  if (a.service_name === b.service_name) {
    signals.push({ label: `same service ${a.service_name}`, points: 16 });
  }

  if (a.family === b.family && a.family !== "other") {
    signals.push({ label: `same error signature “${a.family.replace(/_/g, " ")}”`, points: 16 });
  }

  const delta = Math.abs(a.at - b.at);
  if (delta <= 5 * 60000) {
    signals.push({ label: `fired ${minToLabel(delta)} apart`, points: 12 });
  } else if (delta <= 12 * 60000) {
    signals.push({ label: `fired ${minToLabel(delta)} apart`, points: 9 });
  } else if (delta <= 30 * 60000) {
    signals.push({ label: `fired ${minToLabel(delta)} apart`, points: 6 });
  }

  if (directionMatches(a, b)) {
    signals.push({
      label: `correlated metric direction (${a.family.replace(/_/g, " ")} + ${b.family.replace(/_/g, " ")})`,
      points: 8,
    });
  }

  const deployAlert = a.family === "deploy" ? a : b.family === "deploy" ? b : null;
  if (deployAlert?.release) {
    const other = deployAlert === a ? b : a;
    const releaseService = deployAlert.release.split("@")[0];
    const inRolloutPath =
      other.service_name === releaseService ||
      other.dependencies.includes(releaseService) ||
      deployAlert.dependencies.includes(other.service_name);
    if (inRolloutPath && Math.abs(a.at - b.at) <= 25 * 60000) {
      signals.push({ label: `fired inside the ${deployAlert.release} rollout window`, points: 12 });
    }
  }

  if (a.endpoint && a.endpoint === b.endpoint) {
    signals.push({ label: `same endpoint ${a.endpoint}`, points: 4 });
  }
  if (a.alert_source === b.alert_source) {
    signals.push({ label: `same alert source (${a.alert_source})`, points: 3 });
  }
  if (a.region && a.region === b.region) {
    signals.push({ label: `same region ${a.region}`, points: 2 });
  }

  const structural = signals.some((s) =>
    /same infrastructure|shared dependency|service dependency|same release tag|same service|rollout window/.test(
      s.label,
    ),
  );

  let score = signals.reduce((sum, s) => sum + s.points, 0);
  if (!structural) score = Math.min(score, 40);
  return { score: Math.max(0, Math.min(100, score)), signals };
}

function describeSignals(signals: Signal[], a: EngineAlert, b: EngineAlert): string {
  const top = [...signals]
    .sort((x, y) => y.points - x.points)
    .slice(0, 3)
    .map((s) => s.label);
  const lead = `${a.service_name} ↔ ${b.service_name}`;
  return `${lead}: ${top.join("; ")}.`;
}

const TIME_WINDOW_MS = 30 * 60000;
const JOIN_THRESHOLD = 50;
const MIN_CLUSTER_SIZE = 3;

export function correlate(alerts: AlertRecord[], services: ServiceRecord[]): CorrelationResult {
  const engineAlerts = alerts
    .map((a) => toEngineAlert(a, services))
    .sort((a, b) => a.at - b.at);

  const noise = engineAlerts.filter((a) => a.isNoise);
  const candidates = engineAlerts.filter((a) => !a.isNoise);

  type Working = { alerts: EngineAlert[]; links: Map<number, CorrelationLink> };
  const clusters: Working[] = [];

  for (const alert of candidates) {
    let best: { cluster: Working; score: number; signals: Signal[]; member: EngineAlert } | null = null;

    for (const cluster of clusters) {
      const last = cluster.alerts[cluster.alerts.length - 1];
      if (alert.at - last.at > TIME_WINDOW_MS) continue;
      if (cluster.alerts.length > 60) continue;

      // Compare with the most recent members; older members are represented by the cluster core.
      for (const member of cluster.alerts.slice(-15)) {
        if (Math.abs(alert.at - member.at) > TIME_WINDOW_MS) continue;
        const { score, signals } = scorePair(alert, member);
        if (!best || score > best.score) best = { cluster, score, signals, member };
      }
    }

    if (best && best.score >= JOIN_THRESHOLD) {
      best.cluster.alerts.push(alert);
      best.cluster.links.set(alert.id, {
        alertId: alert.id,
        score: best.score,
        reason: describeSignals(best.signals, alert, best.member),
        signals: best.signals,
        primary: false,
      });
      if (!best.cluster.links.has(best.member.id)) {
        best.cluster.links.set(best.member.id, {
          alertId: best.member.id,
          score: 100,
          reason: `Earliest signal in the group from ${best.member.service_name}.`,
          signals: [],
          primary: false,
        });
      }
    } else {
      clusters.push({ alerts: [alert], links: new Map() });
    }
  }

  const isolated: EngineAlert[] = [];
  const promoted: Cluster[] = [];

  for (const cluster of clusters) {
    const hasCritical = cluster.alerts.some((alert) => alert.severity === "critical");
    if (cluster.alerts.length < MIN_CLUSTER_SIZE || !hasCritical) {
      // Small or warning-only groups are not worth a page: they stay visible
      // in the alert feed as isolated signals.
      isolated.push(...cluster.alerts);
      continue;
    }

    const links: CorrelationLink[] = cluster.alerts.map((alert) => {
      const existing = cluster.links.get(alert.id);
      if (existing) return existing;
      return {
        alertId: alert.id,
        score: 90,
        reason: `Earliest signal in the group from ${alert.service_name}.`,
        signals: [],
        primary: false,
      };
    });

    // The primary alert is the earliest critical infra/root-cause signal if present,
    // never the deploy event itself.
    const primary =
      cluster.alerts.find(
        (a) => a.severity === "critical" && a.family !== "deploy" && a.infra.length > 0,
      ) ??
      cluster.alerts.find((a) => a.family !== "deploy") ??
      cluster.alerts[0];
    for (const link of links) link.primary = link.alertId === primary.id;

    const severity: Severity = cluster.alerts.some((a) => a.severity === "critical")
      ? "critical"
      : cluster.alerts.some((a) => a.severity === "warning")
        ? "warning"
        : "info";

    promoted.push({
      alerts: cluster.alerts,
      links,
      severity,
      startedAt: cluster.alerts[0].fired_at,
      lastAt: cluster.alerts[cluster.alerts.length - 1].fired_at,
    });
  }

  promoted.sort((a, b) => b.alerts.length - a.alerts.length || a.startedAt.localeCompare(b.startedAt));
  return { clusters: promoted, isolated, noise };
}

/** Human sentence describing a cluster's strongest correlation evidence. */
export function correlationNarrative(cluster: Cluster): string {
  const lead = cluster.links[0];
  const serviceCount = new Set(cluster.alerts.map((a) => a.service_name)).size;
  const sources = new Set(cluster.alerts.map((a) => a.alert_source)).size;
  const minutes = Math.round(
    (new Date(cluster.lastAt).getTime() - new Date(cluster.startedAt).getTime()) / 60000,
  );
  return `Based on ${cluster.alerts.length} correlated alerts across ${serviceCount} services and ${sources} monitoring sources, spanning ${minutes} minutes. ${lead.reason}`;
}
