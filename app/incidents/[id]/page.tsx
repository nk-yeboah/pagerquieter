import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import {
  acknowledgeIncident,
  addTimelineNote,
  resolveIncident,
  suppressDuplicates,
  unlinkAlert,
} from "@/app/actions";
import { ActionForm } from "@/components/action-form";
import { DependencyChain } from "@/components/dependency-chain";
import { ReplayPanel } from "@/components/replay-panel";
import {
  AlertStatusBadge,
  ConfidenceMeter,
  IncidentStatusBadge,
  KeyValue,
  Panel,
  PanelHead,
  SeverityBadge,
} from "@/components/ui";
import { fmtDateTime, fmtMetric, fmtMinutes, fmtRelative, fmtTime, SEVERITY_META } from "@/lib/format";
import { confidenceBreakdown, incidentChain } from "@/lib/insights";
import { getAnchor, getIncident } from "@/lib/queries";
import { getReplaySnapshot } from "@/lib/replay";

const EVENT_ICON: Record<string, string> = {
  detected: "◎",
  deploy: "⤓",
  notification: "✉",
  acknowledge: "✓",
  note: "✎",
  link: "⛓",
  unlink: "⊘",
  suppress: "⇥",
  resolved: "●",
};

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const data = await getIncident(id).catch(() => null);
  if (!data) return { title: "Incident not found" };
  return {
    title: `${data.incident.id} — ${data.incident.title}`,
    description: `${data.alerts.length} correlated alerts, one primary page. ${data.incident.root_cause_hypothesis}`.slice(
      0,
      200,
    ),
  };
}

