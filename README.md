# PagerQuieter

**An on-call console for alert-fatigue reduction: it correlates related alerts into one incident, explains the evidence behind a root-cause hypothesis, and recommends one first response instead of 27 separate pages.**

### ▶ [Open the live demo](https://pagerquieter-s2tbpe-preview.freebuff.site)  
### ⭐ [View the source on GitHub](https://github.com/nk-yeboah/pagerquieter)

No sign-in. The demo seeds itself with a synthetic 24-hour timeline and can be reset at any time from `/simulate`.

---

## Project overview

### The problem

One shared dependency fails and every service that depends on it pages independently. The on-call engineer acknowledges the same outage repeatedly, triages symptoms that look unrelated, and starts the real investigation late. The pages are not wrong — they are redundant.

### The approach

PagerQuieter scores every alert for a shared cause, groups credible clusters into one incident with one page, and shows the weighted evidence, a rule-based root-cause hypothesis and one recommended first response for that incident.

Everything is deterministic: the same alerts always produce the same cluster and the same explanation.

### Core features

- **Weighted, explainable correlation.** Nine additive signals (shared infrastructure, dependency bridges, release tags, error signatures, timing, metric direction, rollout windows) produce a 0–100 similarity score that is rendered on every alert row. Timing alone can never group alerts.
- **Rule-based root-cause hypotheses.** Six ordered rules (pool exhaustion, queue backlog, cache degradation, edge regression, service-local failure, latency-only) write a hypothesis, confidence score, impact statement, first action and investigation checklist that cite the actual clustered metric values.
- **One incident workspace.** Correlated alert table with per-row reason and signal weights, evidence chain, timeline, checklist, and acknowledge / resolve / suppress / notes / link / unlink actions.
- **Deterministic replay of a recorded outage.** A recorded 14-minute database outage is played back in about 25 seconds; alerts arrive one at a time with their similarity score and signals, and each decision appears as it is made. The replay survives a refresh and is concurrency-safe: simultaneous clicks join the active run instead of creating a second incident.
- **Simulation console.** Run a database outage, bad deploy, cache failure, queue backlog or false-positive storm and watch the engine create — or deliberately refuse to create — an incident.
- **Analytics and suppression accounting.** Alerts over time, pages prevented, duplicate rate, highest-volume services, and alert rules. Every number is derived from stored rows, not from estimates.
- **Responsive, accessible UI.** Server-rendered pages, keyboard focus states, `aria-live` progress regions, labelled charts and no client-side data fetching.

---

## Architecture

```text
┌──────────────────────────────────────────────────────────────────────────┐
│ Browser                                                                  │
│  server-rendered pages · inline SVG charts · replay/action client islands│
└──────────────────────────────┬───────────────────────────────────────────┘
                               │ Next.js App Router (RSC + server actions)
┌──────────────────────────────▼───────────────────────────────────────────┐
│ Next.js 16 on Cloudflare Workers (OpenNext adapter)                      │
│                                                                          │
│  app/            routes, server actions, API seed endpoint               │
│  lib/queries.ts  read model for every page                               │
│  lib/replay.ts   replay state machine (claim → step CAS → complete)      │
│  lib/correlation.ts   normalize → extract entities → score → cluster     │
│  lib/rootcause.ts     rule → hypothesis, confidence, action, checklist   │
│  lib/seed.ts     deterministic 24-hour synthetic timeline                │
└──────────────────────────────┬───────────────────────────────────────────┘
                               │ DB binding (same schema local and deployed)
┌──────────────────────────────▼───────────────────────────────────────────┐
│ Cloudflare D1 (SQLite) — 9 tables                                        │
│  services · alerts · incidents · alert_incident_links · timeline_events  │
│  notifications · on_call_shifts · simulation_runs · replay_runs          │
└──────────────────────────────────────────────────────────────────────────┘
```

No external API is called at runtime: correlation, root-cause analysis, replay and analytics all run locally against the same D1 schema used in development.

---

## Correlation signals and weights

Scores are additive and clamped to 100. An alert joins a cluster at **≥ 50** *and* must share a structural signal (infrastructure, dependency path, release tag, service or error signature).

| Signal | Weight | Example |
| --- | ---: | --- |
| Shared infrastructure component | +34 | Both alerts name `database-primary` in metric, message or service |
| Dependency bridge | +28 | `checkout-api` depends on `database-primary`, which is already degraded in the cluster |
| Shared release tag | +22 | `release:checkout-api@v2.31.4` appears on both alerts |
| Same service | +16 | Two `checkout-api` alerts firing in the same window |
| Error-signature similarity | +16 | Both alerts normalize to the `db_connection` or `timeout` family |
| Time proximity | +6 to +12 | ≤ 5 min = 12, ≤ 12 min = 9, ≤ 30 min = 6 |
| Rollout window | +12 | Fired within 25 minutes of a deploy on a service in the dependency path |
| Metric direction | +8 | Rising latency alongside rising error rate or saturation |
| Endpoint / source / region | +2 to +4 | Weak tie-breakers; never enough to group on their own |

