import { correlate, type Cluster } from "./correlation";
import { getDb, runBatch } from "./db";
import { analyzeCluster } from "./rootcause";
import { ensureSchema } from "./schema";
import type { AlertStatus, Severity, ServiceRecord } from "./types";

/**
 * Synthetic observability seed.
 *
 * Builds a believable 24-hour on-call timeline: three correlated incidents
 * (database pool exhaustion, queue backlog, edge regression), isolated alerts,
 * canary false positives and background noise. Nothing here touches a real
 * monitoring system.
 */

export const SEED_VERSION = "pagerquieter-2026-11-25.1";
export const SEED_FLAG = "seeded_version";

const SERVICES: Omit<ServiceRecord, "id">[] = [
  {
    name: "checkout-api",
    tier: "tier-1",
    owner_team: "Storefront",
    environment: "production",
    description: "Cart and checkout orchestration (REST + gRPC)",
    dependencies: ["payments-service", "inventory-service", "database-primary", "queue:notifications"],
    baseline_error_rate: 0.32,
    baseline_p99_ms: 480,
    baseline_saturation: 42,
  },
  {
    name: "payments-service",
    tier: "tier-1",
    owner_team: "Payments",
    environment: "production",
    description: "Authorizations, captures and refunds",
    dependencies: ["database-primary", "payments-gateway"],
    baseline_error_rate: 0.21,
    baseline_p99_ms: 610,
    baseline_saturation: 38,
  },
  {
    name: "inventory-service",
    tier: "tier-1",
    owner_team: "Fulfillment",
    environment: "production",
    description: "Stock levels, reservations and warehouse sync",
    dependencies: ["database-primary"],
    baseline_error_rate: 0.28,
    baseline_p99_ms: 540,
    baseline_saturation: 44,
  },
  {
    name: "notification-worker",
    tier: "tier-2",
    owner_team: "Messaging",
    environment: "production",
    description: "Email and push delivery consumers",
    dependencies: ["database-primary", "queue:notifications"],
    baseline_error_rate: 0.55,
    baseline_p99_ms: 720,
    baseline_saturation: 51,
  },
  {
    name: "search-api",
    tier: "tier-2",
    owner_team: "Discovery",
    environment: "production",
    description: "Catalog search, facets and image thumbnails",
    dependencies: ["database-primary", "cdn-edge"],
    baseline_error_rate: 0.35,
    baseline_p99_ms: 680,
    baseline_saturation: 47,
  },
  {
    name: "user-service",
    tier: "tier-2",
    owner_team: "Identity",
    environment: "production",
    description: "Sessions, profiles and password flows",
    dependencies: ["database-primary", "queue:notifications"],
    baseline_error_rate: 0.3,
    baseline_p99_ms: 420,
    baseline_saturation: 36,
  },
  {
    name: "database-primary",
    tier: "tier-1",
    owner_team: "Data Platform",
    environment: "production",
    description: "Aurora PostgreSQL primary (r6g.2xlarge, max_connections=200)",
    dependencies: [],
    baseline_error_rate: 0.02,
    baseline_p99_ms: 24,
    baseline_saturation: 55,
  },
  {
    name: "cdn-edge",
    tier: "tier-3",
    owner_team: "Platform",
    environment: "production",
    description: "Edge cache, image resizing and static delivery",
    dependencies: [],
    baseline_error_rate: 0.08,
    baseline_p99_ms: 95,
    baseline_saturation: 33,
  },
];

type SeedAlert = {
  m: number; // minutes before the anchor
  s: string; // service name
  t: string; // title
  sev: Severity;
  src: string;
  msg: string;
  met?: [string, number, number];
  tags: string[];
  rule: string;
  endpoint?: string;
  deployment?: string;
  status?: AlertStatus;
  resolveAfter?: number; // minutes
};

const prod = (...extra: string[]) => ["env:production", "region:us-east-1", ...extra];
const CHECKOUT_RELEASE = "release:checkout-api@v2.31.4";