export default async function IncidentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [data, anchor, replay] = await Promise.all([getIncident(id), getAnchor(), getReplaySnapshot()]);
  if (!data) notFound();

  const { incident, alerts, timeline } = data;
  const duplicates = Math.max(0, alerts.length - 1);
  const reduction = alerts.length > 1 ? Math.round((duplicates / alerts.length) * 100) : 0;
  const durationMinutes = incident.resolved_at
    ? (new Date(incident.resolved_at).getTime() - new Date(incident.started_at).getTime()) / 60000
    : (anchor - new Date(incident.started_at).getTime()) / 60000;

  const serviceBreakdown = [...new Set(alerts.map((a) => a.service_name))].map((name) => ({
    name,
    alerts: alerts.filter((a) => a.service_name === name).length,
  }));

  const sources = [...new Set(alerts.map((a) => a.alert_source))];
  const { rows: confidenceRows, total: confidenceTotal } = confidenceBreakdown(incident, alerts);
  const chain = incidentChain(incident, alerts);

  return (
    <div className="space-y-5">
      <nav className="flex items-center gap-1.5 text-[11px] text-fog">
        <Link href="/" className="hover:text-mist">
          On-call
        </Link>
        <span>/</span>
        <span className="text-mist">{incident.id}</span>
      </nav>

      <header className="panel relative overflow-hidden p-5 lg:p-6">
        <span
          className={`absolute inset-y-0 left-0 w-[3px] ${
            incident.severity === "critical" ? "bg-crit" : incident.severity === "warning" ? "bg-warn" : "bg-info"
          }`}
        />
        <div className="flex flex-wrap items-center gap-2">
          <SeverityBadge severity={incident.severity} />
          <IncidentStatusBadge status={incident.status} />
          <span className="mono text-[10.5px] text-fog">{incident.id}</span>
          <span className="text-fog">·</span>
          <span className="mono text-[10.5px] text-fog">
            {fmtDateTime(incident.started_at)} · {fmtMinutes(durationMinutes)}{" "}
            {incident.resolved_at ? "to resolution" : "open"}
          </span>
        </div>

        <h1 className="type-display mt-2.5 max-w-4xl text-[24px] lg:text-[29px]">{incident.title}</h1>

        <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1fr)_250px]">
          <div className="min-w-0">
            <p className="micro">root-cause hypothesis</p>
            <p className="mt-2 max-w-3xl text-[15px] leading-relaxed text-chalk">
              {incident.root_cause_hypothesis}
            </p>

            <div className="mt-4">
              <p className="micro">affected services</p>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {serviceBreakdown.map((service) => (
                  <span key={service.name} className="chip text-[10.5px]">
                    {service.name}
                    <span className="text-fog">×{service.alerts}</span>
                  </span>
                ))}
              </div>
            </div>

            <p className="mono mt-3 text-[10.5px] leading-relaxed text-fog">
              {alerts.length} alerts · {sources.length} monitoring sources · evidence collected{" "}
              {fmtRelative(incident.started_at, anchor).replace(" ago", "")} ago
            </p>
          </div>

          <div className="flex flex-col gap-3 rounded-[var(--radius-control)] border border-mint/30 bg-mint/[0.06] p-3.5">
            <div>
              <div className="flex items-center justify-between gap-3 lg:block">
                <div>
                  <p className="micro text-mint">confidence</p>
                  <p className="mono mt-1 text-[22px] leading-none text-chalk lg:mt-0">{confidenceTotal}%</p>
                </div>
                <div className="mt-0 lg:mt-1.5">
                  <ConfidenceMeter score={confidenceTotal} hideValue />
                </div>
              </div>
              <a
                href="#confidence-breakdown"
                className="mono mt-1.5 hidden text-[10px] text-mint/90 hover:text-mint lg:inline-block"
              >
                see the signal breakdown ↓
              </a>
            </div>

            <div className="border-t border-mint/15 pt-2.5">
              <p className="micro">page impact</p>
              <div className="mt-1 flex items-end justify-between gap-2">
                <p className="mono text-[11px] text-mist">
                  <span className="text-[22px] leading-none text-chalk">{alerts.length}</span> alerts
                </p>
                <span className="text-fog" aria-hidden>
                  →
                </span>
                <p className="mono text-[11px] text-mist">
                  <span className="text-[22px] leading-none text-mint">1</span> page
                </p>
              </div>
              <p className="mono mt-1 text-[10px] text-mint/90">{duplicates} duplicates suppressed</p>
            </div>
          </div>
        </div>

        <div className="mt-4 rounded-[var(--radius-control)] border border-mint/30 bg-mint/[0.07] px-4 py-3.5">
          <div className="flex items-center gap-2">
            <span
              aria-hidden
              className="flex h-5 w-5 items-center justify-center rounded-[4px] border border-mint/40 bg-mint/15 font-mono text-[10px] text-mint"
            >
              1
            </span>
            <p className="micro text-mint">recommended first response</p>
          </div>
          <p className="mt-2 text-[14px] leading-relaxed text-chalk">{incident.recommended_action}</p>
        </div>

        <div className="mt-3 grid gap-2 sm:grid-cols-3">
          <div className="rounded-[var(--radius-control)] border border-crit/30 bg-crit/[0.06] px-3 py-2.5">
            <p className="micro text-crit">before PagerQuieter</p>
            <p className="metric mt-1.5 text-[22px] text-crit">{alerts.length} pages</p>
            <p className="mt-1 text-[10px] leading-snug text-fog">one page per alert before grouping</p>
            <div aria-hidden className="mt-2 h-1.5 overflow-hidden rounded-full bg-crit/20">
              <span className="block h-full w-full rounded-full bg-crit/70" />
            </div>
          </div>
          <div className="rounded-[var(--radius-control)] border border-mint/30 bg-mint/[0.06] px-3 py-2.5">
            <p className="micro text-mint">with PagerQuieter</p>
            <p className="metric mt-1.5 text-[22px] text-mint">1 incident page</p>
            <p className="mt-1 text-[10px] leading-snug text-fog">{duplicates} suppressed duplicates</p>
            <div aria-hidden className="mt-2 h-1.5 overflow-hidden rounded-full bg-line-soft">
              <span
                className="block h-full rounded-full bg-mint"
                style={{ width: `${Math.max(4, Math.round(100 / Math.max(1, alerts.length)))}%` }}
              />
            </div>
          </div>
          <div className="rounded-[var(--radius-control)] border border-line bg-inset px-3 py-2.5">
            <p className="micro">page reduction</p>
            <p className="metric mt-1.5 text-[22px] text-chalk">{reduction}%</p>
            <p className="mt-1 text-[10px] leading-snug text-fog">fewer pages for the same incident</p>
            <div aria-hidden className="mt-2 h-1.5 overflow-hidden rounded-full bg-line-soft">
              <span className="block h-full rounded-full bg-chalk/50" style={{ width: `${reduction}%` }} />
            </div>
          </div>
        </div>
      </header>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_336px]">
        <div className="min-w-0 space-y-4">
          <Panel>
            <PanelHead
              title="Evidence chain"
              subtitle="How the suspected cause propagates into user-visible impact"
              action={<span className="micro">derived from the correlated alerts</span>}
            />
            <div className="px-4 py-4">
              <DependencyChain chain={chain} />

              <p className="micro mt-4 mb-1.5">primary evidence · strongest alerts</p>
              <ul className="space-y-1.5">
                {incident.evidence.map((item) => (
                  <li
                    key={item.alertId}
                    className="well flex flex-col gap-x-2 gap-y-0.5 px-2.5 py-2 sm:flex-row sm:flex-wrap sm:items-baseline"
                  >
                    <a href={`#alert-${item.alertId}`} className="mono text-[10.5px] text-info hover:text-chalk">
                      #{item.alertId}
                    </a>
                    <span className="mono text-[10.5px] text-mist">{item.service}</span>
                    <span className="text-[11.5px] text-mist">{item.title}</span>
                    <span className="mono text-[10px] text-fog sm:ml-auto">
                      {item.detail} · {fmtTime(item.firedAt)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          </Panel>

          <Panel id="confidence-breakdown">
            <PanelHead
              title="Confidence breakdown"
              subtitle="Every point is accounted for — no hidden model score"
              action={<span className="mono text-[11px] text-mint">{confidenceTotal}%</span>}
            />
            <div className="divide-y divide-line-soft">
              {confidenceRows.map((row) => (
                <div
                  key={row.label}
                  className="grid gap-1 px-4 py-2.5 sm:grid-cols-[180px_56px_minmax(0,1fr)] sm:items-start sm:gap-3"
                >
                  <p className="text-[12px] font-medium text-chalk">{row.label}</p>
                  <p
                    className={`mono text-[12px] ${
                      row.kind === "base" ? "text-mist" : row.points > 0 ? "text-mint" : "text-fog"
                    }`}
                  >
                    +{row.points}
                  </p>
                  <p className="text-[11px] leading-relaxed text-fog">{row.evidence}</p>
                </div>
              ))}
              <div className="flex items-center justify-between bg-inset px-4 py-2.5">
                <span className="text-[12px] font-medium text-chalk">Final confidence</span>
                <span className="mono text-[14px] text-mint">{confidenceTotal}%</span>
              </div>
            </div>
            <p className="border-t border-line-soft px-4 py-2.5 text-[10.5px] leading-relaxed text-fog">
              Base 52 + 4 per additional service (cap +20) + 8 for a shared release + 4 for a ≤15-minute window +
              rule-specific evidence, capped at 96. This is a weighted evidence score, not a probability that the
              hypothesis is right. The same evidence always produces the same score.
            </p>
          </Panel>

          <Panel>
            <PanelHead
              title={`Supporting alerts · ${alerts.length}`}
              subtitle="Every correlated alert, with the signal weights that grouped it — expand for the raw payload"
              action={<span className="mono text-[10px] text-fog">similarity 0–100</span>}
            />
            <div className="divide-y divide-line-soft">
              {alerts.map((alert) => (
                <details key={alert.id} id={`alert-${alert.id}`} className="group scroll-mt-24">
                  <summary className="row-hover grid cursor-pointer grid-cols-[42px_minmax(0,1fr)_14px] items-start gap-2 px-3 py-2.5 sm:grid-cols-[52px_minmax(0,1fr)_124px_76px_14px] sm:items-center sm:gap-3 sm:px-4">
                    <span className="mono pt-0.5 text-[10.5px] text-fog">{fmtTime(alert.fired_at)}</span>

                    <span className="min-w-0">
                      <span className="flex flex-wrap items-center gap-1.5">
                        <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${SEVERITY_META[alert.severity].dot}`} />
                        <span className="truncate text-[12.5px] text-chalk">{alert.title}</span>
                        {alert.is_primary ? (
                          <span className="badge border-mint/30 bg-mint/10 text-mint">primary page</span>
                        ) : null}
                      </span>
                      <span className="mt-0.5 block truncate text-[10.5px] text-fog">
                        {alert.service_name}
                        {alert.metric_name
                          ? ` · ${alert.metric_name} ${fmtMetric(
                              alert.metric_value,
                              alert.threshold,
                              alert.metric_name.endsWith("_pct")
                                ? "%"
                                : alert.metric_name.endsWith("_ms")
                                  ? "ms"
                                  : "",
                            )}`
                          : ""}{" "}
                        · {alert.alert_source}
                      </span>
                      <span className="mt-1 flex items-center gap-2 sm:hidden">
                        <span className="chip text-[9.5px]">{alert.similarity_score}/100</span>
                        <AlertStatusBadge status={alert.status} />
                      </span>
                    </span>

                    <span className="hidden items-center gap-2 sm:flex">
                      <span className="h-1 w-16 overflow-hidden rounded-full bg-line-soft">
                        <span
                          className={`block h-full rounded-full ${
                            alert.similarity_score >= 80
                              ? "bg-mint"
                              : alert.similarity_score >= 60
                                ? "bg-info"
                                : "bg-warn"
                          }`}
                          style={{ width: `${alert.similarity_score}%` }}
                        />
                      </span>
                      <span className="mono w-6 text-right text-[10.5px] text-mist">{alert.similarity_score}</span>
                    </span>
                    <span className="hidden sm:block">
                      <AlertStatusBadge status={alert.status} />
                    </span>
                    <span className="pt-0.5 text-[10px] text-fog transition-transform group-open:rotate-90">▸</span>
                  </summary>

                  <div className="border-t border-line-soft bg-inset px-3 py-3 sm:px-4">
                    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_250px]">
                      <div className="min-w-0">
                        <p className="micro mb-1">why it was grouped</p>
                        <p className="text-[12px] leading-relaxed text-mist">{alert.correlation_reason}</p>
                        {alert.signals.length > 0 ? (
                          <div className="mt-2 flex flex-wrap gap-1.5">
                            {alert.signals
                              .slice()
                              .sort((a, b) => b.points - a.points)
                              .map((signal) => (
                                <span key={signal.label} className="chip text-[9.5px] text-fog">
                                  {signal.label}
                                  <span className="text-mint">+{signal.points}</span>
                                </span>
                              ))}
                          </div>
                        ) : null}

                        <p className="micro mt-3 mb-1">raw alert payload</p>
                        <pre className="code-block max-h-56 text-[10px]">
{JSON.stringify(
  {
    alert_id: alert.id,
    service: alert.service_name,
    severity: alert.severity,
    status: alert.status,
    fired_at: alert.fired_at,
    source: alert.alert_source,
    rule: alert.rule_name,
    metric: alert.metric_name,
    value: alert.metric_value,
    threshold: alert.threshold,
    endpoint: alert.endpoint,
    deployment: alert.deployment,
    region: alert.region,
    tags: alert.tags,
    message: alert.raw_message,
  },
  null,
  2,
)}
                        </pre>
                      </div>

                      <div className="space-y-3">
                        <div>
                          <p className="micro mb-1">similarity</p>
                          <p className="metric text-[20px] text-chalk">{alert.similarity_score}/100</p>
                          <p className="mt-0.5 text-[10px] text-fog">
                            {alert.signals.length > 0
                              ? `${alert.signals.length} weighted signal${alert.signals.length === 1 ? "" : "s"} matched`
                              : "Anchor alert — opens this correlation group"}
                          </p>
                        </div>
                        <div>
                          <p className="micro mb-1">link control</p>
                          <ActionForm
                            action={unlinkAlert}
                            fields={{ alertId: alert.id, incidentId: incident.id }}
                            label="Unlink from incident"
                            pendingLabel="Unlinking…"
                            successLabel="Unlinked"
                            successMessage="Alert restored as its own page and removed from this group."
                            className="space-y-1.5"
                          />
                          <p className="mt-1.5 text-[10.5px] leading-relaxed text-fog">
                            Unlinking restores this alert as its own page and drops it from the correlated group.
                          </p>
                        </div>
                      </div>
                    </div>
                  </div>
                </details>
              ))}
            </div>
          </Panel>

          <Panel>
            <PanelHead
              title="Timeline"
              subtitle={`${timeline.length} events · all times UTC`}
              action={<span className="micro">audit trail</span>}
            />
            <ol className="relative space-y-0 px-4 py-3">
              <span className="absolute top-4 bottom-4 left-[30px] w-px bg-line" />
              {timeline.map((event) => (
                <li key={event.id} className="relative flex gap-3 py-2.5">
                  <span className="relative z-10 flex h-[26px] w-[26px] shrink-0 items-center justify-center rounded-full border border-line bg-panel text-[11px] text-mint">
                    {EVENT_ICON[event.event_type] ?? "•"}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-baseline gap-2">
                      <span className="mono text-[10px] text-fog">{fmtTime(event.timestamp)}</span>
                      <span className="micro">{event.event_type}</span>
                      <span className="mono text-[10px] text-fog">{event.actor}</span>
                    </div>
                    <p className="mt-0.5 text-[12px] leading-relaxed text-mist">{event.description}</p>
                  </div>
                </li>
              ))}
            </ol>
          </Panel>
        </div>

        <aside className="space-y-4">
          <ReplayPanel initial={replay} compact />

          <Panel className="xl:sticky xl:top-[76px]">
            <PanelHead title="Incident actions" subtitle={`${incident.status} · ${alerts.length} alerts in scope`} />
            <div className="space-y-3 px-4 py-4">
              {incident.status === "open" ? (
                <ActionForm
                  action={acknowledgeIncident}
                  fields={{ incidentId: incident.id }}
                  label="Acknowledge incident"
                  pendingLabel="Acknowledging…"
                  successLabel="Acknowledged"
                  successMessage={`One acknowledgement covers all ${alerts.length} alerts.`}
                  variant="primary"
                />
              ) : (
                <div className="rounded-[var(--radius-well)] border border-mint/30 bg-mint/[0.07] px-3 py-2.5">
                  <p className="flex items-center gap-1.5 text-[11.5px] text-mint">
                    <span aria-hidden>✓</span>
                    {incident.status === "resolved" ? "Resolved" : "Acknowledged"}
                    {incident.acknowledged_at ? (
                      <span className="text-fog">· {fmtRelative(incident.acknowledged_at, anchor)}</span>
                    ) : null}
                  </p>
                  <p className="mt-0.5 text-[10.5px] leading-relaxed text-fog">
                    One acknowledgement covers all {alerts.length} alerts — no re-paging required.
                  </p>
                </div>
              )}

              <ActionForm
                action={suppressDuplicates}
                fields={{ incidentId: incident.id }}
                label="Suppress duplicate alerts"
                pendingLabel="Suppressing…"
                successLabel="Duplicates suppressed"
                successMessage={`${duplicates} duplicate pages are suppressed for ${incident.id}.`}
              />

              <ActionForm
                action={resolveIncident}
                fields={{ incidentId: incident.id }}
                label={incident.status === "resolved" ? "Re-resolve incident" : "Resolve incident"}
                pendingLabel="Resolving…"
                successLabel="Resolved"
                successMessage="Incident and every linked alert closed together."
                variant="danger"
              />

              <div className="well px-3 py-2.5">
                <p className="text-[10.5px] leading-relaxed text-fog">
                  Acknowledging once covers all <span className="mono text-mint">{alerts.length}</span> alerts.{" "}
                  <span className="mono text-mint">{duplicates}</span> duplicate pages never reach a phone.
                </p>
              </div>

              <ActionForm
                action={addTimelineNote}
                fields={{ incidentId: incident.id }}
                label="Add note"
                pendingLabel="Adding…"
                successLabel="Note added"
                successMessage="Timeline note saved."
                className="space-y-1.5 border-t border-line-soft pt-3"
                resetOnSuccess
              >
                <label htmlFor="note" className="micro block">
                  add timeline note
                </label>
                <textarea
                  id="note"
                  name="note"
                  rows={3}
                  required
                  maxLength={600}
                  placeholder="e.g. Rollback finished, watching checkout 5xx for 10 minutes."
                  className="field resize-none"
                />
              </ActionForm>
            </div>
          </Panel>

          <Panel>
            <PanelHead title="Impact & status" />
            <dl className="space-y-3 px-4 py-4">
              <KeyValue label="user impact" value={incident.user_impact} />
              <div className="grid grid-cols-2 gap-3">
                <KeyValue
                  label="started"
                  value={<span className="mono text-[11px]">{fmtTime(incident.started_at)} UTC</span>}
                />
                <KeyValue
                  label="resolved"
                  value={
                    <span className="mono text-[11px]">
                      {incident.resolved_at ? `${fmtTime(incident.resolved_at)} UTC` : "—"}
                    </span>
                  }
                />
                <KeyValue
                  label="acknowledged"
                  value={
                    <span className="mono text-[11px]">
                      {incident.acknowledged_at ? fmtRelative(incident.acknowledged_at, anchor) : "not yet"}
                    </span>
                  }
                />
                <KeyValue label="duration" value={<span className="mono text-[11px]">{fmtMinutes(durationMinutes)}</span>} />
              </div>
              <KeyValue
                label="acknowledged by"
                value={incident.acknowledged_by ?? <span className="text-fog">Pending acknowledgement</span>}
              />
              <KeyValue
                label="primary page"
                value={
                  data.primaryAlert ? (
                    <span className="mono text-[11px] text-mist">
                      #{data.primaryAlert.id} · {data.primaryAlert.service_name}
                    </span>
                  ) : (
                    "—"
                  )
                }
              />
            </dl>
          </Panel>

          <Panel>
            <PanelHead title="Services in scope" subtitle="Ownership from the service catalogue" />
            <div className="divide-y divide-line-soft">
              {serviceBreakdown.map((service) => {
                const serviceAlerts = alerts.filter((a) => a.service_name === service.name);
                return (
                  <div key={service.name} className="flex items-center gap-2 px-4 py-2.5">
                    <div className="min-w-0 flex-1">
                      <p className="mono truncate text-[11.5px] text-mist">{service.name}</p>
                      <p className="text-[10px] text-fog">
                        {service.alerts} alerts · {serviceAlerts.filter((a) => a.severity === "critical").length} critical
                      </p>
                    </div>
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${SEVERITY_META[serviceAlerts[0]?.severity ?? "info"].dot}`}
                    />
                  </div>
                );
              })}
            </div>
            <div className="border-t border-line-soft px-4 py-2.5">
              <Link href="/services" className="mono text-[10.5px] text-fog hover:text-mint">
                open service health →
              </Link>
            </div>
          </Panel>
        </aside>
      </div>
    </div>
  );
}
