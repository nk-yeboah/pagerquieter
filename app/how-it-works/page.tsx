import type { Metadata } from "next";
import Link from "next/link";
import { Panel, PanelHead } from "@/components/ui";
import { fmtMinutes } from "@/lib/format";
import { getAnalytics, getGeoSummary, getHomeData } from "@/lib/queries";

const SIGNALS = [
  {
    signal: "Shared infrastructure component",
    weight: "34",
    example: "Both alerts name database-primary in metric, message or service.",
  },
  {
    signal: "Dependency bridge",
    weight: "28",
    example: "checkout-api depends on database-primary, which is already degraded in the cluster.",
  },
  {
    signal: "Shared release tag",
    weight: "22",
    example: "release:checkout-api@v2.31.4 appears on both alerts.",
  },
  {
    signal: "Same service",
    weight: "16",
    example: "Two checkout-api alerts firing within the window.",
  },
  {
    signal: "Error-signature similarity",
    weight: "16",
    example: "Both alerts normalize to the db_connection or timeout family.",
  },
  {
    signal: "Time proximity",
    weight: "6–12",
    example: "≤5 min apart scores 12, ≤12 min scores 9, ≤30 min scores 6.",
  },
  {
    signal: "Rollout window",
    weight: "12",
    example: "Fired within 25 minutes of a deploy on a service in the dependency path.",
  },
  {
    signal: "Metric direction",
    weight: "8",
    example: "Rising latency alongside rising error rate or saturation.",
  },
  {
    signal: "Endpoint / source / region",
    weight: "2–4",
    example: "Weak tie-breakers; never enough to group on their own.",
  },
];

const RULES = [
  {
    name: "Pool exhaustion",
    trigger: "Pool / connection alerts on database-primary + two or more dependent services",
    action: "Roll back the suspect release, raise max_connections, kill idle-in-transaction sessions",
  },
  {
    name: "Queue backlog",
    trigger: "Queue depth or consumer lag plus CPU saturation on the consumer",
    action: "Scale consumers, pause the retry loop, drain the backlog before re-enabling retries",
  },
  {
    name: "Cache degradation",
    trigger: "redis-cache hit-ratio collapse affecting two or more read paths",
    action: "Check memory/eviction policy, warm hot keys, protect the database from cold-cache load",
  },
  {
    name: "Edge regression",
    trigger: "cdn-edge 5xx spike plus cache-hit drop plus an edge config rollout",
    action: "Roll back the edge config, purge image cache, keep resize on origin",
  },
  {
    name: "Service-local failure",
    trigger: "One service with 5xx or latency alerts and healthy dependencies",
    action: "Inspect the newest deploy, logs and service config; roll back if the signature is new",
  },
  {
    name: "Latency only",
    trigger: "p99 growth with no matching error-rate increase",
    action: "Trace the slowest dependency and shed or cache that call",
  },
];

const NAV = [
  ["overview", "#overview"],
  ["problem", "#problem"],
  ["architecture", "#architecture"],
  ["signals", "#signals"],
  ["rules", "#rules"],
  ["evaluation", "#evaluation"],
  ["demo script", "#demo-script"],
  ["demo", "#demo"],
  ["limits", "#limits"],
  ["artifacts", "#artifacts"],
];

export const metadata: Metadata = {
  title: "How it works",
  description:
    "The PagerQuieter method, architecture, data model, correlation weights, evaluation metrics, limitations and roadmap.",
};

const ARTIFACTS = [
  {
    label: "GitHub repository",
    body: "Source, deterministic seed and this README live in one repository. Link is a placeholder in this portfolio build.",
    href: null,
    note: "repository link — placeholder",
  },
  {
    label: "Architecture",
    body: "Next.js 16 App Router with server components for reads, server actions for mutations, and Cloudflare D1 for storage.",
    href: "#architecture",
    note: "4 layers · no external calls",
  },
  {
    label: "Data model",
    body: "9 tables: services, alerts, incidents, links, timeline, shifts, notifications, simulation runs and replay runs.",
    href: "#architecture",
    note: "alert ↔ incident links stay auditable",
  },
  {
    label: "Correlation approach",
    body: "Normalize → extract entities → nine weighted signals → cluster at ≥50 with a structural link → rule-based root-cause hypothesis.",
    href: "#signals",
    note: "deterministic · explainable",
  },
  {
    label: "Evaluation metrics",
    body: "Pages prevented, duplicate rate, correlation coverage, MTTA/MTTR and duplicate page share over the seeded window.",
    href: "#evaluation",
    note: "computed from stored rows, not estimates",
  },
  {
    label: "Known limitations",
    body: "Synthetic data, rule-based reasoning, 8 services, no live paging integrations, and similarity is not causality.",
    href: "#limits",
    note: "no production accuracy claimed",
  },
  {
    label: "Future roadmap",
    body: "OTLP ingestion, PagerDuty/Opsgenie sync, LLM-assisted runbooks, learned baselines, operator feedback and rule hygiene.",
    href: "#limits",
    note: "in rough priority order",
  },
];

