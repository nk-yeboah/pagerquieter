import Link from "next/link";
import { acknowledgeIncident } from "@/app/actions";
import { ActionForm } from "@/components/action-form";
import { AlertVolumeChart, HorizontalBars, SeverityLegend } from "@/components/charts";
import { ReplayLiveBanner } from "@/components/replay-panel";
import { AlertStatusBadge, EmptyState, Panel, PanelHead, SeverityBadge, Stat } from "@/components/ui";
import { fmtDateTime, fmtMinutes, fmtRelative, fmtTime, SEVERITY_META } from "@/lib/format";
import { getHomeData } from "@/lib/queries";
import { getReplaySnapshot } from "@/lib/replay";

const CORRELATION_STEPS = [
  {
    step: "01",
    title: "Normalize & extract",
    body: "Titles and messages are normalized; service, endpoint, release, queue and database entities are extracted.",
  },
  {
    step: "02",
    title: "Score similarity",
    body: "Nine weighted signals — shared infrastructure, dependency bridges, release tags, error signatures, timing.",
  },
  {
    step: "03",
    title: "Group at ≥50",
    body: "Alerts join a cluster only with a structural link inside a 30-minute chain. Canary noise is excluded.",
  },
  {
    step: "04",
    title: "One incident, one action",
    body: "A root-cause rule writes the hypothesis, confidence, checklist and the single recommended first response.",
  },
];