// ---------------------------------------------------------------------------
// Incident A — database-primary connection pool exhaustion (active)
// ---------------------------------------------------------------------------
const INCIDENT_A: SeedAlert[] = [
  {
    m: 212,
    s: "checkout-api",
    t: "Deployment completed: checkout-api v2.31.4",
    sev: "info",
    src: "argocd",
    msg: "Rollout of checkout-api v2.31.4 completed on 6/6 pods. Change set: checkout transaction refactor (CHK-8841); connection handling for database-primary moved into a shared client.",
    tags: prod(CHECKOUT_RELEASE, "deploy"),
    rule: "DeployCompleted",
    deployment: "checkout-api@v2.31.4",
    status: "resolved",
    resolveAfter: 1,
  },
  {
    m: 198,
    s: "database-primary",
    t: "PostgresConnectionPoolExhausted",
    sev: "critical",
    src: "prometheus",
    msg: "database-primary connection pool at 200/200 (max_connections=200). 143 sessions idle in transaction. New connection requests queue for >900ms before failing.",
    met: ["db_pool_used_pct", 100, 90],
    tags: prod("service:database-primary"),
    rule: "ConnectionPoolExhausted",
  },
  {
    m: 197,
    s: "database-primary",
    t: "ActiveConnectionsSaturation",
    sev: "critical",
    src: "cloudwatch",
    msg: "DatabaseConnections=200 with threshold 200 on aurora-primary-us-east-1. Sustained for 3 consecutive minutes.",
    met: ["db_connections", 200, 200],
    tags: prod("service:database-primary"),
    rule: "ActiveConnectionsSaturation",
  },
  {
    m: 196,
    s: "checkout-api",
    t: "HighErrorRate",
    sev: "critical",
    src: "datadog",
    msg: "checkout-api 5xx rate 7.4% over 5m (threshold 2%). 61% of failures are 'timeout acquiring connection to database-primary' on POST /v2/checkout.",
    met: ["error_rate_pct", 7.4, 2.0],
    tags: prod(CHECKOUT_RELEASE, "endpoint:/v2/checkout"),
    rule: "HighErrorRate",
    endpoint: "/v2/checkout",
  },
  {
    m: 195,
    s: "checkout-api",
    t: "P99LatencyBreach",
    sev: "critical",
    src: "prometheus",
    msg: "p99 latency 4.12s on /v2/checkout (SLO 1.2s). 38% of requests wait on database-primary connection acquisition.",
    met: ["p99_latency_ms", 4120, 1200],
    tags: prod(CHECKOUT_RELEASE),
    rule: "P99LatencyBreach",
    endpoint: "/v2/checkout",
  },
  {
    m: 195,
    s: "checkout-api",
    t: "UpstreamTimeout payments-service",
    sev: "critical",
    src: "sentry",
    msg: "313 timeouts calling payments-service /v1/authorize in 5m (budget 20). Stack traces show the call blocked behind a database-primary connection wait.",
    met: ["timeout_count", 313, 20],
    tags: prod(CHECKOUT_RELEASE, "dependency:payments-service"),
    rule: "UpstreamTimeout",
    endpoint: "/v1/authorize",
  },
  {
    m: 194,
    s: "payments-service",
    t: "P99LatencyBreach",
    sev: "critical",
    src: "prometheus",
    msg: "p99 authorization latency 3.86s (SLO 900ms). Connection acquisition from database-primary accounts for 3.1s of the p99.",
    met: ["p99_latency_ms", 3860, 900],
    tags: prod("dependency:database-primary"),
    rule: "P99LatencyBreach",
    endpoint: "/v1/authorize",
  },
  {
    m: 194,
    s: "payments-service",
    t: "DBConnectionTimeout",
    sev: "critical",
    src: "datadog",
    msg: "88 failed connection acquisitions to database-primary in 5m. Retry budget exhausted; circuit breaker opened for new authorizations.",
    met: ["db_connection_timeouts", 88, 5],
    tags: prod("dependency:database-primary"),
    rule: "DBConnectionTimeout",
  },
  {
    m: 193,
    s: "inventory-service",
    t: "HighErrorRate",
    sev: "critical",
    src: "prometheus",
    msg: "inventory-service 5xx rate 4.9% on POST /v1/reservations (threshold 1%). Errors are 'could not obtain connection within 900ms' against database-primary.",
    met: ["error_rate_pct", 4.9, 1.0],
    tags: prod("dependency:database-primary"),
    rule: "HighErrorRate",
    endpoint: "/v1/reservations",
  },
  {
    m: 193,
    s: "inventory-service",
    t: "UpstreamTimeout database-primary",
    sev: "warning",
    src: "grafana",
    msg: "74 dependency timeouts to database-primary in 5m; reservations fall back to read-only mode but checkout still fails.",
    met: ["timeout_count", 74, 10],
    tags: prod("dependency:database-primary"),
    rule: "UpstreamTimeout",
  },
  {
    m: 192,
    s: "payments-service",
    t: "HighErrorRate",
    sev: "critical",
    src: "datadog",
    msg: "payments-service error rate 2.1% (threshold 0.5%). All failing requests are authorization attempts that never reach the gateway.",
    met: ["error_rate_pct", 2.1, 0.5],
    tags: prod("dependency:database-primary"),
    rule: "HighErrorRate",
    endpoint: "/v1/authorize",
  },
  {
    m: 191,
    s: "search-api",
    t: "SearchLatencyDegraded",
    sev: "warning",
    src: "prometheus",
    msg: "Search p99 1.9s (SLO 800ms). Facet queries are queueing behind database-primary connections; cache hit rate unchanged.",
    met: ["p99_latency_ms", 1900, 800],
    tags: prod("dependency:database-primary"),
    rule: "SearchLatencyDegraded",
    endpoint: "/v1/search",
  },
  {
    m: 191,
    s: "search-api",
    t: "DBConnectionTimeout",
    sev: "warning",
    src: "datadog",
    msg: "24 database-primary connection timeouts in 5m from search-api read replicas pinned to the primary during failover checks.",
    met: ["db_connection_timeouts", 24, 2],
    tags: prod("dependency:database-primary"),
    rule: "DBConnectionTimeout",
  },
  {
    m: 190,
    s: "database-primary",
    t: "IdleInTransactionSessions",
    sev: "warning",
    src: "prometheus",
    msg: "143 sessions in state 'idle in transaction' (threshold 25), oldest 21 minutes. application_name is dominated by checkout-api.",
    met: ["idle_in_transaction", 143, 25],
    tags: prod("service:database-primary"),
    rule: "IdleInTransactionSessions",
  },
  {
    m: 189,
    s: "checkout-api",
    t: "CheckoutEndpoint5xxSpike",
    sev: "critical",
    src: "grafana",
    msg: "POST /v2/checkout 5xx rate 11.2% on the customer-facing route (threshold 2%). Customer-visible failures across all regions.",
    met: ["http_5xx_rate_pct", 11.2, 2.0],
    tags: prod(CHECKOUT_RELEASE, "endpoint:/v2/checkout"),
    rule: "Http5xxRateHigh",
    endpoint: "/v2/checkout",
  },
  {
    m: 188,
    s: "user-service",
    t: "AuthLatencyBreach",
    sev: "warning",
    src: "prometheus",
    msg: "Session lookup p99 1.65s (SLO 600ms). Session reads share the database-primary pool with checkout writes.",
    met: ["p99_latency_ms", 1650, 600],
    tags: prod("dependency:database-primary"),
    rule: "AuthLatencyBreach",
    endpoint: "/v1/session",
  },
  {
    m: 188,
    s: "notification-worker",
    t: "QueueBacklogGrowing",
    sev: "warning",
    src: "cloudwatch",
    msg: "queue:notifications depth 18,400 (threshold 5,000). Consumers are blocked on order-confirmation writes to database-primary.",
    met: ["queue_depth", 18400, 5000],
    tags: prod("dependency:database-primary"),
    rule: "QueueBacklogGrowing",
  },
  {
    m: 187,
    s: "inventory-service",
    t: "DBConnectionTimeout",
    sev: "warning",
    src: "datadog",
    msg: "41 database-primary connection timeouts in 5m; stock reservation retries are amplifying load.",
    met: ["db_connection_timeouts", 41, 3],
    tags: prod("dependency:database-primary"),
    rule: "DBConnectionTimeout",
  },
  {
    m: 186,
    s: "user-service",
    t: "HighErrorRate",
    sev: "warning",
    src: "datadog",
    msg: "Login error rate 3.2% (threshold 1%). 70% of failures are session writes timing out against database-primary.",
    met: ["error_rate_pct", 3.2, 1.0],
    tags: prod("dependency:database-primary"),
    rule: "HighErrorRate",
    endpoint: "/v1/session",
  },
  {
    m: 185,
    s: "database-primary",
    t: "LongRunningQueries",
    sev: "warning",
    src: "prometheus",
    msg: "Average query time 2.4s (threshold 500ms). 12 queries hold connections open while waiting on row locks in checkout_orders.",
    met: ["avg_query_ms", 2400, 500],
    tags: prod("service:database-primary"),
    rule: "LongRunningQueries",
  },
  {
    m: 184,
    s: "checkout-api",
    t: "RetryStormDetected",
    sev: "warning",
    src: "grafana",
    msg: "Retry rate 940/s (baseline 100/s). Client retries against /v2/checkout are multiplying the load on database-primary.",
    met: ["retry_rate_per_s", 940, 100],
    tags: prod(CHECKOUT_RELEASE),
    rule: "RetryStormDetected",
  },
  {
    m: 183,
    s: "notification-worker",
    t: "ConsumerLag",
    sev: "warning",
    src: "cloudwatch",
    msg: "Consumer lag 22,000 messages on queue:notifications; oldest unprocessed message is 9 minutes old.",
    met: ["consumer_lag", 22000, 5000],
    tags: prod("dependency:database-primary"),
    rule: "ConsumerLag",
  },
  {
    m: 181,
    s: "payments-service",
    t: "PaymentAuthorizationFailures",
    sev: "critical",
    src: "pagerduty",
    msg: "Authorization failure rate 5.8% (threshold 1%). Customers see 'payment could not be completed' at checkout.",
    met: ["payment_auth_failure_pct", 5.8, 1.0],
    tags: prod("dependency:database-primary"),
    rule: "PaymentAuthorizationFailures",
    endpoint: "/v1/authorize",
  },
  {
    m: 179,
    s: "checkout-api",
    t: "DependencyTimeout database-primary",
    sev: "warning",
    src: "prometheus",
    msg: "122 dependency timeouts in 5m to database-primary from checkout-api connection pool; pool wait p99 is 940ms.",
    met: ["dependency_timeouts", 122, 10],
    tags: prod(CHECKOUT_RELEASE, "dependency:database-primary"),
    rule: "DependencyTimeout",
  },
  {
    m: 177,
    s: "database-primary",
    t: "ConnectionWaitTimeHigh",
    sev: "warning",
    src: "prometheus",
    msg: "connection_wait_ms p99 890ms (threshold 50ms). Pool queue length 43; checkout-api accounts for 71% of waiters.",
    met: ["connection_wait_ms", 890, 50],
    tags: prod("service:database-primary"),
    rule: "ConnectionWaitTimeHigh",
  },
  {
    m: 176,
    s: "inventory-service",
    t: "InventoryReservationFailures",
    sev: "warning",
    src: "sentry",
    msg: "Reservation failures 3.1% with error signature 'connection pool timeout' against database-primary.",
    met: ["error_rate_pct", 3.1, 1.0],
    tags: prod("dependency:database-primary"),
    rule: "InventoryReservationFailures",
  },
  {
    m: 174,
    s: "checkout-api",
    t: "CheckoutSuccessRateDrop",
    sev: "warning",
    src: "grafana",
    msg: "Checkout success rate 88% (SLO 99%). Conversion impact is customer-visible; support tickets rising.",
    met: ["checkout_success_rate_pct", 88, 99],
    tags: prod(CHECKOUT_RELEASE),
    rule: "CheckoutSuccessRateDrop",
    endpoint: "/v2/checkout",
  },
];