export default async function HowItWorksPage() {
  const [summary, analytics, home] = await Promise.all([getGeoSummary(), getAnalytics(), getHomeData()]);
  const grouped = analytics.totals.alerts - analytics.totals.alertsWithoutCorrelation;
  const coverage = analytics.totals.alerts
    ? Math.round((grouped / analytics.totals.alerts) * 100)
    : 0;

  return (
    <div className="space-y-5">
      <header className="panel relative overflow-hidden p-5 lg:p-7">
        <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-mint/40 to-transparent" />
        <p className="micro">project overview · method, not magic</p>
        <h1 className="mt-2 max-w-3xl text-[26px] leading-tight font-semibold tracking-tight text-chalk lg:text-[34px]">
          The pager is not the problem. The 27 alerts behind it are.
        </h1>
        <p className="mt-3 max-w-3xl text-[13.5px] leading-relaxed text-mist">
          A single database bottleneck triggers a connection-pool alert, then four services page independently
          about the same outage, then a queue backs up and pages again. The on-call engineer acknowledges six
          pages, reads the same graph six times, and starts triage four minutes late. PagerQuieter treats those
          alerts as one event with one explanation and one action.
        </p>
        <div className="mt-5 grid gap-3 sm:grid-cols-3">
          <div className="rounded-lg border border-line bg-void/40 px-3 py-2.5">
            <p className="micro">in the last 24 hours</p>
            <p className="mono mt-1 text-[20px] text-chalk">{analytics.totals.alerts} alerts</p>
            <p className="text-[10.5px] text-fog">{summary.total} seeded across the demo timeline</p>
          </div>
          <div className="rounded-lg border border-line bg-void/40 px-3 py-2.5">
            <p className="micro">grouped into</p>
            <p className="mono mt-1 text-[20px] text-mint">{analytics.totals.incidents} incidents</p>
            <p className="text-[10.5px] text-fog">each with one primary page</p>
          </div>
          <div className="rounded-lg border border-line bg-void/40 px-3 py-2.5">
            <p className="micro">duplicate pages suppressed</p>
            <p className="mono mt-1 text-[20px] text-mint">{analytics.totals.pagesPrevented}</p>
            <p className="text-[10.5px] text-fog">backed by one notification row each</p>
          </div>
        </div>
      </header>

      <div className="flex flex-wrap gap-1.5">
        {NAV.map(([label, href]) => (
          <a
            key={href}
            href={href}
            className="mono rounded-full border border-line bg-panel px-2.5 py-1 text-[10.5px] text-fog transition-colors hover:border-mint/30 hover:text-mint"
          >
            {label}
          </a>
        ))}
      </div>

      <Panel id="overview">
        <PanelHead title="Project overview" subtitle="What PagerQuieter is, in one screen" />
        <div className="grid gap-4 px-4 py-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
          <div className="space-y-3">
            <p className="text-[13px] leading-relaxed text-mist">
              <span className="text-chalk">Problem.</span> When one shared dependency fails, every service that
              depends on it pages independently, so the on-call engineer acknowledges the same outage six times and
              starts triage minutes late.
            </p>
            <p className="text-[13px] leading-relaxed text-mist">
              <span className="text-chalk">Solution.</span> PagerQuieter scores alerts for a shared cause, groups
              credible clusters into one incident with one page, and shows the weighted evidence, a root-cause
              hypothesis and one recommended first response.
            </p>
            <p className="text-[12.5px] leading-relaxed text-fog">
              The demo runs on a deterministic, locally seeded 24-hour timeline. Every recommendation references the
              specific alerts and metric values that produced it.
            </p>
            <a
              href="https://pagerquieter-s2tbpe-preview.freebuff.site"
              rel="noreferrer"
              className="mono inline-flex items-center gap-1.5 rounded border border-mint/25 bg-mint/[0.06] px-2.5 py-1.5 text-[10.5px] text-mint transition-colors hover:border-mint/50 hover:bg-mint/10"
            >
              <span className="h-1.5 w-1.5 rounded-full bg-mint" aria-hidden />
              live demo · pagerquieter-s2tbpe-preview.freebuff.site ↗
            </a>
          </div>
          <div className="rounded-lg border border-line bg-void/40 p-3">
            <p className="micro">what it is not</p>
            <ul className="mt-1.5 space-y-1 text-[11px] leading-relaxed text-fog">
              <li>· Not a real monitoring or paging system.</li>
              <li>· Not an LLM — reasoning is weighted rules.</li>
              <li>· Not a claim of production accuracy.</li>
            </ul>
            <p className="mt-2 border-t border-line-soft pt-2 text-[10.5px] leading-relaxed text-fog">
              Built as a portfolio demo to make alert correlation and root-cause reasoning inspectable.
            </p>
          </div>
        </div>
      </Panel>

      <Panel id="recruiters" className="border-mint/20 bg-mint/[0.03]">
        <PanelHead title="For recruiters" subtitle="What this project demonstrates, and what it deliberately is not" />
        <div className="grid gap-4 px-4 py-4 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] lg:items-center">
          <p className="text-[13.5px] leading-relaxed text-mist">
            This project demonstrates full-stack development, data modeling, explainable rule-based correlation,
            incident workflow design, responsive UI, and product thinking. It uses synthetic observability data and
            does not connect to production monitoring systems.
          </p>
          <div className="flex flex-wrap gap-1.5">
            {[
              "Next.js 16 + TypeScript",
              "D1 data model",
              "Weighted correlation",
              "Rule-based RCA",
              "Incident workflow",
              "Accessible UI",
            ].map((tag) => (
              <span
                key={tag}
                className="mono rounded-full border border-line bg-void/50 px-2 py-0.5 text-[9.5px] text-fog"
              >
                {tag}
              </span>
            ))}
          </div>
        </div>
      </Panel>

      <div className="grid gap-4 lg:grid-cols-2" id="problem">
        <Panel>
          <PanelHead title="Problem" subtitle="Alert fatigue on a shared-dependency platform" />
          <div className="space-y-3 px-4 py-4">
            <p className="text-[12.5px] leading-relaxed text-mist">
              When a shared dependency degrades, every service that depends on it pages on its own symptoms.
              The volume hides the cause, inflates acknowledgement time and burns the on-call engineer&apos;s
              attention on duplicate reading instead of recovery.
            </p>
            <ul className="space-y-2">
              {[
                "A database pool exhausts and pages from six services within minutes.",
                "Each page repeats the same graph with a different service name.",
                "Duplicate pages reset acknowledgement timers and delay the first real action.",
                "Rule hygiene never gets attention while the page volume stays high.",
              ].map((item) => (
                <li key={item} className="flex gap-2 text-[11.5px] leading-relaxed text-fog">
                  <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-crit" />
                  {item}
                </li>
              ))}
            </ul>
          </div>
        </Panel>

        <Panel>
          <PanelHead title="Solution" subtitle="Group first, explain second, page once" />
          <div className="space-y-3 px-4 py-4">
            <p className="text-[12.5px] leading-relaxed text-mist">
              PagerQuieter scores pairwise similarity between alerts, promotes only credible groups, and routes a
              single page per incident. The incident workspace explains why each alert belongs, what the likely
              cause is, and what to do first.
            </p>
            <ul className="space-y-2">
              {[
                "27 correlated alerts become one incident with one primary page.",
                "26 duplicate pages are suppressed and recorded with a reason.",
                "Confidence is broken down into visible, weighted signals.",
                "Every incident prescribes a first response and a checklist.",
              ].map((item) => (
                <li key={item} className="flex gap-2 text-[11.5px] leading-relaxed text-mist">
                  <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-mint" />
                  {item}
                </li>
              ))}
            </ul>
          </div>
        </Panel>
      </div>

      <Panel id="architecture">
        <PanelHead
          title="Architecture"
          subtitle="Next.js App Router · server components · server actions · D1 (SQLite)"
        />
        <div className="px-4 py-4">
          <div className="grid gap-2 lg:grid-cols-[1fr_auto_1fr_auto_1fr_auto_1fr] lg:items-stretch">
            {[
              {
                title: "Browser",
                body: "Server-rendered pages, inline SVG charts, client runners for live progress and action states.",
                meta: "next/server components",
              },
              {
                title: "Server layer",
                body: "Server actions for every mutation; query layer reads alerts, incidents, links and notifications.",
                meta: "app/actions.ts · lib/queries.ts",
              },
              {
                title: "Correlation + RCA",
                body: "Normalize → extract entities → weighted scoring → clustering → rule-based root-cause hypothesis.",
                meta: "lib/correlation.ts · lib/rootcause.ts",
              },
              {
                title: "Storage",
                body: "D1 (SQLite) with 9 tables. Deterministic seed runs on first request.",
                meta: "DB binding · lib/seed.ts",
              },
            ].map((layer, index) => (
              <div key={layer.title} className="contents">
                <div className="rounded-lg border border-line bg-void/40 p-3">
                  <p className="mono text-[10px] text-mint">{String(index + 1).padStart(2, "0")}</p>
                  <p className="mt-1 text-[12px] font-medium text-chalk">{layer.title}</p>
                  <p className="mt-1 text-[10.5px] leading-relaxed text-fog">{layer.body}</p>
                  <p className="mono mt-1.5 text-[9px] text-fog">{layer.meta}</p>
                </div>
                {index < 3 ? (
                  <div className="flex items-center justify-center py-1 text-fog lg:py-0" aria-hidden>
                    <span className="lg:hidden">↓</span>
                    <span className="hidden lg:block">→</span>
                  </div>
                ) : null}
              </div>
            ))}
          </div>

          <div className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
            {[
              ["Seed", "Deterministic 24h timeline, anchored to first run; reseed from the simulation console."],
              ["Simulation", "Writes a burst of alerts, then runs the same engine and creates a real incident."],
              ["Explainability", "Signal weights, confidence breakdown and evidence rows are stored and rendered."],
              ["No external calls", "No AI API, no monitoring API, no credentials at runtime."],
            ].map(([title, body]) => (
              <div key={title} className="rounded-md border border-line-soft bg-void/30 px-2.5 py-2">
                <p className="micro">{title}</p>
                <p className="mt-1 text-[10.5px] leading-relaxed text-fog">{body}</p>
              </div>
            ))}
          </div>
        </div>
      </Panel>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        <Panel id="signals">
          <PanelHead
            title="Correlation signals & weights"
            subtitle="Scores are additive, clamped to 100, and shown on every alert row"
          />
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-left">
              <thead>
                <tr className="border-b border-line-soft">
                  {["signal", "weight", "example"].map((header) => (
                    <th key={header} scope="col" className="micro px-4 py-2 font-normal">
                      {header}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {SIGNALS.map((signal) => (
                  <tr key={signal.signal} className="border-b border-line-soft last:border-0">
                    <td className="px-4 py-2 text-[11.5px] text-chalk">{signal.signal}</td>
                    <td className="mono px-4 py-2 text-[11px] text-mint">+{signal.weight}</td>
                    <td className="px-4 py-2 text-[11px] leading-snug text-fog">{signal.example}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="border-t border-line-soft px-4 py-3">
            <p className="text-[11px] leading-relaxed text-fog">
              Timing alone can never group alerts: without a structural signal the score is capped at 40 and the
              alert stays isolated. Alerts with canary, staging or synthetic tags are excluded from clustering
              entirely and recorded in the feed as suppressed, with a reason.
            </p>
          </div>
        </Panel>

        <div className="space-y-4">
          <Panel>
            <PanelHead title="Page math" subtitle="How “pages prevented” is counted" />
            <div className="space-y-3 px-4 py-4">
              <div className="rounded-lg border border-line bg-void/50 p-3 font-mono text-[11px] leading-relaxed text-mist">
                alerts_linked_to_incident
                <br />
                <span className="text-fog">−</span> 1 primary page
                <br />
                <span className="text-mint">= duplicate pages prevented</span>
              </div>
              <p className="text-[11.5px] leading-relaxed text-fog">
                Every alert writes exactly one notification row. Grouped alerts that are not the primary page are
                marked <span className="mono text-[10.5px] text-mist">suppressed</span> with the incident id, so
                the metric is auditable rather than a rounding of alert counts. Info-level alerts are suppressed
                below the paging threshold and never count as prevented duplicates.
              </p>
              <div className="rounded-lg border border-mint/20 bg-mint/[0.05] p-3">
                <p className="micro text-mint/80">example from the live seed</p>
                <p className="mt-1 text-[11.5px] leading-relaxed text-mist">
                  INC-2041 links 27 alerts from 7 services and 7 sources. One page reaches the phone; 26 are
                  suppressed with a visible correlation reason.
                </p>
              </div>
            </div>
          </Panel>

          <Panel>
            <PanelHead title="Confidence scoring" subtitle="Why the number is what it is" />
            <ul className="space-y-2 px-4 py-3.5 text-[11.5px] leading-relaxed text-mist">
              <li>Base confidence starts at 52 for a credible multi-alert cluster.</li>
              <li>Each additional affected service adds up to 4 points (capped at +20).</li>
              <li>A shared release tag adds 8 points.</li>
              <li>A tight time window (≤15 minutes) adds 4 points.</li>
              <li>Rule-specific evidence adds 4–14 points; the result caps at 96%.</li>
              <li>Confidence never reaches 100 — correlation is evidence, not proof.</li>
            </ul>
          </Panel>
        </div>
      </div>

      <Panel id="rules">
        <PanelHead
          title="Root-cause rules"
                        subtitle="Each rule writes its own hypothesis, action and checklist from the cluster's metric values"
        />
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-left">
            <thead>
              <tr className="border-b border-line-soft">
                {["rule", "fires when", "recommended first response"].map((header) => (
                  <th key={header} scope="col" className="micro px-4 py-2 font-normal">
                    {header}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {RULES.map((rule) => (
                <tr key={rule.name} className="border-b border-line-soft last:border-0">
                  <td className="px-4 py-2.5 align-top text-[11.5px] font-medium text-chalk">{rule.name}</td>
                  <td className="px-4 py-2.5 align-top text-[11px] leading-snug text-fog">{rule.trigger}</td>
                  <td className="px-4 py-2.5 align-top text-[11px] leading-snug text-mist">{rule.action}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>

      <Panel id="evaluation">
        <PanelHead
          title="Evaluation metrics"
          subtitle="Values from the seeded window, and exactly how each one is computed"
        />
        <div className="grid gap-3 px-4 py-4 sm:grid-cols-2 xl:grid-cols-4">
          {[
            {
              label: "Pages prevented",
              value: analytics.totals.pagesPrevented,
              definition: "Suppressed notifications with an incident id.",
            },
            {
              label: "Pages sent",
              value: analytics.totals.pagesSent,
              definition: "One primary page per incident plus isolated warnings.",
            },
            {
              label: "Duplicate alert rate",
              value: `${analytics.totals.duplicateRate}%`,
              definition: "Suppressed duplicates ÷ alerts in the window.",
            },
            {
              label: "Alerts per incident",
              value: analytics.totals.avgGroupSize,
              definition: "Linked alerts ÷ incidents created.",
            },
            {
              label: "Correlation coverage",
              value: `${coverage}%`,
              definition: `${grouped} grouped, ${analytics.totals.alertsWithoutCorrelation} isolated.`,
            },
            {
              label: "Mean time to acknowledge",
              value: fmtMinutes(home.stats.mttaMinutes),
              definition: "Incident start → acknowledged_at, averaged.",
            },
            {
              label: "Mean time to resolve",
              value: fmtMinutes(home.stats.mttrMinutes),
              definition: "Incident start → resolved_at, averaged.",
            },
            {
              label: "Duplicate page share",
              value: `${home.stats.noiseScore}`,
              definition: "Suppressed pages ÷ total would-be pages.",
            },
          ].map((metric) => (
            <div key={metric.label} className="rounded-lg border border-line bg-void/40 p-3">
              <p className="micro">{metric.label}</p>
              <p className="mono mt-1 text-[22px] leading-none text-chalk">{metric.value}</p>
              <p className="mt-1.5 text-[10px] leading-relaxed text-fog">{metric.definition}</p>
            </div>
          ))}
        </div>
        <p className="border-t border-line-soft px-4 py-2.5 text-[10.5px] leading-relaxed text-fog">
          These are metrics over synthetic data. They demonstrate that the pipeline can account for its own
          decisions — not that the engine is accurate on a real production platform.
        </p>
      </Panel>

      <Panel id="demo-script">
        <PanelHead
          title="45-second guided demo"
          subtitle="Open the live demo, run the replay, narrate these four beats"
          action={
            <Link href="/simulate" className="mono text-[10.5px] text-mint hover:text-mint/80">
              run the replay →
            </Link>
          }
        />
        <ol className="divide-y divide-line-soft">
          {[
            {
              time: "0:00–0:05",
              title: "What problem it solves",
              body: "Start on the on-call home. This screen is one incident instead of 27 pages: 27 alerts grouped, 26 duplicate pages suppressed, and the whole outage explained in one place.",
            },
            {
              time: "0:05–0:15",
              title: "How to run the replay",
              body: "Choose “Replay the 25-second database outage”. The demo resets to three seeded incidents, then replays a recorded 14-minute outage. It is safe to click twice — the second click joins the active run instead of starting another.",
            },
            {
              time: "0:15–0:35",
              title: "What to watch for",
              body: "Each alert arrives with a 0–100 similarity score and the signals behind it: shared infrastructure +34, dependency bridge +28, error signature +16. The first two are held below threshold; the third crosses it and opens INC-2044. The remaining alerts join one by one.",
            },
            {
              time: "0:35–0:45",
              title: "What the result means",
              body: "Eight alerts became one incident with one primary page and seven suppressed duplicates. Open INC-2044: the hypothesis, confidence and recommended action each trace back to stored alerts and metric values.",
            },
          ].map((beat, index) => (
            <li key={beat.time} className="grid gap-2 px-4 py-3 sm:grid-cols-[104px_minmax(0,1fr)] sm:gap-4">
              <div className="flex items-center gap-2 sm:block">
                <p className="mono text-[10px] text-mint">{beat.time}</p>
                <p className="mono text-[9px] text-fog sm:mt-0.5">beat {index + 1}/4</p>
              </div>
              <div>
                <h3 className="text-[12.5px] font-medium text-chalk">{beat.title}</h3>
                <p className="mt-0.5 text-[11.5px] leading-relaxed text-fog">{beat.body}</p>
              </div>
            </li>
          ))}
        </ol>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-line-soft px-4 py-2.5">
          <p className="text-[10.5px] text-fog">
            Press <span className="mono text-mist">Skip replay</span> to jump straight to the summary if time is tight.
          </p>
          <Link href="/simulate" className="btn btn-primary ml-auto px-3 py-1.5 text-[11.5px]">
            Run the database-outage replay
          </Link>
        </div>
      </Panel>

      <Panel id="demo">
        <PanelHead title="Two-minute portfolio walkthrough" subtitle="The path that tells the whole story" />
        <div className="grid gap-3 px-4 py-4 md:grid-cols-2 xl:grid-cols-4">
          {[
            {
              step: "Open the on-call home",
              body: "One active incident, 27 grouped alerts, 26 suppressed pages, MTTA and duplicate page share — on one screen.",
              href: "/",
              cta: "On-call home",
            },
            {
              step: "Read the incident workspace",
              body: "Hypothesis, confidence breakdown, evidence chain, per-alert reasons, action and checklist above the fold.",
              href: "/incidents/INC-2041",
              cta: "INC-2041",
            },
            {
              step: "Simulate a bad deployment",
              body: "The engine creates a new incident from 7 fresh alerts and links to it. Try the false-positive storm next: zero incidents.",
              href: "/simulate",
              cta: "Simulation console",
            },
            {
              step: "Check the suppression trend",
              body: "Pages prevented over time, duplicate rate and the rules that fire most — the evidence for tuning or retiring an alert.",
              href: "/analytics",
              cta: "Analytics",
            },
          ].map((item) => (
            <div key={item.step} className="rounded-lg border border-line bg-void/40 p-3">
              <h3 className="text-[12px] font-medium text-chalk">{item.step}</h3>
              <p className="mt-1 text-[11px] leading-relaxed text-fog">{item.body}</p>
              <Link href={item.href} className="mono mt-2 inline-block text-[10.5px] text-mint hover:text-mint/80">
                {item.cta} →
              </Link>
            </div>
          ))}
        </div>
      </Panel>

      <div className="grid gap-4 xl:grid-cols-2" id="limits">
        <Panel>
          <PanelHead title="Limitations" subtitle="What this demo deliberately is not" />
          <ul className="space-y-2.5 px-4 py-4 text-[11.5px] leading-relaxed text-mist">
            <li>
              <span className="text-chalk">Synthetic data.</span> The 24-hour timeline is seeded locally. Numbers
              are plausible but invented; nothing here proves real-world accuracy.
            </li>
            <li>
              <span className="text-chalk">Rule-based reasoning.</span> Correlation and root-cause hypotheses come
              from explicit weights and ordered rules. There is no machine-learning model and no LLM, and the app
              cannot read logs, diffs or runbooks.
            </li>
            <li>
              <span className="text-chalk">No live integrations.</span> There is no Prometheus, Datadog,
              PagerDuty or Opsgenie connection, and no API keys are required.
            </li>
            <li>
              <span className="text-chalk">Small service graph.</span> 8 services and 3 seeded incidents is enough
              to demonstrate the method, not to estimate production coverage.
            </li>
            <li>
              <span className="text-chalk">Similarity is not causality.</span> The confidence score expresses
              evidence strength for a hypothesis; a human still owns the decision.
            </li>
          </ul>
        </Panel>

        <Panel>
          <PanelHead title="Future work" subtitle="Where this would go with real telemetry" />
          <ul className="space-y-2.5 px-4 py-4">
            {[
              ["OpenTelemetry ingestion", "Replace the seeder with OTLP traces, metrics and logs so correlation can use spans and exemplars."],
              ["PagerDuty / Opsgenie integration", "Bidirectional sync so suppressions and acknowledgements apply to the real paging provider."],
              ["LLM-assisted runbooks (not implemented)", "Draft the postmortem and runbook from the evidence bundle, always human-reviewed before it is published."],
              ["Anomaly detection", "Learn per-service baselines to catch slow burns that never cross a static threshold."],
              ["Feedback loop", "Learn from operator unlinks and manual links to tune signal weights per service."],
              ["Alert-rule hygiene", "Recommend threshold changes and retirements for rules that only ever produce duplicates."],
            ].map(([title, body]) => (
              <li key={title} className="flex gap-2.5">
                <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-mint" />
                <span className="text-[11.5px] leading-relaxed text-mist">
                  <span className="text-chalk">{title}.</span> {body}
                </span>
              </li>
            ))}
          </ul>
        </Panel>
      </div>

      <Panel id="artifacts">
        <PanelHead
          title="Project artifacts"
          subtitle="The evidence bundle behind the demo — source, model, method and limits"
        />
        <div className="grid gap-2 px-4 py-4 sm:grid-cols-2 xl:grid-cols-4">
          {ARTIFACTS.map((artifact) => {
            const inner = (
              <>
                <p className="flex items-center justify-between gap-2 text-[12px] font-medium text-chalk">
                  {artifact.label}
                  <span className="mono text-[10px] text-mint" aria-hidden>
                    {artifact.href ? "→" : "·"}
                  </span>
                </p>
                <p className="mt-1 text-[10.5px] leading-relaxed text-fog">{artifact.body}</p>
                <p className="mono mt-2 text-[9.5px] leading-relaxed text-fog">{artifact.note}</p>
              </>
            );
            return artifact.href ? (
              <a
                key={artifact.label}
                href={artifact.href}
                className="rounded-lg border border-line bg-void/40 px-3 py-2.5 transition-colors hover:border-mint/30 hover:bg-raise/60"
              >
                {inner}
              </a>
            ) : (
              <div
                key={artifact.label}
                className="rounded-lg border border-dashed border-line bg-void/30 px-3 py-2.5"
              >
                {inner}
              </div>
            );
          })}
        </div>
      </Panel>

      <Panel>
        <PanelHead title="Implementation notes" subtitle="Built to be read and rerun" />
        <div className="grid gap-4 px-4 py-4 md:grid-cols-3">
          <div>
            <p className="micro mb-1">stack</p>
            <p className="text-[11.5px] leading-relaxed text-mist">
              Next.js 16 App Router with TypeScript and Tailwind, server components for every data view, server
              actions for mutations, Cloudflare D1 (SQLite) for storage, deployed on Freebuff Sites via the
              OpenNext adapter.
            </p>
          </div>
          <div>
            <p className="micro mb-1">data</p>
            <p className="text-[11.5px] leading-relaxed text-mist">
              {summary.total} alerts, 8 services, 3 major incidents and background alert traffic are generated
              deterministically on first run. The seed re-anchors to “now” on reset.
            </p>
          </div>
          <div>
            <p className="micro mb-1">no external calls</p>
            <p className="text-[11.5px] leading-relaxed text-mist">
              No AI API, no monitoring API, no secret keys. The simulation console writes to the same tables the
              correlation engine reads.
            </p>
          </div>
        </div>
      </Panel>
    </div>
  );
}