Clusters chain within 30 minutes. Canary, staging and synthetic alerts are excluded from clustering and surfaced as suppressed with the reason recorded. Clusters of three or more alerts become incidents.

---

## Root-cause approach

Each incident runs through ordered rules in `lib/rootcause.ts`; the first rule whose evidence is present in the cluster wins. The rule writes:

1. a hypothesis naming the suspected component and the trigger,
2. a confidence score (base 52, + up to 20 for affected services, + 8 for a matching release, + 4 for a tight window, + 4–14 for rule-specific evidence, capped at 96%),
3. an impact statement and the first recommended action,
4. a checklist and evidence rows that reference the actual metric values from the clustered alerts.

| Rule | Fires when | First response |
| --- | --- | --- |
| Pool exhaustion | Pool/connection alerts on `database-primary` plus two or more dependent services | Roll back the suspect release, raise `max_connections`, kill idle-in-transaction sessions |
| Queue backlog | Queue depth or consumer lag plus CPU saturation on the consumer | Scale consumers, pause the retry loop, drain before re-enabling retries |
| Cache degradation | Redis hit-ratio collapse affecting two or more read paths | Check memory/eviction policy, warm hot keys, protect the database from cold-cache load |
| Edge regression | CDN 5xx spike plus cache-hit drop plus an edge config rollout | Roll back the edge config, purge image cache, keep resize on origin |
| Service-local failure | One service with 5xx or latency alerts and healthy dependencies | Inspect the newest deploy, logs and config; roll back if the signature is new |
| Latency only | p99 growth with no matching error-rate increase | Trace the slowest dependency and shed or cache that call |

Confidence never reaches 100: correlation is evidence, not proof, and a human owns the decision.

---

## Screenshots

All captures are taken in a 1440 px desktop browser, starting from the clean seeded baseline (123 alerts, 3 incidents, 53 correlated alerts, 50 pages prevented, INC-2041 active).

### Home dashboard

![Home dashboard: active incident, grouped-alert counters and replay call to action](docs/screenshots/home-dashboard.png)

### Incident root cause

![Incident workspace: hypothesis, confidence breakdown, evidence chain and per-alert signal weights](docs/screenshots/incident-root-cause.png)

### Replay: live correlation feed

![Replay feed: each alert arrives with its similarity score and the signals behind it](docs/screenshots/replay-feed.png)

### Analytics

![Analytics: pages prevented, duplicate alert rate, highest-volume services and alert rules](docs/screenshots/analytics.png)

### Incident replay

![Replay of the database outage: eight alerts correlated into one incident](docs/screenshots/replay-demo.gif)

A recorded 14-minute database outage is replayed as eight alerts. The replay itself runs for 25 seconds; this GIF was captured headlessly at 1440 px and retimed to about 20 seconds for presentation (the headless run takes longer than the nominal duration). The alert sequence, similarity scores, cluster decisions and final result are unchanged.

Eight alerts from five services arrive one at a time. The first two are held below the threshold, the third opens INC-2044, and the rest join it: *“8 alerts correlated into 1 incident. 7 duplicate pages suppressed.”*

---

## Metrics (seeded baseline)

| Metric | Value | How it is computed |
| --- | ---: | --- |
| Alerts | **123 at seed time** | Alerts in the rolling 24-hour window |
| Incidents | **3** | Clusters of ≥ 3 alerts promoted by the engine |
| Alerts correlated | **53** | Alerts linked to an incident via `alert_incident_links` |
| Pages prevented | **50** | Linked alerts − one primary page per incident |
| Duplicate notifications suppressed | **50** | `notifications` rows with an incident id and `status = 'suppressed'` |
| Duplicate page share | **78%** | Suppressed duplicates ÷ all would-be pages |
| Mean time to acknowledge / resolve | **6m / 55m** | Across acknowledged and resolved incidents |
| Replay run | **8 alerts → 1 incident, 7 suppressed** | One recorded outage played back end-to-end |

Pages prevented and duplicate notifications suppressed are the same 50 events counted from two sides: 53 linked alerts minus 3 primary pages, each recorded as a suppressed notification row. The two figures are not additive.

The baseline is also the deployed state: 0 replay runs, 0 simulation runs, INC-2041 (`pool exhaustion`) active. After a replay the totals become 131 alerts, 3 seeded incidents plus INC-2044, and 57 suppressed duplicate pages.

---

## Limitations