// ---------------------------------------------------------------------------
// Incident B — notification queue backlog (resolved)
// ---------------------------------------------------------------------------
const INCIDENT_B: SeedAlert[] = [
  {
    m: 560,
    s: "notification-worker",
    t: "Deployment completed: notification-worker v0.9.14",
    sev: "info",
    src: "argocd",
    msg: "Rollout of notification-worker v0.9.14 completed on 4/4 consumers. Change set: email retry loop refactor (MSG-611); consumer concurrency lowered from 8 to 6.",
    tags: prod("release:notification-worker@v0.9.14", "deploy"),
    rule: "DeployCompleted",
    deployment: "notification-worker@v0.9.14",
    status: "resolved",
    resolveAfter: 1,
  },
  {
    m: 552,
    s: "notification-worker",
    t: "CPUUtilizationHigh",
    sev: "critical",
    src: "cloudwatch",
    msg: "notification-worker CPU 92% on 4 consumers (threshold 85%) while queue:notifications keeps growing. Consumers are saturated, not idle.",
    met: ["cpu_utilization_pct", 92, 85],
    tags: prod("queue:notifications"),
    rule: "CPUUtilizationHigh",
  },
  {
    m: 548,
    s: "notification-worker",
    t: "QueueDepthCritical",
    sev: "critical",
    src: "cloudwatch",
    msg: "queue:notifications depth 48,200 (threshold 10,000); oldest message is 31 minutes old. Order confirmations are delayed.",
    met: ["queue_depth", 48200, 10000],
    tags: prod("queue:notifications"),
    rule: "QueueDepthCritical",
  },
  {
    m: 545,
    s: "notification-worker",
    t: "ConsumerLagCritical",
    sev: "critical",
    src: "prometheus",
    msg: "Consumer lag 51,000 messages on queue:notifications. Throughput fell from 1.8k/s to 640/s after the rollout.",
    met: ["consumer_lag", 51000, 5000],
    tags: prod("queue:notifications"),
    rule: "ConsumerLagCritical",
  },
  {
    m: 541,
    s: "notification-worker",
    t: "DLQGrowth",
    sev: "warning",
    src: "cloudwatch",
    msg: "Dead-letter queue grew to 240 messages in 10 minutes (threshold 10). Failures are email-provider 429 responses.",
    met: ["dlq_messages", 240, 10],
    tags: prod("queue:notifications"),
    rule: "DLQGrowth",
  },
  {
    m: 538,
    s: "notification-worker",
    t: "P99LatencyBreach",
    sev: "warning",
    src: "prometheus",
    msg: "Notification delivery p99 2.2s (SLO 800ms) while consumers process the queue:notifications backlog.",
    met: ["p99_latency_ms", 2200, 800],
    tags: prod("queue:notifications"),
    rule: "P99LatencyBreach",
  },
  {
    m: 535,
    s: "notification-worker",
    t: "HighErrorRate",
    sev: "critical",
    src: "datadog",
    msg: "notification-worker error rate 2.4% (threshold 1%). The email-provider retry loop is retrying 429s immediately, amplifying traffic.",
    met: ["error_rate_pct", 2.4, 1.0],
    tags: prod("queue:notifications"),
    rule: "HighErrorRate",
  },
  {
    m: 531,
    s: "notification-worker",
    t: "RetryRateSpike",
    sev: "warning",
    src: "grafana",
    msg: "Retry rate 380/s (baseline 50/s) against the email provider, driven by the new retry loop in v0.9.14.",
    met: ["retry_rate_per_s", 380, 50],
    tags: prod("queue:notifications", "release:notification-worker@v0.9.14"),
    rule: "RetryRateSpike",
  },
  {
    m: 528,
    s: "notification-worker",
    t: "MemoryPressure",
    sev: "warning",
    src: "prometheus",
    msg: "Consumer memory 88% of limit (threshold 85%); two pods restarted after OOM during backlog drain.",
    met: ["memory_utilization_pct", 88, 85],
    tags: prod("queue:notifications"),
    rule: "MemoryPressure",
  },
  {
    m: 524,
    s: "notification-worker",
    t: "QueueBacklogAge",
    sev: "warning",
    src: "cloudwatch",
    msg: "Oldest unprocessed queue:notifications message is 30 minutes old (threshold 5 minutes).",
    met: ["backlog_age_seconds", 1800, 300],
    tags: prod("queue:notifications"),
    rule: "QueueBacklogAge",
  },
  {
    m: 521,
    s: "notification-worker",
    t: "EmailProviderThrottled",
    sev: "warning",
    src: "sentry",
    msg: "Email provider returned 429 for 6% of deliveries; retry loop has no backoff, so the queue:notifications backlog accelerates.",
    met: ["error_rate_pct", 6, 2],
    tags: prod("queue:notifications"),
    rule: "EmailProviderThrottled",
  },
  {
    m: 518,
    s: "notification-worker",
    t: "QueueDepthStillClimbing",
    sev: "warning",
    src: "cloudwatch",
    msg: "queue:notifications depth 52,400 and rising 4%/min. Autoscaler has not triggered because CPU per pod is below its scale-out threshold.",
    met: ["queue_depth", 52400, 10000],
    tags: prod("queue:notifications"),
    rule: "QueueDepthStillClimbing",
  },
  {
    m: 512,
    s: "checkout-api",
    t: "OrderConfirmationDelayed",
    sev: "warning",
    src: "grafana",
    msg: "Order confirmation emails delayed by 7+ minutes due to queue:notifications backlog; checkout itself is still healthy.",
    met: ["order_confirmation_delay_s", 420, 60],
    tags: prod("queue:notifications"),
    rule: "OrderConfirmationDelayed",
  },
  {
    m: 508,
    s: "user-service",
    t: "WelcomeEmailDelayed",
    sev: "info",
    src: "grafana",
    msg: "Welcome email delivery delayed by 15 minutes; queue:notifications consumers are the bottleneck.",
    met: ["welcome_email_delay_s", 900, 120],
    tags: prod("queue:notifications"),
    rule: "WelcomeEmailDelayed",
  },
  {
    m: 502,
    s: "notification-worker",
    t: "ConsumerScalingTriggered",
    sev: "info",
    src: "kubernetes",
    msg: "HPA scaled notification-worker consumers 6→12; queue:notifications depth is trending down 6%/min.",
    tags: prod("queue:notifications", "release:notification-worker@v0.9.14"),
    rule: "ConsumerScalingTriggered",
    status: "resolved",
    resolveAfter: 1,
  },
];