export default async function OnCallPage() {
  const [data, replay] = await Promise.all([getHomeData(), getReplaySnapshot()]);
  const { stats, anchor } = data;
  const active = data.activeIncidents[0];
  const primary = data.onCall.find((s) => s.role === "Primary on-call");
  const secondary = data.onCall.find((s) => s.role === "Secondary on-call");
  const onCallEnds = primary ? fmtRelative(primary.end_time, anchor).replace(" ago", "") : "—";
  const lastIncident = active ?? data.recentIncidents[0];
  const alertsInIncident = lastIncident?.alert_count ?? 0;
  const suppressedInIncident = lastIncident?.suppressed_count ?? 0;

  return (
    <div className="space-y-5">
      <section className="panel relative overflow-hidden">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(700px_220px_at_85%_-20%,rgba(79,224,166,0.10),transparent_70%)]" />
        <div className="relative grid gap-5 p-5 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] lg:items-center lg:p-6">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="badge border-mint/25 bg-mint/10 text-mint">on-call console</span>
              <span className="mono text-[10px] text-fog">{fmtDateTime(new Date(anchor).toISOString())}</span>
            </div>
            <h1 className="mt-3 text-[28px] leading-[1.1] font-semibold tracking-tight text-chalk lg:text-[34px]">
              Signal, not noise.
            </h1>
            <p className="mt-2.5 max-w-xl text-[13.5px] leading-relaxed text-mist">
              PagerQuieter groups related alerts into one incident using service dependencies, release tags, error
              signatures and time proximity. Each incident shows which alerts belong together, the evidence behind its
              root-cause hypothesis, and the first response to try.
            </p>

            <div className="mt-4 flex flex-wrap items-center gap-2">
              <Link href="/simulate" className="btn btn-primary gap-2 px-4 py-2.5 text-[13px]">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
                  <path d="M4 9a8 8 0 1 1 1.6 6.4M4 4v5h5" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
                Replay the 25-second database outage
              </Link>
              <Link href="/simulate" className="mono text-[10.5px] text-fog hover:text-mint">
                all scenarios →
              </Link>
            </div>
            <p className="mono mt-2 text-[10px] text-fog">
              starts from the clean baseline · 3 seeded incidents · no sign-in, no active replay
            </p>

            <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line-soft pt-3">
              <div className="flex items-center gap-2">
                <span className="flex h-7 w-7 items-center justify-center rounded-full border border-mint/25 bg-mint/10 font-mono text-[10px] text-mint">
                  {primary
                    ?.engineer_name.split(" ")
                    .map((n) => n[0])
                    .join("") ?? "PR"}
                </span>
                <div className="leading-tight">
                  <p className="text-[12px] text-chalk">{primary?.engineer_name ?? "Priya Raman"}</p>
                  <p className="text-[10px] text-fog">
                    Primary on-call · shift ends in {onCallEnds}
                  </p>
                </div>
              </div>
              {active ? (
                <Link href={`/incidents/${active.id}`} className="btn px-2.5 py-1 text-[11.5px]">
                  Open active incident
                </Link>
              ) : (
                <Link href="/alerts" className="btn px-2.5 py-1 text-[11.5px]">
                  Browse alert feed
                </Link>
              )}
            </div>
          </div>

          <div className="relative rounded-xl border border-crit/25 bg-crit/[0.05] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="mono text-[9.5px] uppercase tracking-[0.14em] text-crit/90">
                {active ? "active incident" : "most recent incident"}
              </p>
              <div className="flex items-center gap-1.5">
                {lastIncident ? <SeverityBadge severity={lastIncident.severity} /> : null}
                <span className="mono text-[9.5px] text-fog">{lastIncident?.id ?? "none"}</span>
              </div>
            </div>

            <div className="mt-4 flex items-end justify-between gap-2">
              <div>
                <p className="micro">alerts grouped</p>
                <p className="mono text-[46px] leading-none font-medium tracking-tight text-chalk">
                  {alertsInIncident}
                </p>
              </div>
              <span aria-hidden className="mb-2 text-[22px] leading-none text-fog">
                →
              </span>
              <div className="text-right">
                <p className="micro">pages sent</p>
                <p className="mono text-[46px] leading-none font-medium tracking-tight text-mint">
                  {lastIncident ? 1 : 0}
                </p>
              </div>
            </div>

            <div className="mt-3 flex h-2 overflow-hidden rounded-full bg-crit/25">
              <span className="h-full w-[4%] rounded-full bg-mint" />
            </div>
            <div className="mt-1.5 flex items-center justify-between">
              <span className="mono text-[9.5px] text-mint/80">1 primary page</span>
              <span className="mono text-[9.5px] text-crit/90">{suppressedInIncident} suppressed</span>
            </div>

            <div className="mt-4 flex items-baseline justify-between border-t border-crit/15 pt-3">
              <p className="text-[11.5px] leading-snug text-mist">
                <span className="mono text-[18px] text-chalk">{suppressedInIncident}</span> duplicate pages suppressed
              </p>
              <p className="mono text-[10px] text-fog">{lastIncident?.confidence_score ?? 0}% confidence</p>
            </div>
            <p className="mt-1 text-[10px] leading-relaxed text-fog">
              One acknowledgement covers all {alertsInIncident} correlated alerts. The rest are recorded as suppressed
              duplicates instead of separate pages.
            </p>
          </div>
        </div>
      </section>

      <ReplayLiveBanner initial={replay} />

      {active ? (
        <section className="panel relative overflow-hidden">
          <span className="absolute inset-y-0 left-0 w-[3px] bg-crit" />
          <div className="p-5 lg:p-6">
            <div className="flex flex-wrap items-center gap-2">
              <span className="flex items-center gap-1.5">
                <span className="live-dot h-2 w-2 rounded-full bg-crit" />
                <span className="micro text-crit">needs attention</span>
              </span>
              <SeverityBadge severity={active.severity} />
              <span className="badge border-warn/30 bg-warn/10 text-warn">{active.status}</span>
              <span className="mono text-[10.5px] text-fog">
                {active.id} · started {fmtRelative(active.started_at, anchor)} · {fmtTime(active.started_at)} UTC
              </span>
            </div>

            <h2 className="mt-3 max-w-4xl text-[19px] leading-snug font-semibold tracking-tight text-chalk lg:text-[22px]">
              <Link href={`/incidents/${active.id}`} className="transition-colors hover:text-mint">
                {active.title}
              </Link>
            </h2>

            <p className="mt-2 max-w-4xl text-[13px] leading-relaxed text-mist">{active.root_cause_hypothesis}</p>

            <div className="mt-3 flex flex-wrap items-center gap-1.5">
              {active.affected_services.map((service) => (
                <span
                  key={service}
                  className="mono rounded border border-line bg-void/60 px-1.5 py-0.5 text-[10.5px] text-mist"
                >
                  {service}
                </span>
              ))}
            </div>

            <p className="mono mt-3 text-[11px] text-fog">{active.correlation_summary}</p>

            <div className="mt-4 flex flex-wrap items-center gap-2">
              <Link href={`/incidents/${active.id}`} className="btn btn-primary">
                Open incident workspace
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M5 12h14m-5-6 6 6-6 6" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </Link>
              <ActionForm
                action={acknowledgeIncident}
                fields={{ incidentId: active.id }}
                label="Acknowledge once"
                pendingLabel="Acknowledging…"
                successLabel="Acknowledged"
                successMessage={`One acknowledgement covers all ${active.alert_count} alerts.`}
                fullWidth={false}
              />
              <span className="mono text-[10.5px] text-fog">
                {active.alert_count} alerts already folded into one page
              </span>
            </div>
          </div>
        </section>
      ) : (
        <Panel className="border-mint/20 bg-mint/[0.03]">
          <EmptyState
            icon="check"
            title="No active incidents"
            description="Every correlated incident is resolved. Alerts keep flowing into the feed — the engine is watching for a new group."
            action={
              <div className="flex flex-wrap justify-center gap-2">
                <Link href="/simulate" className="btn btn-primary">
                  Run a simulation
                </Link>
                <Link href="/alerts" className="btn">
                  Browse the alert feed
                </Link>
              </div>
            }
          />
        </Panel>
      )}

      <Panel>
        <PanelHead
          title="How correlation works"
          subtitle="Four deterministic steps from a burst of alerts to one incident page"
          action={
            <Link href="/how-it-works" className="mono text-[10.5px] text-fog hover:text-mint">
              full method →
            </Link>
          }
        />
        <div className="grid gap-0 divide-y divide-line-soft sm:grid-cols-2 sm:divide-x xl:grid-cols-4 xl:divide-y-0">
          {CORRELATION_STEPS.map((item) => (
            <div key={item.step} className="px-4 py-3.5">
              <p className="mono text-[10px] text-mint">{item.step}</p>
              <p className="mt-1 text-[12.5px] font-medium text-chalk">{item.title}</p>
              <p className="mt-1 text-[11px] leading-relaxed text-fog">{item.body}</p>
            </div>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-line-soft px-4 py-2.5">
          <p className="text-[10.5px] text-fog">
            Correlation is deterministic: the same alerts always produce the same incident and the same explanation.
          </p>
          <span className="mono ml-auto text-[10px] text-mint">{stats.pagesPrevented24h} pages prevented in 24h</span>
        </div>
      </Panel>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <Stat
          label="Alerts · 24h"
          value={stats.alerts24h}
          hint={`${stats.firingAlerts} still firing · ${stats.criticalAlerts} critical`}
        />
        <Stat
          label="Pages prevented · 24h"
          value={stats.pagesPrevented24h}
          tone="mint"
          hint={`${stats.pagesSent24h} pages actually sent`}
        />
        <Stat
          label="Mean time to acknowledge"
          value={fmtMinutes(stats.mttaMinutes)}
          hint="Across acknowledged incidents"
        />
        <Stat
          label="Mean time to resolve"
          value={fmtMinutes(stats.mttrMinutes)}
          hint="Across resolved incidents"
        />
        <Stat
          label="Duplicate page share"
          value={`${stats.noiseScore}`}
          tone={stats.noiseScore >= 70 ? "mint" : "warn"}
          hint={`${stats.noiseScore}% of would-be pages were duplicates`}
        />
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)]">
        <Panel>
          <PanelHead
            title="Alert volume · last 24 hours"
            subtitle="Every alert the engine saw, stacked by severity"
            action={<SeverityLegend />}
          />
          <div className="px-3 pt-3 pb-2">
            <AlertVolumeChart data={data.hourly} />
          </div>
          <div className="grid grid-cols-3 divide-x divide-line-soft border-t border-line-soft">
            {(["critical", "warning", "info"] as const).map((severity) => {
              const count = data.hourly.reduce((sum, bucket) => sum + bucket[severity], 0);
              return (
                <div key={severity} className="px-4 py-2.5">
                  <p className="micro flex items-center gap-1.5">
                    <span className={`h-1.5 w-1.5 rounded-full ${SEVERITY_META[severity].dot}`} />
                    {severity}
                  </p>
                  <p className="mono mt-0.5 text-[15px] text-chalk">{count}</p>
                </div>
              );
            })}
          </div>
        </Panel>

        <Panel>
          <PanelHead
            title="On call this shift"
            subtitle="Seeded rotation · Core Reliability + Platform"
            action={
              <Link href="/alerts" className="mono text-[10.5px] text-fog hover:text-mint">
                view feed →
              </Link>
            }
          />
          <div className="divide-y divide-line-soft">
            {data.onCall.map((shift) => (
              <div key={shift.id} className="flex items-center gap-3 px-4 py-3">
                <span className="flex h-8 w-8 items-center justify-center rounded-full border border-line bg-raise font-mono text-[10.5px] text-mist">
                  {shift.engineer_name
                    .split(" ")
                    .map((n) => n[0])
                    .join("")}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-[12.5px] text-chalk">{shift.engineer_name}</p>
                  <p className="text-[10.5px] text-fog">
                    {shift.role} · {shift.team}
                  </p>
                </div>
                <span className="mono text-[10px] text-fog">
                  {fmtTime(shift.start_time)}–{fmtTime(shift.end_time)}
                </span>
              </div>
            ))}
            {secondary ? (
              <div className="px-4 py-2.5 text-[10.5px] text-fog">
                Escalation after 5 min without acknowledgement → {secondary.contact}
              </div>
            ) : null}
          </div>
        </Panel>
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)]">
        <Panel>
          <PanelHead
            title="Latest alerts"
            subtitle="Raw feed — correlated alerts point at their incident"
            action={
              <Link href="/alerts" className="mono text-[10.5px] text-fog hover:text-mint">
                all alerts →
              </Link>
            }
          />
          <div className="divide-y divide-line-soft">
            {data.recentAlerts.map((alert) => (
              <div key={alert.id} className="row-hover flex items-start gap-3 px-4 py-2.5">
                <span className="mono w-14 shrink-0 pt-0.5 text-[11px] text-fog">{fmtTime(alert.fired_at)}</span>
                <span className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${SEVERITY_META[alert.severity].dot}`} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[12.5px] text-mist">
                    <span className="text-chalk">{alert.title}</span>
                    <span className="text-fog"> · {alert.service_name}</span>
                  </p>
                  <p className="truncate text-[10.5px] text-fog">
                    {alert.alert_source}
                    {alert.incident_id ? ` · grouped into ${alert.incident_id}` : " · isolated"}
                  </p>
                </div>
                <AlertStatusBadge status={alert.status} />
              </div>
            ))}
          </div>
        </Panel>

        <div className="space-y-4">
          <Panel>
            <PanelHead title="Noisiest services · 24h" subtitle="Alerts per service before grouping" />
            <div className="px-4 py-4">
              <HorizontalBars
                items={data.topServices.map((service) => ({
                  label: service.name,
                  value: service.alerts,
                }))}
              />
            </div>
          </Panel>

          <Panel>
            <PanelHead title="Recently resolved" subtitle="Grouped incidents that closed" />
            {data.recentIncidents.length === 0 ? (
              <p className="px-4 py-6 text-[12px] text-fog">No resolved incidents yet.</p>
            ) : (
              <div className="divide-y divide-line-soft">
                {data.recentIncidents.slice(0, 3).map((incident) => (
                  <Link key={incident.id} href={`/incidents/${incident.id}`} className="row-hover block px-4 py-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="mono text-[10.5px] text-fog">{incident.id}</span>
                      <span className="mono text-[10px] text-ok">resolved</span>
                    </div>
                    <p className="mt-0.5 truncate text-[12px] text-mist">{incident.title}</p>
                    <p className="text-[10px] text-fog">
                      {incident.alert_count} alerts · {incident.suppressed_count} pages suppressed ·{" "}
                      {fmtMinutes(
                        incident.resolved_at
                          ? (new Date(incident.resolved_at).getTime() - new Date(incident.started_at).getTime()) /
                              60000
                          : null,
                      )}
                    </p>
                  </Link>
                ))}
              </div>
            )}
          </Panel>
        </div>
      </div>
    </div>
  );
}