- **Synthetic data.** The 24-hour timeline is generated locally. Numbers are plausible but invented; nothing here demonstrates real-world accuracy.
- **Rule-based reasoning.** Correlation and root-cause hypotheses come from explicit weights and ordered rules. No machine-learning model or LLM is used, and the system cannot read logs, diffs, traces or runbooks.
- **No live integrations.** No Prometheus, Datadog, PagerDuty or Opsgenie connection, and no API keys at runtime.
- **Small service graph.** 8 services and 3 seeded incidents demonstrate the method, not production coverage.
- **Similarity is not causality.** Confidence expresses evidence strength for a hypothesis; an operator still decides.
- **Single shared demo database.** All visitors see the same seeded data; the reset control rebuilds it.

## Future work

- **OpenTelemetry ingestion** — replace the seeder with OTLP traces, metrics and logs so correlation can use spans and exemplars.
- **PagerDuty / Opsgenie sync** — bidirectional paging so suppressions and acknowledgements apply to the real provider.
- **Bounded LLM assistance (not implemented)** — draft postmortems and runbooks from the stored evidence bundle, always human-reviewed.
- **Learned baselines** — per-service anomaly detection for slow burns that never cross a static threshold.
- **Operator feedback** — learn from manual links and unlinks to tune signal weights per service.
- **Alert-rule hygiene** — recommend threshold changes and retirement for rules that only produce duplicates.

---

## For recruiters

PagerQuieter is a portfolio build of an alert-correlation console. The parts worth reading are the scoring and clustering rules in `lib/correlation.ts`, the ordered root-cause rules in `lib/rootcause.ts`, the replay state machine in `lib/replay.ts` (a D1 claim lock plus compare-and-set steps, resumable after a refresh), and the server-rendered Next.js UI over a 9-table SQLite schema.

All telemetry is synthetic and generated locally; no production monitoring, paging provider or model is connected.

| What it shows | Where |
| --- | --- |
| Product thinking and UI craft | `/` and `/incidents/INC-2041` |
| Data modeling | `lib/schema.ts`, `lib/seed.ts` — 9 related tables |
| Algorithmic reasoning | `lib/correlation.ts` (weighted scoring, clustering) |
| Domain rules and explainability | `lib/rootcause.ts` (hypothesis, confidence, action, checklist) |
| Reliability engineering | `lib/replay.ts` (D1 claim lock, compare-and-set steps, resumable playback) |
| Full-stack delivery | Next.js 16 server actions + Cloudflare D1, deployed with OpenNext on Freebuff Sites |

A 60-second tour: open `/`, read the four counters at the top, then follow **Open incident workspace** for the hypothesis and evidence, then run the replay from `/simulate`.

---

## Run locally

```bash
npm install
npm run dev            # http://localhost:3000
```

The database seeds itself on the first request and is anchored to that moment, so relative timestamps read “minutes ago”. Local D1 data lives in `.wrangler/state`.

```bash
npm run seed           # POST /api/seed, re-anchors the demo window (dev server must be running)
npm run typecheck
npm run build
```

`POST /api/seed?reset=1` rebuilds the timeline and clears replay and simulation state; the **Reset demo data** button on `/simulate` uses the same path.

### Stack

- Next.js 16 App Router + TypeScript; server components for reads, server actions for mutations
- Tailwind CSS v4, hand-rolled SVG charts (no chart dependency)
- Cloudflare D1 (SQLite) through the `DB` binding — the same schema locally and deployed
- Freebuff Sites hosting with the OpenNext adapter

### Project structure

```text
app/              routes, server actions, /api/seed
components/       UI primitives, charts, navigation, replay panel, walkthrough, simulation runner
lib/              correlation, root-cause rules, replay state machine, queries, seed, schema
scripts/seed.mjs  re-anchor the local D1 demo window
docs/screenshots/ README assets captured from the live demo
```

### Data model

| Table | Purpose |
| --- | --- |
| `services` | 8 services with tier, owner team, dependencies and baseline metrics |
| `alerts` | ~123 alerts over 24h: title, severity, service, status, timestamps, source, message, metric, threshold, tags |
| `incidents` | Correlated groups with hypothesis, confidence, evidence, impact, action, checklist |
| `alert_incident_links` | Alert ↔ incident with correlation reason, similarity score and weighted signals |
| `timeline_events` | detected / deploy / notification / acknowledge / note / resolved audit trail |
| `on_call_shifts` | Rotation for the current demo day |
| `notifications` | One row per alert: channel, recipient, sent vs suppressed, suppression reason |
| `simulation_runs` | History of interactive scenarios |
| `replay_runs` | Replay progress plus the active-run claim that makes concurrent starts safe |

---

## Notes

- All times are displayed in UTC; the seed anchors to the time of first run and reseeds when the anchor is more than two hours old, so a long-idle demo never shows empty counters.
- The deployed demo is a preview environment backed by a single managed D1 database.
- No secrets, API keys or environment files are required or stored in this repository.

## License

MIT — see [LICENSE](LICENSE).
MIT — see [LICENSE](LICENSE).