// ---------------------------------------------------------------------------
// Incident C — CDN edge regression after config rollout (resolved)
// ---------------------------------------------------------------------------
const INCIDENT_C: SeedAlert[] = [
  {
    m: 846,
    s: "cdn-edge",
    t: "EdgeConfigRolloutCompleted config-v41",
    sev: "info",
    src: "argocd",
    msg: "Edge config v41 rolled out to 100% of cdn-edge PoPs. Change set: image-resize bundle upgraded to sharp 0.34 with a 128MB worker memory limit.",
    tags: prod("release:cdn-edge@config-v41", "deploy"),
    rule: "DeployCompleted",
    deployment: "cdn-edge@config-v41",
    status: "resolved",
    resolveAfter: 1,
  },
  {
    m: 840,
    s: "cdn-edge",
    t: "Edge5xxRateHigh",
    sev: "critical",
    src: "cloudwatch",
    msg: "cdn-edge 5xx rate 12.4% (threshold 1%) across us-east-1 PoPs, starting 6 minutes after config-v41.",
    met: ["http_5xx_rate_pct", 12.4, 1],
    tags: prod("release:cdn-edge@config-v41"),
    rule: "Edge5xxRateHigh",
  },
  {
    m: 838,
    s: "cdn-edge",
    t: "CacheHitRatioDrop",
    sev: "warning",
    src: "prometheus",
    msg: "Cache hit ratio 62% (baseline 92%). Failed resizes are not cached, so every request re-enters the edge worker.",
    met: ["cache_hit_ratio_pct", 62, 92],
    tags: prod("release:cdn-edge@config-v41"),
    rule: "CacheHitRatioDrop",
  },
  {
    m: 836,
    s: "cdn-edge",
    t: "EdgeWorkerOOM",
    sev: "critical",
    src: "sentry",
    msg: "18 edge worker OOM kills in 5 minutes. The image-resize bundle exceeds its 128MB limit on large product images.",
    met: ["oom_kills", 18, 0],
    tags: prod("release:cdn-edge@config-v41"),
    rule: "EdgeWorkerOOM",
  },
  {
    m: 833,
    s: "search-api",
    t: "ImageThumbnail5xx",
    sev: "warning",
    src: "datadog",
    msg: "Thumbnail endpoint /v1/images/thumb returns 502 for 4.1% of requests; upstream is cdn-edge image resize.",
    met: ["http_5xx_rate_pct", 4.1, 0.5],
    tags: prod("dependency:cdn-edge"),
    rule: "ImageThumbnail5xx",
    endpoint: "/v1/images/thumb",
  },
  {
    m: 831,
    s: "cdn-edge",
    t: "OriginLatencyHigh",
    sev: "warning",
    src: "prometheus",
    msg: "Edge origin latency p99 1.8s (threshold 400ms) because resize failures fall back to origin.",
    met: ["p99_latency_ms", 1800, 400],
    tags: prod("release:cdn-edge@config-v41"),
    rule: "OriginLatencyHigh",
  },
  {
    m: 828,
    s: "cdn-edge",
    t: "Edge5xxRateCritical",
    sev: "critical",
    src: "datadog",
    msg: "cdn-edge 5xx rate 18.9% (threshold 1%) — error budget burn accelerating across all image routes.",
    met: ["http_5xx_rate_pct", 18.9, 1],
    tags: prod("release:cdn-edge@config-v41"),
    rule: "Edge5xxRateCritical",
  },
  {
    m: 826,
    s: "checkout-api",
    t: "StaticAssetFailures",
    sev: "info",
    src: "sentry",
    msg: "Product images fail to load on the checkout page; requests to cdn-edge return 502.",
    met: ["error_rate_pct", 0.9, 0.5],
    tags: prod("dependency:cdn-edge"),
    rule: "StaticAssetFailures",
  },
  {
    m: 823,
    s: "cdn-edge",
    t: "ImageResizeFailures",
    sev: "warning",
    src: "grafana",
    msg: "Image resize success 78% (threshold 98%); failures correlate with the memory limit in config-v41.",
    met: ["error_rate_pct", 22, 2],
    tags: prod("release:cdn-edge@config-v41"),
    rule: "ImageResizeFailures",
  },
  {
    m: 820,
    s: "search-api",
    t: "SearchResultImagesMissing",
    sev: "warning",
    src: "custom-check",
    msg: "Synthetic search check reports 7.2% of result images missing, all served by cdn-edge.",
    met: ["error_rate_pct", 7.2, 1],
    tags: prod("dependency:cdn-edge"),
    rule: "SearchResultImagesMissing",
  },
  {
    m: 817,
    s: "cdn-edge",
    t: "ErrorBudgetBurn",
    sev: "warning",
    src: "prometheus",
    msg: "Error budget burn rate 14x (threshold 2x) on the cdn-edge availability SLO.",
    met: ["error_budget_burn_rate", 14, 2],
    tags: prod("release:cdn-edge@config-v41"),
    rule: "ErrorBudgetBurn",
  },
  {
    m: 812,
    s: "cdn-edge",
    t: "EdgeConfigRollbackStarted",
    sev: "info",
    src: "argocd",
    msg: "Rollback to cdn-edge config-v40 started by sre-oncall; cache purge queued for image routes.",
    tags: prod("release:cdn-edge@config-v40", "deploy"),
    rule: "EdgeConfigRollbackStarted",
    deployment: "cdn-edge@config-v40",
    status: "resolved",
    resolveAfter: 1,
  },
];

