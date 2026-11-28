import type { Metadata } from "next";
import Link from "next/link";
import { linkAlertToIncident, unlinkAlert } from "@/app/actions";
import { ActionForm } from "@/components/action-form";
import { AlertStatusBadge, EmptyState, Panel, PanelHead, SeverityBadge, SourceTag } from "@/components/ui";
import { fmtMetric, fmtRelative, fmtTime, SEVERITY_META } from "@/lib/format";
import { getAlertFilterOptions, getAlerts, getAnchor } from "@/lib/queries";

export const metadata: Metadata = {
  title: "Alert feed",
  description:
    "Search and filter every alert in the demo window, inspect the raw payload, and see the correlation decision recorded for each alert.",
};

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value) ?? "";

export default async function AlertsPage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const filters = {
    service: one(params.service),
    severity: one(params.severity),
    status: one(params.status),
    source: one(params.source),
    incident: one(params.incident),
    q: one(params.q),
    hours: one(params.hours) ? Number(one(params.hours)) : undefined,
  };

  const [alerts, options, anchor] = await Promise.all([
    getAlerts({ ...filters, limit: 300 }),
    getAlertFilterOptions(),
    getAnchor(),
  ]);

  const grouped = alerts.filter((a) => a.incident_id).length;
  const isolated = alerts.length - grouped;
  const suppressed = alerts.filter((a) => a.status === "suppressed").length;

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="micro">alert feed · raw observability signal</p>
          <h1 className="mt-1 text-[24px] leading-tight font-semibold tracking-tight text-chalk lg:text-[27px]">
            Every alert, and what the engine did with it
          </h1>
          <p className="mt-1 max-w-2xl text-[13px] leading-relaxed text-fog">
            Filter by service, severity, source or incident. Expand a row for the raw payload and correlation
            reason, or link and unlink alerts to override the engine.
          </p>
        </div>
        <div className="flex gap-2">
          <div className="panel px-3 py-2">
            <p className="micro">matching</p>
            <p className="mono text-[18px] text-chalk">{alerts.length}</p>
          </div>
          <div className="panel px-3 py-2">
            <p className="micro">grouped</p>
            <p className="mono text-[18px] text-mint">{grouped}</p>
          </div>
          <div className="panel px-3 py-2">
            <p className="micro">isolated</p>
            <p className="mono text-[18px] text-fog">{isolated}</p>
          </div>
        </div>
      </header>

      <Panel>
        <form method="get" className="grid grid-cols-2 gap-2 px-4 py-3 sm:grid-cols-2 lg:grid-cols-12">
          <label className="col-span-2 lg:col-span-3">
            <span className="micro mb-1 block">search</span>
            <input
              type="search"
              name="q"
              defaultValue={filters.q}
              placeholder="title, message or metric…"
              className="field"
            />
          </label>
          <label className="lg:col-span-2">
            <span className="micro mb-1 block">service</span>
            <select name="service" defaultValue={filters.service} className="field">
              <option value="">all services</option>
              {options.services.map((service) => (
                <option key={service.name} value={service.name}>
                  {service.name} ({service.count})
                </option>
              ))}
            </select>
          </label>
          <label className="lg:col-span-2">
            <span className="micro mb-1 block">severity</span>
            <select name="severity" defaultValue={filters.severity} className="field">
              <option value="">all severities</option>
              <option value="critical">critical</option>
              <option value="warning">warning</option>
              <option value="info">info</option>
            </select>
          </label>
          <label className="lg:col-span-2">
            <span className="micro mb-1 block">status</span>
            <select name="status" defaultValue={filters.status} className="field">
              <option value="">all statuses</option>
              <option value="firing">firing</option>
              <option value="acknowledged">acknowledged</option>
              <option value="resolved">resolved</option>
              <option value="suppressed">suppressed</option>
            </select>
          </label>
          <label className="lg:col-span-3">
            <span className="micro mb-1 block">source</span>
            <select name="source" defaultValue={filters.source} className="field">
              <option value="">all sources</option>
              {options.sources.map((source) => (
                <option key={source} value={source}>
                  {source}
                </option>
              ))}
            </select>
          </label>

          <label className="col-span-2 lg:col-span-3">
            <span className="micro mb-1 block">incident</span>
            <select name="incident" defaultValue={filters.incident} className="field">
              <option value="">any incident state</option>
              <option value="none">unlinked / isolated</option>
              {options.incidents.map((incident) => (
                <option key={incident.id} value={incident.id}>
                  {incident.id} — {incident.title.slice(0, 46)}
                </option>
              ))}
            </select>
          </label>
          <label className="lg:col-span-2">
            <span className="micro mb-1 block">time range</span>
            <select name="hours" defaultValue={filters.hours?.toString() ?? "24"} className="field">
              <option value="1">last hour</option>
              <option value="6">last 6 hours</option>
              <option value="24">last 24 hours</option>
            </select>
          </label>
          <div className="col-span-2 flex items-end gap-2 lg:col-span-7">
            <button type="submit" className="btn btn-primary px-4">
              Apply filters
            </button>
            <Link href="/alerts" className="btn px-3">
              Reset
            </Link>
            <span className="mono ml-auto hidden text-[10px] text-fog sm:block">
              {suppressed} alerts suppressed from paging
            </span>
          </div>
        </form>
      </Panel>

      <Panel>
        <PanelHead
          title={`Alert feed · ${alerts.length}`}
          subtitle="Newest first · expand a row for the raw payload and link controls"
          action={<span className="micro">window: last {filters.hours ?? 24}h UTC</span>}
        />

        {alerts.length === 0 ? (
          <EmptyState
            title="No alerts match these filters"
            description="Try widening the time range, clearing the search, or resetting the filters to see the full 24-hour window."
            action={
              <Link href="/alerts" className="btn btn-primary">
                Reset filters
              </Link>
            }
          />
        ) : (
          <div className="divide-y divide-line-soft">
            {alerts.map((alert) => (
              <details key={alert.id} className="group scroll-mt-20" id={`alert-${alert.id}`}>
                <summary className="row-hover grid grid-cols-[52px_16px_1fr_auto] items-start gap-2 px-3 py-2.5 sm:grid-cols-[52px_16px_1fr_130px_92px_96px_16px] sm:gap-3 sm:px-4">
                  <span className="mono pt-0.5 text-[10.5px] text-fog">{fmtTime(alert.fired_at)}</span>
                  <span className={`mt-1.5 h-1.5 w-1.5 rounded-full ${SEVERITY_META[alert.severity].dot}`} />
                  <span className="min-w-0">
                    <span className="flex flex-wrap items-center gap-1.5">
                      <span className="truncate text-[12.5px] text-chalk">{alert.title}</span>
                      <SeverityBadge severity={alert.severity} className="hidden sm:inline-flex" />
                    </span>
                    <span className="mt-0.5 block truncate text-[10.5px] text-fog">
                      {alert.service_name} · {alert.metric_name ?? "event"} {alert.metric_value !== null ? fmtMetric(alert.metric_value, alert.threshold) : ""} ·{" "}
                      {alert.alert_source}
                    </span>
                    {alert.incident_id ? (
                      <span className="mt-0.5 block sm:hidden">
                        <span className="mono text-[10px] text-info">{alert.incident_id}</span>
                      </span>
                    ) : null}
                  </span>
                  <span className="hidden min-w-0 sm:block">
                    {alert.incident_id ? (
                      <Link
                        href={`/incidents/${alert.incident_id}`}
                        className="mono text-[10px] text-info hover:text-chalk"
                      >
                        {alert.incident_id}
                      </Link>
                    ) : (
                      <span className="mono text-[10px] text-fog">isolated</span>
                    )}
                    {alert.similarity_score !== null ? (
                      <span className="mono mt-0.5 block text-[9.5px] text-fog">{alert.similarity_score}/100</span>
                    ) : null}
                  </span>
                  <span className="hidden sm:block">
                    <SourceTag source={alert.alert_source} />
                  </span>
                  <span className="hidden sm:block">
                    <AlertStatusBadge status={alert.status} />
                  </span>
                  <span className="pt-0.5 text-[10px] text-fog transition-transform group-open:rotate-90">▸</span>
                </summary>

                <div className="border-t border-line-soft bg-void/40 px-4 py-3">
                  <div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
                    <div className="min-w-0">
                      <p className="micro mb-1">raw alert payload</p>
                      <pre className="max-h-64 max-w-full overflow-auto rounded-md border border-line bg-void/80 p-3 font-mono text-[10.5px] leading-relaxed text-fog">
{JSON.stringify(
  {
    alert_id: alert.id,
    title: alert.title,
    service: alert.service_name,
    severity: alert.severity,
    status: alert.status,
    fired_at: alert.fired_at,
    resolved_at: alert.resolved_at,
    source: alert.alert_source,
    rule: alert.rule_name,
    endpoint: alert.endpoint,
    deployment: alert.deployment,
    region: alert.region,
    metric: alert.metric_name,
    value: alert.metric_value,
    threshold: alert.threshold,
    tags: alert.tags,
    incident: alert.incident_id,
    similarity: alert.similarity_score,
    correlation_reason: alert.correlation_reason,
    message: alert.raw_message,
  },
  null,
  2,
)}
                      </pre>
                    </div>

                    <div className="min-w-0 space-y-3">
                      <div>
                        <p className="micro mb-1">correlation decision</p>
                        {alert.incident_id ? (
                          <div className="rounded-md border border-line bg-panel p-2.5">
                            <div className="flex items-center justify-between">
                              <Link
                                href={`/incidents/${alert.incident_id}`}
                                className="mono text-[11px] text-info hover:text-chalk"
                              >
                                {alert.incident_id}
                              </Link>
                              <span className="mono text-[10px] text-mint">
                                {alert.similarity_score}/100
                              </span>
                            </div>
                            <p className="mt-1.5 text-[11px] leading-relaxed text-mist">{alert.correlation_reason}</p>
                          </div>
                        ) : (
                          <p className="rounded-md border border-line bg-panel p-2.5 text-[11px] text-fog">
                            Not grouped: the engine found no structural signal tying this alert to an open cluster.
                          </p>
                        )}
                      </div>

                      <div>
                        <p className="micro mb-1">manual link</p>
                        <ActionForm
                          action={linkAlertToIncident}
                          fields={{ alertId: alert.id }}
                          label="Link alert to incident"
                          pendingLabel="Linking…"
                          successLabel="Linked"
                          successMessage={`Alert #${alert.id} linked. Duplicate page suppressed.`}
                          className="space-y-1.5"
                        >
                          <select
                            name="incidentId"
                            className="field"
                            defaultValue={alert.incident_id ?? ""}
                            required
                            aria-label="Incident to link this alert to"
                          >
                            <option value="" disabled>
                              choose incident…
                            </option>
                            {options.incidents.map((incident) => (
                              <option key={incident.id} value={incident.id}>
                                {incident.id} — {incident.title.slice(0, 40)}
                              </option>
                            ))}
                          </select>
                        </ActionForm>
                        {alert.incident_id ? (
                          <ActionForm
                            action={unlinkAlert}
                            fields={{ alertId: alert.id, incidentId: alert.incident_id }}
                            label={`Unlink from ${alert.incident_id}`}
                            pendingLabel="Unlinking…"
                            successLabel="Unlinked"
                            successMessage="Alert unlinked. It now counts as its own page again."
                            className="mt-1.5"
                          />
                        ) : null}
                      </div>

                      <p className="text-[10px] leading-relaxed text-fog">
                        Fired {fmtRelative(alert.fired_at, anchor)}
                        {alert.resolved_at ? ` · resolved ${fmtRelative(alert.resolved_at, anchor)}` : ""}.
                        {alert.status === "suppressed" ? " This alert was suppressed from paging." : ""}
                      </p>
                    </div>
                  </div>
                </div>
              </details>
            ))}
          </div>
        )}
      </Panel>
    </div>
  );
}