// ---------------------------------------------------------------------------
// Minor isolated alerts (real, but not correlated into an incident)
// ---------------------------------------------------------------------------
const ISOLATED: SeedAlert[] = [
  {
    m: 1380,
    s: "database-primary",
    t: "DiskUsageHigh",
    sev: "info",
    src: "cloudwatch",
    msg: "Data volume at 88% of 2TB (threshold 85%). WAL retention is elevated after the weekly import; autovacuum scheduled.",
    met: ["disk_usage_pct", 88, 85],
    tags: prod("service:database-primary"),
    rule: "DiskUsageHigh",
    resolveAfter: 42,
  },
  {
    m: 1290,
    s: "search-api",
    t: "CacheMissRateElevated",
    sev: "warning",
    src: "prometheus",
    msg: "Redis cache miss rate 38% (threshold 30%) for 8 minutes after a cache flush during deploy. Hit rate recovered without intervention.",
    met: ["cache_miss_rate_pct", 38, 30],
    tags: prod("dependency:redis-cache"),
    rule: "CacheMissRateElevated",
    resolveAfter: 9,
  },
  {
    m: 1150,
    s: "user-service",
    t: "TLSCertificateExpiring",
    sev: "info",
    src: "custom-check",
    msg: "TLS certificate for auth.internal expires in 21 days. Renewal job scheduled.",
    met: ["cert_days_remaining", 21, 14],
    tags: prod(),
    rule: "TLSCertificateExpiring",
    resolveAfter: 5,
  },
  {
    m: 1035,
    s: "inventory-service",
    t: "StockSyncLag",
    sev: "warning",
    src: "cloudwatch",
    msg: "Warehouse stock sync lag 7 minutes (threshold 5). Upstream partner API was slow; the next sync closed the gap.",
    met: ["sync_lag_seconds", 420, 300],
    tags: prod(),
    rule: "StockSyncLag",
    resolveAfter: 14,
  },
  {
    m: 960,
    s: "payments-service",
    t: "PayoutBatchDelayed",
    sev: "info",
    src: "grafana",
    msg: "Nightly payout batch started 22 minutes late; still inside the 30-minute window. No customer impact.",
    met: ["batch_delay_minutes", 22, 30],
    tags: prod(),
    rule: "PayoutBatchDelayed",
    resolveAfter: 18,
  },
  {
    m: 870,
    s: "notification-worker",
    t: "DLQMessagesRetrying",
    sev: "info",
    src: "cloudwatch",
    msg: "12 messages in the retry queue (threshold 10), all transient provider timeouts. Retries succeeded.",
    met: ["dlq_messages", 12, 10],
    tags: prod(),
    rule: "DLQMessagesRetrying",
    resolveAfter: 12,
  },
  {
    m: 744,
    s: "checkout-api",
    t: "HTTP429Spike",
    sev: "warning",
    src: "datadog",
    msg: "429 rate 3.2% from three ASNs scraping product pages. WAF rate limit engaged; legitimate traffic unaffected.",
    met: ["http_429_rate_pct", 3.2, 1],
    tags: prod("source:bot"),
    rule: "Http429RateHigh",
    resolveAfter: 16,
  },
  {
    m: 690,
    s: "user-service",
    t: "LoginSuccessRateDip",
    sev: "info",
    src: "grafana",
    msg: "Login success rate 98.2% (SLO 99%) for 6 minutes, driven by password typos during a marketing campaign.",
    met: ["login_success_rate_pct", 98.2, 99],
    tags: prod(),
    rule: "LoginSuccessRateDip",
    resolveAfter: 7,
  },
  {
    m: 610,
    s: "database-primary",
    t: "VacuumDurationHigh",
    sev: "info",
    src: "prometheus",
    msg: "Autovacuum on checkout_orders ran 44 minutes (baseline 12). No lock contention; completed successfully.",
    met: ["vacuum_minutes", 44, 60],
    tags: prod("service:database-primary"),
    rule: "VacuumDurationHigh",
    resolveAfter: 20,
  },
  {
    m: 470,
    s: "search-api",
    t: "MemoryPressure",
    sev: "warning",
    src: "prometheus",
    msg: "search-api-7d9f memory 91% of limit after a large facet query; pod restarted and memory returned to 62%.",
    met: ["memory_utilization_pct", 91, 85],
    tags: prod("pod:search-api-7d9f"),
    rule: "MemoryPressure",
    resolveAfter: 6,
  },
  {
    m: 410,
    s: "cdn-edge",
    t: "FiveOffFiveHundredBlip",
    sev: "warning",
    src: "cloudwatch",
    msg: "cdn-edge 5xx 1.4% for 4 minutes in eu-west-1 during a PoP failover. Traffic drained to us-east-1 automatically.",
    met: ["http_5xx_rate_pct", 1.4, 1],
    tags: prod("region:eu-west-1"),
    rule: "Http5xxRateHigh",
    resolveAfter: 4,
  },
  {
    m: 320,
    s: "inventory-service",
    t: "StockSyncLag",
    sev: "warning",
    src: "cloudwatch",
    msg: "Warehouse sync lag 6.3 minutes (threshold 5) while the partner API throttled us; caught up after 11 minutes.",
    met: ["sync_lag_seconds", 380, 300],
    tags: prod(),
    rule: "StockSyncLag",
    resolveAfter: 11,
  },
  {
    m: 250,
    s: "payments-service",
    t: "GatewayLatencyElevated",
    sev: "warning",
    src: "prometheus",
    msg: "Payment gateway p99 620ms (threshold 500ms) for 12 minutes; our own service latency stayed flat.",
    met: ["p99_latency_ms", 620, 500],
    tags: prod("dependency:payments-gateway"),
    rule: "GatewayLatencyElevated",
    resolveAfter: 12,
  },
  {
    m: 120,
    s: "checkout-api",
    t: "P99LatencyBlip",
    sev: "info",
    src: "prometheus",
    msg: "p99 1.35s for 3 minutes (threshold 1.2s) during a traffic burst. No errors, recovered without action.",
    met: ["p99_latency_ms", 1350, 1200],
    tags: prod(),
    rule: "P99LatencyBreach",
    resolveAfter: 3,
  },
  {
    m: 60,
    s: "database-primary",
    t: "ReplicationLagSeconds",
    sev: "warning",
    src: "cloudwatch",
    msg: "Read replica lag 12s (threshold 10s) after a bulk import. Lag is shrinking by 2s per minute.",
    met: ["replica_lag_seconds", 12, 10],
    tags: prod("service:database-primary"),
    rule: "ReplicationLagSeconds",
    status: "firing",
  },
  {
    m: 1418,
    s: "inventory-service",
    t: "WarehouseWebhookRetries",
    sev: "warning",
    src: "sentry",
    msg: "14 webhook retries after a partner 502; the next attempt succeeded and stock levels reconciled.",
    met: ["webhook_retries", 14, 5],
    tags: prod("partner:warehouse-eu"),
    rule: "WarehouseWebhookRetries",
    resolveAfter: 9,
  },
  {
    m: 1335,
    s: "user-service",
    t: "SessionStoreLatency",
    sev: "info",
    src: "prometheus",
    msg: "Session store p99 480ms (baseline 400ms) for 5 minutes during a login spike.",
    met: ["p99_latency_ms", 480, 400],
    tags: prod(),
    rule: "SessionStoreLatency",
    resolveAfter: 5,
  },
  {
    m: 1240,
    s: "checkout-api",
    t: "PaymentMethodFallback",
    sev: "info",
    src: "grafana",
    msg: "3% of authorizations fell back to the secondary card network during a provider blip; all succeeded.",
    met: ["fallback_rate_pct", 3, 5],
    tags: prod(),
    rule: "PaymentMethodFallback",
    resolveAfter: 7,
  },
  {
    m: 1115,
    s: "database-primary",
    t: "CheckpointWriteSpike",
    sev: "warning",
    src: "cloudwatch",
    msg: "Checkpoint write time 180ms (baseline 100ms) during the nightly analytics load; no query impact.",
    met: ["checkpoint_write_ms", 180, 100],
    tags: prod("service:database-primary"),
    rule: "CheckpointWriteSpike",
    resolveAfter: 18,
  },
  {
    m: 1005,
    s: "notification-worker",
    t: "ProviderRetryDepth",
    sev: "warning",
    src: "cloudwatch",
    msg: "Provider retry depth 620 (threshold 500) for 6 minutes after a regional email delay.",
    met: ["retry_depth", 620, 500],
    tags: prod(),
    rule: "ProviderRetryDepth",
    resolveAfter: 6,
  },
  {
    m: 915,
    s: "search-api",
    t: "IndexRefreshBacklog",
    sev: "warning",
    src: "prometheus",
    msg: "1,200 pending index updates (threshold 800) during the catalog import; drained in 12 minutes.",
    met: ["pending_index_updates", 1200, 800],
    tags: prod(),
    rule: "IndexRefreshBacklog",
    resolveAfter: 12,
  },
  {
    m: 805,
    s: "inventory-service",
    t: "ReservationConflictRate",
    sev: "info",
    src: "datadog",
    msg: "Reservation conflict rate 1.4% (threshold 1%) on a flash-sale SKU; retries resolved every conflict.",
    met: ["conflict_rate_pct", 1.4, 1],
    tags: prod(),
    rule: "ReservationConflictRate",
    resolveAfter: 8,
  },
  {
    m: 660,
    s: "payments-service",
    t: "RefundQueueDelay",
    sev: "warning",
    src: "grafana",
    msg: "Refund processing delayed 240s (threshold 120s) during a batch reconciliation job.",
    met: ["refund_delay_s", 240, 120],
    tags: prod(),
    rule: "RefundQueueDelay",
    resolveAfter: 14,
  },
  {
    m: 385,
    s: "cdn-edge",
    t: "RegionalLatencySpike",
    sev: "info",
    src: "cloudwatch",
    msg: "cdn-edge p99 210ms (threshold 150ms) in eu-west-1 during a PoP maintenance window.",
    met: ["p99_latency_ms", 210, 150],
    tags: prod("region:eu-west-1"),
    rule: "RegionalLatencySpike",
    resolveAfter: 10,
  },
  {
    m: 280,
    s: "user-service",
    t: "PasswordResetSpike",
    sev: "info",
    src: "grafana",
    msg: "Password reset requests 420/min (threshold 300) after a phishing campaign; no auth outage.",
    met: ["reset_requests_per_min", 420, 300],
    tags: prod(),
    rule: "PasswordResetSpike",
    resolveAfter: 22,
  },
];

// ---------------------------------------------------------------------------
// Canary / staging noise that must NOT join incidents
// ---------------------------------------------------------------------------
const CANARY: SeedAlert[] = [
  {
    m: 196,
    s: "checkout-api",
    t: "CheckoutErrorRateCanary",
    sev: "critical",
    src: "canary-check",
    msg: "Staging canary 5xx rate 4.2% (threshold 2%) on /v2/checkout; canary traffic only, production unaffected.",
    met: ["error_rate_pct", 4.2, 2],
    tags: ["env:staging", "canary", "region:us-west-2"],
    rule: "CheckoutErrorRateCanary",
    endpoint: "/v2/checkout",
    status: "suppressed",
  },
  {
    m: 192,
    s: "checkout-api",
    t: "LatencyCanaryRegression",
    sev: "warning",
    src: "canary-check",
    msg: "Staging canary p99 2.4s after the v2.32.0-rc1 build; canary-only signal used for release gating.",
    met: ["p99_latency_ms", 2400, 1200],
    tags: ["env:staging", "canary", "release:checkout-api@v2.32.0-rc1"],
    rule: "LatencyCanaryRegression",
    deployment: "checkout-api@v2.32.0-rc1",
    status: "suppressed",
  },
  {
    m: 185,
    s: "payments-service",
    t: "CanaryP99Breach",
    sev: "warning",
    src: "canary-check",
    msg: "Staging payments canary p99 1.1s (threshold 900ms) while replaying recorded production traffic.",
    met: ["p99_latency_ms", 1100, 900],
    tags: ["env:staging", "canary"],
    rule: "CanaryP99Breach",
    status: "suppressed",
  },
  {
    m: 160,
    s: "database-primary",
    t: "SyntheticProbeFailure",
    sev: "critical",
    src: "synthetic-monitor",
    msg: "Synthetic monitoring probe db-health-staging failed 3 consecutive checks. Staging database only.",
    met: ["probe_failures", 3, 2],
    tags: ["env:staging", "synthetic"],
    rule: "SyntheticProbeFailure",
    status: "suppressed",
  },
  {
    m: 152,
    s: "search-api",
    t: "SyntheticLatencyProbe",
    sev: "warning",
    src: "synthetic-monitor",
    msg: "Synthetic search probe p99 1.7s against the staging endpoint while the fixture dataset reindexed.",
    met: ["p99_latency_ms", 1700, 900],
    tags: ["env:staging", "synthetic"],
    rule: "SyntheticLatencyProbe",
    status: "suppressed",
  },
];

// ---------------------------------------------------------------------------
// Background noise (resolved, spread across the day)
// ---------------------------------------------------------------------------
type NoiseTemplate = Omit<SeedAlert, "m">;

const NOISE_TEMPLATES: NoiseTemplate[] = [
  {
    s: "checkout-api",
    t: "Elevated5xxRate",
    sev: "warning",
    src: "datadog",
    msg: "5xx rate 1.4% for 4 minutes (threshold 1%) during cache warmup after a routine pod replacement.",
    met: ["error_rate_pct", 1.4, 1],
    tags: prod(),
    rule: "HighErrorRate",
    endpoint: "/v2/checkout",
    resolveAfter: 6,
  },
  {
    s: "search-api",
    t: "CacheMissRateElevated",
    sev: "info",
    src: "prometheus",
    msg: "Redis cache miss rate 34% for 5 minutes after index refresh; hit rate recovered on its own.",
    met: ["cache_miss_rate_pct", 34, 30],
    tags: prod("dependency:redis-cache"),
    rule: "CacheMissRateElevated",
    resolveAfter: 8,
  },
  {
    s: "inventory-service",
    t: "StockSyncLag",
    sev: "warning",
    src: "cloudwatch",
    msg: "Warehouse sync lag 5.8 minutes (threshold 5); partner API retried and the queue drained.",
    met: ["sync_lag_seconds", 350, 300],
    tags: prod(),
    rule: "StockSyncLag",
    resolveAfter: 10,
  },
  {
    s: "user-service",
    t: "LoginLatencyElevated",
    sev: "info",
    src: "prometheus",
    msg: "p99 session lookup 720ms (threshold 600ms) for 6 minutes during a login burst.",
    met: ["p99_latency_ms", 720, 600],
    tags: prod(),
    rule: "AuthLatencyBreach",
    endpoint: "/v1/session",
    resolveAfter: 6,
  },
  {
    s: "notification-worker",
    t: "DLQMessagesGrowing",
    sev: "info",
    src: "cloudwatch",
    msg: "18 messages landed in the dead-letter queue (threshold 10); provider timeouts, all retried successfully.",
    met: ["dlq_messages", 18, 10],
    tags: prod(),
    rule: "DLQGrowth",
    resolveAfter: 15,
  },
  {
    s: "database-primary",
    t: "DiskUsageHigh",
    sev: "warning",
    src: "cloudwatch",
    msg: "Data volume 86% (threshold 85%) after WAL retention grew; autovacuum reclaimed space.",
    met: ["disk_usage_pct", 86, 85],
    tags: prod("service:database-primary"),
    rule: "DiskUsageHigh",
    resolveAfter: 25,
  },
  {
    s: "cdn-edge",
    t: "CacheHitRatioDip",
    sev: "info",
    src: "prometheus",
    msg: "Cache hit ratio 90% (baseline 92%) while a new image variant was being warmed across PoPs.",
    met: ["cache_hit_ratio_pct", 90, 92],
    tags: prod(),
    rule: "CacheHitRatioDrop",
    resolveAfter: 9,
  },
  {
    s: "payments-service",
    t: "GatewayLatencyElevated",
    sev: "warning",
    src: "prometheus",
    msg: "Payment gateway p99 610ms (threshold 500ms) for 8 minutes; our service latency was flat.",
    met: ["p99_latency_ms", 610, 500],
    tags: prod("dependency:payments-gateway"),
    rule: "GatewayLatencyElevated",
    resolveAfter: 8,
  },
  {
    s: "checkout-api",
    t: "PodRestarted",
    sev: "info",
    src: "kubernetes",
    msg: "One checkout-api pod restarted after a liveness probe timeout; traffic drained cleanly.",
    met: ["restart_count", 1, 0],
    tags: prod(),
    rule: "PodRestarted",
    resolveAfter: 2,
  },
  {
    s: "search-api",
    t: "IndexRefreshSlow",
    sev: "info",
    src: "prometheus",
    msg: "Search index refresh took 2.4s (baseline 900ms) during the nightly catalog import.",
    met: ["index_refresh_ms", 2400, 2000],
    tags: prod(),
    rule: "IndexRefreshSlow",
    resolveAfter: 12,
  },
  {
    s: "inventory-service",
    t: "ReservationConflictRate",
    sev: "info",
    src: "datadog",
    msg: "Reservation conflict rate 0.8% (threshold 1%) on a flash-sale SKU; no failed checkouts.",
    met: ["conflict_rate_pct", 0.8, 1],
    tags: prod(),
    rule: "ReservationConflictRate",
    resolveAfter: 6,
  },
  {
    s: "user-service",
    t: "PasswordResetDeliveryDelay",
    sev: "info",
    src: "grafana",
    msg: "Password reset emails delayed 150s (threshold 120s) during a marketing send window.",
    met: ["delivery_delay_s", 150, 120],
    tags: prod(),
    rule: "PasswordResetDeliveryDelay",
    resolveAfter: 7,
  },
  {
    s: "database-primary",
    t: "ReplicationLagSeconds",
    sev: "info",
    src: "cloudwatch",
    msg: "Read replica lag 6s (threshold 10s) after a reporting query; within normal range.",
    met: ["replica_lag_seconds", 6, 10],
    tags: prod("service:database-primary"),
    rule: "ReplicationLagSeconds",
    resolveAfter: 5,
  },
  {
    s: "checkout-api",
    t: "P99LatencyElevated",
    sev: "warning",
    src: "prometheus",
    msg: "p99 1.38s (threshold 1.2s) for 5 minutes around a traffic peak; no customer-facing errors.",
    met: ["p99_latency_ms", 1380, 1200],
    tags: prod(),
    rule: "P99LatencyBreach",
    resolveAfter: 5,
  },
  {
    s: "cdn-edge",
    t: "OriginTimeoutRate",
    sev: "info",
    src: "cloudwatch",
    msg: "12 origin timeouts in 5 minutes (threshold 20) during a PoP failover; retries succeeded.",
    met: ["timeout_count", 12, 20],
    tags: prod(),
    rule: "OriginTimeoutRate",
    resolveAfter: 4,
  },
  {
    s: "notification-worker",
    t: "RetryDepthElevated",
    sev: "warning",
    src: "cloudwatch",
    msg: "Provider retry depth 900 (threshold 500) for 6 minutes; backoff recovered the send rate.",
    met: ["retry_depth", 900, 500],
    tags: prod(),
    rule: "RetryDepthElevated",
    resolveAfter: 6,
  },
];

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const iso = (ms: number) => new Date(ms).toISOString();

export type SeedSummary = { alerts: number; incidents: number; suppressed: number };

let seeding: Promise<SeedSummary> | null = null;

/**
 * Every query helper calls `ensureSeeded()`, so one home render used to repeat
 * the same two SELECTs four times — ~8 D1 round trips before the first row of
 * real data. The check is guarded by the seed version and cleared on every
 * reseed, so a short cache is safe and removes that cold-start cost.
 */
const SEED_CHECK_TTL_MS = 30_000;
let seedCheck: { summary: SeedSummary; at: number } | null = null;

/**
 * The demo timeline is a rolling 24 hours that ends at the seed anchor. If the
 * anchor is left untouched, every seeded alert eventually falls outside the
 * "last 24h" window while the incidents (queried without a window) stay
 * visible — an active incident beside all-zero counters, an empty chart and an
 * empty feed. Re-anchoring a stale demo keeps the documented baseline intact
 * for anyone who opens the deployed site days after it was seeded.
 */
const DEMO_ANCHOR_MAX_AGE_MS = 2 * 3600_000;

/** Idempotent: seeds once per database (and per isolate), then becomes a no-op. */
export async function ensureSeeded(): Promise<SeedSummary> {
  if (seedCheck && Date.now() - seedCheck.at < SEED_CHECK_TTL_MS) return seedCheck.summary;

  await ensureSchema();
  const db = await getDb();
  const flag = await db
    .prepare("SELECT value FROM meta WHERE key = ?")
    .bind(SEED_FLAG)
    .first<{ value: string }>();
  if (flag?.value === SEED_VERSION) {
    const anchor = await db
      .prepare("SELECT value FROM meta WHERE key = 'seed_anchor'")
      .first<{ value: string }>();
    const anchorMs = anchor ? new Date(anchor.value).getTime() : 0;
    const fresh = Number.isFinite(anchorMs) && anchorMs > 0 && Date.now() - anchorMs <= DEMO_ANCHOR_MAX_AGE_MS;

    if (fresh) {
      const row = await db
        .prepare("SELECT COUNT(*) AS n FROM alerts")
        .first<{ n: number }>();
      const summary = { alerts: row?.n ?? 0, incidents: 0, suppressed: 0 };
      seedCheck = { summary, at: Date.now() };
      return summary;
    }
  }

  if (!seeding) {
    // A new seed version means the stored demo may belong to an older seed,
    // possibly with extra simulation/replay rows. Wipe first so the insert
    // ids cannot collide and the demo opens on a clean three-incident baseline.
    seeding = (async () => {
      await wipeDemoTables();
      return seedDatabase();
    })().catch((error) => {
      seeding = null;
      throw error;
    });
  }
  return seeding;
}

/**
 * Wipe demo tables and rebuild the synthetic timeline.
 *
 * `preserveReplayRun` keeps the `replay_runs` row so a replay can claim the
 * active-run lock, reset everything under it, and only then start playback.
 */
export async function reseedDatabase(options: { preserveReplayRun?: boolean } = {}): Promise<SeedSummary> {
  seedCheck = null;
  await wipeDemoTables(options);
  seeding = null;
  return seedDatabase();
}

/** Delete every demo table, optionally keeping the replay row that holds the active-run claim. */
async function wipeDemoTables(options: { preserveReplayRun?: boolean } = {}): Promise<void> {
  await ensureSchema();
  const db = await getDb();
  const tables = [
    "notifications",
    "timeline_events",
    "alert_incident_links",
    "incidents",
    "alerts",
    "on_call_shifts",
    "simulation_runs",
    "replay_runs",
    "services",
    "meta",
  ].filter((table) => !(options.preserveReplayRun && table === "replay_runs"));
  await runBatch(tables.map((table) => db.prepare(`DELETE FROM ${table}`)));
}

async function seedDatabase(): Promise<SeedSummary> {
  const db = await getDb();
  const anchor = Math.floor(Date.now() / 5000) * 5000;
  const random = mulberry32(20261124);

  // ---- services ----
  const serviceStatements = SERVICES.map((service) =>
    db
      .prepare(
        `INSERT INTO services (id, name, tier, owner_team, environment, description, dependencies, baseline_error_rate, baseline_p99_ms, baseline_saturation)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        SERVICES.indexOf(service) + 1,
        service.name,
        service.tier,
        service.owner_team,
        service.environment,
        service.description,
        JSON.stringify(service.dependencies),
        service.baseline_error_rate,
        service.baseline_p99_ms,
        service.baseline_saturation,
      ),
  );
  await runBatch(serviceStatements);

  const services: ServiceRecord[] = SERVICES.map((s, i) => ({ ...s, id: i + 1 }));
  const serviceId = (name: string) => services.find((s) => s.name === name)?.id ?? 1;

  // ---- background noise, spaced away from the scripted incidents ----
  const clusterOffsets = [...INCIDENT_A, ...INCIDENT_B, ...INCIDENT_C].map((a) => a.m);
  const noiseOffsets: number[] = [];
  let templateIndex = 0;
  for (let cursor = 1430; cursor > 35; cursor -= 27) {
    // Keep background noise out of the scripted incident windows so the
    // correlation story stays clean; everywhere else is fair game.
    if (clusterOffsets.some((offset) => Math.abs(offset - cursor) < 36)) continue;
    noiseOffsets.push(cursor);
  }

  const noise: SeedAlert[] = noiseOffsets.map((m, index) => {
    const template = NOISE_TEMPLATES[(index * 5 + templateIndex++) % NOISE_TEMPLATES.length];
    const jitter = 0.92 + random() * 0.22;
    const met = template.met
      ? ([template.met[0], Number((template.met[1] * jitter).toFixed(2)), template.met[2]] as [
          string,
          number,
          number,
        ])
      : undefined;
    return { ...template, m, met };
  });

  const allSeedAlerts = [...INCIDENT_A, ...INCIDENT_B, ...INCIDENT_C, ...ISOLATED, ...CANARY, ...noise].sort(
    (a, b) => b.m - a.m,
  );

  const firedAt = (m: number) => iso(anchor - m * 60000);
  const alertStatements = allSeedAlerts.map((alert, index) => {
    const fired = firedAt(alert.m);
    const status = alert.status ?? "resolved";
    const resolved =
      status === "resolved"
        ? iso(new Date(fired).getTime() + (alert.resolveAfter ?? 12) * 60000)
        : null;
    return db
      .prepare(
        `INSERT INTO alerts (id, title, severity, service_id, status, fired_at, resolved_at, alert_source, raw_message, metric_name, metric_value, threshold, tags, rule_name, fingerprint, endpoint, deployment, region)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        index + 1,
        alert.t,
        alert.sev,
        serviceId(alert.s),
        status,
        fired,
        resolved,
        alert.src,
        alert.msg,
        alert.met?.[0] ?? null,
        alert.met?.[1] ?? null,
        alert.met?.[2] ?? null,
        JSON.stringify(alert.tags),
        alert.rule,
        `${alert.s}:${alert.rule}:${alert.m}`,
        alert.endpoint ?? null,
        alert.deployment ?? null,
        alert.tags.find((t) => t.startsWith("region:"))?.slice(7) ?? "us-east-1",
      );
  });
  await runBatch(alertStatements);

  // ---- read back and run the correlation engine ----
  const alertRows = await db
    .prepare(
      `SELECT a.*, s.name AS service_name FROM alerts a JOIN services s ON s.id = a.service_id ORDER BY a.fired_at ASC`,
    )
    .all<Record<string, unknown>>();

  const alerts = alertRows.results.map((row) => ({
    ...(row as unknown as {
      id: number;
      title: string;
      severity: Severity;
      service_id: number;
      status: AlertStatus;
      fired_at: string;
      resolved_at: string | null;
      alert_source: string;
      raw_message: string;
      metric_name: string | null;
      metric_value: number | null;
      threshold: number | null;
      tags: string;
      rule_name: string | null;
      fingerprint: string | null;
      endpoint: string | null;
      deployment: string | null;
      region: string | null;
      service_name: string;
    }),
    tags: JSON.parse((row.tags as string) ?? "[]") as string[],
  }));

  const correlation = correlate(alerts, services);
  const clusters = correlation.clusters.slice(0, 6);

  // ---- engineers on call ----
  const shiftStatements = [
    {
      name: "Elena Petrova",
      role: "Primary on-call",
      start: -16,
      end: -4,
      team: "Core Reliability",
      contact: "@elena.pagerduty",
    },
    {
      name: "Priya Raman",
      role: "Primary on-call",
      start: -4,
      end: 8,
      team: "Core Reliability",
      contact: "@priya.pagerduty",
    },
    {
      name: "Marco Silva",
      role: "Secondary on-call",
      start: -4,
      end: 8,
      team: "Platform",
      contact: "@marco.pagerduty",
    },
    {
      name: "Jordan Lee",
      role: "Primary on-call (next)",
      start: 8,
      end: 20,
      team: "Core Reliability",
      contact: "@jordan.pagerduty",
    },
  ].map((shift) =>
    db
      .prepare(
        `INSERT INTO on_call_shifts (engineer_name, role, start_time, end_time, team, contact) VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        shift.name,
        shift.role,
        iso(anchor + shift.start * 3600000),
        iso(anchor + shift.end * 3600000),
        shift.team,
        shift.contact,
      ),
  );
  await runBatch(shiftStatements);

  // ---- incidents from correlated clusters ----
  const incidentStatements: ReturnType<typeof db.prepare>[] = [];
  const linkStatements: ReturnType<typeof db.prepare>[] = [];
  const timelineStatements: ReturnType<typeof db.prepare>[] = [];
  const notificationStatements: ReturnType<typeof db.prepare>[] = [];
  let suppressedTotal = 0;

  clusters.forEach((cluster: Cluster, index) => {
    const analysis = analyzeCluster(cluster, services);
    const incidentId = `INC-${2041 + index}`;
    const suppressed = cluster.alerts.length - 1;
    suppressedTotal += suppressed;

    const isActive = index === 0;
    const ackOffset = [6, 4, 9, 7, 5, 8][index] ?? 6;
    const resolveOffset = [null, 58, 52, 44, 39, 47][index] ?? 45;
    const startedAt = cluster.startedAt;
    const ackAt = iso(new Date(startedAt).getTime() + ackOffset * 60000);
    const resolvedAt =
      isActive || resolveOffset === null
        ? null
        : iso(new Date(startedAt).getTime() + resolveOffset * 60000);
    const status = isActive ? "acknowledged" : "resolved";

    incidentStatements.push(
      db
        .prepare(
          `INSERT INTO incidents (id, title, status, severity, started_at, resolved_at, acknowledged_at, acknowledged_by, root_cause_hypothesis, confidence_score, affected_services, recommended_action, user_impact, evidence, checklist, correlation_summary, primary_alert_id, created_by, suppressed_count)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          incidentId,
          analysis.title,
          status,
          analysis.severity,
          startedAt,
          resolvedAt,
          ackAt,
          "Priya Raman",
          analysis.hypothesis,
          analysis.confidence,
          JSON.stringify(analysis.affectedServices),
          analysis.action,
          analysis.impact,
          JSON.stringify(analysis.evidence),
          JSON.stringify(analysis.checklist),
          analysis.summary,
          analysis.primaryAlertId,
          "correlation-engine",
          suppressed,
        ),
    );

    for (const link of cluster.links) {
      linkStatements.push(
        db
          .prepare(
            `INSERT OR REPLACE INTO alert_incident_links (alert_id, incident_id, correlation_reason, similarity_score, signals)
             VALUES (?, ?, ?, ?, ?)`,
          )
          .bind(
            link.alertId,
            incidentId,
            link.reason,
            link.score,
            JSON.stringify(link.signals),
          ),
      );
    }

    const eventBase = new Date(startedAt).getTime();
    const events: { offset: number; type: string; description: string; actor: string }[] = [
      {
        offset: 0,
        type: "detected",
        description: `Correlation engine grouped ${cluster.alerts.length} alerts across ${analysis.affectedServices.length} services into ${incidentId} at ${analysis.confidence}% confidence.`,
        actor: "correlation-engine",
      },
    ];
    if (cluster.alerts.some((a) => a.family === "deploy")) {
      events.push({
        offset: 1,
        type: "deploy",
        description: `Deployment event matched to the cluster: ${cluster.alerts.find((a) => a.family === "deploy")?.deployment ?? "recent rollout"}.`,
        actor: "argocd-webhook",
      });
    }
    events.push({
      offset: 2,
      type: "notification",
      description: `Primary page delivered to Priya Raman via PagerDuty (P1). ${suppressed} duplicate pages suppressed and folded into ${incidentId}.`,
      actor: "paging-gateway",
    });
    events.push({
      offset: ackOffset,
      type: "acknowledge",
      description: `${isActive ? "Priya Raman" : "Priya Raman"} acknowledged ${incidentId} from the PagerQuieter incident view.`,
      actor: "Priya Raman",
    });

    const actionNote =
      analysis.rule === "pool-exhaustion"
        ? "Pool at 200/200 with 143 idle-in-transaction sessions. Starting rollback of checkout-api v2.31.4 and preparing a max_connections change."
        : analysis.rule === "queue-backlog"
          ? "Scaled notification-worker consumers 6→12 and paused the email-provider retry loop. Watching queue drain rate."
          : analysis.rule === "edge-regression"
            ? "Rollback to cdn-edge config-v40 in progress; purging image-route cache to clear poisoned variants."
            : "Working through the investigation checklist and comparing the newest deploy.";
    events.push({
      offset: ackOffset + 7,
      type: "note",
      description: actionNote,
      actor: "Priya Raman",
    });

    if (resolvedAt) {
      events.push({
        offset: resolveOffset as number,
        type: "resolved",
        description:
          analysis.rule === "queue-backlog"
            ? "Queue depth below 5,000 and consumer lag under 30s for two consecutive windows. Retry backoff shipped in v0.9.15."
            : analysis.rule === "edge-regression"
              ? "Edge 5xx back under 0.2% after rollback and cache purge. Error budget burn returned to baseline."
              : "Error rates and latency back within SLO for 10 minutes. Incident resolved.",
        actor: "Priya Raman",
      });
    }

    for (const event of events) {
      timelineStatements.push(
        db
          .prepare(
            `INSERT INTO timeline_events (incident_id, timestamp, event_type, description, actor) VALUES (?, ?, ?, ?, ?)`,
          )
          .bind(incidentId, iso(eventBase + event.offset * 60000), event.type, event.description, event.actor),
      );
    }
  });

  // ---- notifications for every alert ----
  const linkByAlert = new Map<number, { incidentId: string; primary: boolean }>();
  clusters.forEach((cluster, index) => {
    const incidentId = `INC-${2041 + index}`;
    cluster.links.forEach((link) => {
      linkByAlert.set(link.alertId, { incidentId, primary: link.primary });
    });
  });

  const canaryIds = new Set(
    alerts.filter((a) => (a.tags as string[]).some((t) => t === "canary" || t === "synthetic")).map((a) => a.id),
  );

  for (const alert of alerts) {
    const link = linkByAlert.get(alert.id);
    let channel = "pagerduty";
    let recipient = "Priya Raman";
    let status: "sent" | "suppressed" = "sent";
    let reason: string | null = null;

    if (link) {
      if (!link.primary) {
        status = "suppressed";
        reason = `Duplicate page folded into ${link.incidentId} — ${clusters.find((c) => c.alerts.some((a) => a.id === alert.id))?.alerts.length ?? 0} related alerts grouped into one page.`;
      }
    } else if (canaryIds.has(alert.id)) {
      status = "suppressed";
      reason = "Canary / staging signal — excluded by correlation policy.";
      channel = "slack";
      recipient = "#alerts-canary";
    } else if (alert.severity === "info") {
      status = "suppressed";
      reason = "Below paging threshold (P3/info) — logged to #alerts-feed.";
      channel = "slack";
      recipient = "#alerts-feed";
    } else if (alert.severity === "warning") {
      channel = "slack";
      recipient = "#sre-alerts";
    }

    notificationStatements.push(
      db
        .prepare(
          `INSERT INTO notifications (alert_id, incident_id, channel, recipient, sent_at, status, suppressed_reason) VALUES (?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          alert.id,
          link?.incidentId ?? null,
          channel,
          recipient,
          alert.fired_at,
          status,
          reason,
        ),
    );
  }

  await runBatch(incidentStatements);
  await runBatch(linkStatements);
  await runBatch(timelineStatements);
  await runBatch(notificationStatements);

  await runBatch([
    db.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)").bind(SEED_FLAG, SEED_VERSION),
    db.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)").bind("seed_anchor", iso(anchor)),
    db.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)").bind(
      "seed_summary",
      JSON.stringify({ alerts: alerts.length, incidents: clusters.length, suppressed: suppressedTotal }),
    ),
  ]);

  const summary = { alerts: alerts.length, incidents: clusters.length, suppressed: suppressedTotal };
  seedCheck = { summary, at: Date.now() };
  return summary;
}
