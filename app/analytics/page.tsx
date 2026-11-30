import type { Metadata } from "next";
import Link from "next/link";
import {
  AlertVolumeChart,
  CorrelationCompare,
  DuplicateRateChart,
  HorizontalBars,
  PreventedChart,
  SeverityLegend,
} from "@/components/charts";
import { EmptyState, Panel, PanelHead, Stat } from "@/components/ui";
import { fmtMinutes, SEVERITY_META } from "@/lib/format";
import { getAnalytics, getHomeData } from "@/lib/queries";

export const metadata: Metadata = {
  title: "Analytics",
  description:
    "Alert volume, pages prevented, duplicate rate and the rules that fire most across the seeded 24-hour window.",
};

export default async function AnalyticsPage() {
  const [analytics, home] = await Promise.all([getAnalytics(), getHomeData()]);
  const { totals, hourly, byService, bySeverity, bySource, topRules } = analytics;

  if (totals.alerts === 0) {
    return (
      <Panel>
        <EmptyState
          title="No analytics yet"
          description="The seed data has not been generated. Reload the demo to build the 24-hour timeline."
          action={
            <Link href="/simulate" className="btn btn-primary">
              Open simulation console
            </Link>
          }
        />
      </Panel>
    );
  }

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="micro">analytics · last 24 hours</p>
          <h1 className="type-page mt-1">Alert volume and suppressions</h1>
          <p className="mt-1 max-w-2xl text-[13px] leading-relaxed text-fog">
            Volume by service, severity and rule, how many duplicate pages correlation removed, and which rules fire
            without adding new information.
          </p>
        </div>
        <div className="rounded-[var(--radius-card)] border border-mint/25 bg-mint/[0.06] px-4 py-3">
          <p className="micro text-mint">pages prevented</p>
          <p className="metric mt-1.5 text-[26px] text-mint">{totals.pagesPrevented}</p>
          <p className="mono mt-1 text-[10px] text-fog">of {totals.pagesSent + totals.pagesPrevented} would-be pages</p>
        </div>
      </header>

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-5">
        <Stat label="Alerts seen" value={totals.alerts} hint={`${totals.incidents} incidents created`} />
        <Stat label="Pages sent" value={totals.pagesSent} hint="Primary pages only" />
        <Stat label="Alerts per incident" value={totals.avgGroupSize} hint="Average correlated group size" />
        <Stat
          label="Duplicate alert rate"
          value={`${totals.duplicateRate}%`}
          tone="warn"
          hint="Suppressed duplicates ÷ all alerts"
        />
        <Stat
          label="Duplicate page share"
          value={`${home.stats.noiseScore}%`}
          tone="mint"
          hint="Share of would-be pages recorded as duplicates"
          className="col-span-2 xl:col-span-1"
        />
      </div>

      <Panel>
        <PanelHead
          title="Alerts over time"
          subtitle="Hourly buckets, UTC · stacked by severity"
          action={<SeverityLegend />}
        />
                  <div className="chart-body">
            <AlertVolumeChart data={hourly} />
          </div>
      </Panel>

      <div className="grid min-w-0 gap-4 xl:grid-cols-2">
        <Panel>
          <PanelHead title="Pages prevented over time" subtitle="Duplicate pages suppressed per hour" />
          <div className="chart-body">
            <PreventedChart data={hourly} />
          </div>
          <p className="panel-foot">
            The spike matches the database pool incident: 26 duplicate pages were suppressed in a single window.
          </p>
        </Panel>

        <Panel>
          <PanelHead title="Duplicate alert rate" subtitle="Suppressed duplicates ÷ alerts fired, per hour" />
          <div className="chart-body">
            <DuplicateRateChart data={hourly} />
          </div>
          <p className="panel-foot">
            The line sits at 0% in hours where nothing was duplicated and rises only around correlated incidents; every isolated alert stays visible in the feed.
          </p>
        </Panel>
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <Panel>
          <PanelHead title="Alerts by service" subtitle="Volume before grouping" />
          <div className="px-4 py-4">
            <HorizontalBars items={byService.map((s) => ({ label: s.name, value: s.count, note: `${s.critical} crit` }))} />
          </div>
        </Panel>

        <Panel>
          <PanelHead title="Alerts by severity" subtitle="Distribution across 24h" />
          <div className="space-y-3 px-4 py-4">
            <HorizontalBars
              items={bySeverity.map((s) => {
                const meta = SEVERITY_META[s.severity] ?? SEVERITY_META.info;
                return {
                  label: meta.label,
                  value: s.count,
                  note: `${Math.round((s.count / totals.alerts) * 100)}%`,
                  color:
                    s.severity === "critical"
                      ? "var(--color-crit)"
                      : s.severity === "warning"
                        ? "var(--color-warn)"
                        : "var(--color-info)",
                };
              })}
            />
            <div className="border-t border-line-soft pt-3">
              <p className="micro mb-2">by monitoring source</p>
              <HorizontalBars items={bySource.slice(0, 6).map((s) => ({ label: s.source, value: s.count }))} accent="info" />
            </div>
          </div>
        </Panel>

        <Panel>
          <PanelHead title="Correlation impact" subtitle="Pages with and without grouping" />
          <div className="px-4 py-4">
            <CorrelationCompare
              pagesSent={totals.pagesSent}
              pagesPrevented={totals.pagesPrevented}
              alerts={totals.alerts}
              incidents={totals.incidents}
            />
            <div className="mt-4 grid grid-cols-2 gap-2 border-t border-line-soft pt-3">
              <div>
                <p className="micro">grouped alerts</p>
                <p className="mono text-[17px] text-mint">{totals.alerts - totals.alertsWithoutCorrelation}</p>
              </div>
              <div>
                <p className="micro">isolated alerts</p>
                <p className="mono text-[17px] text-mist">{totals.alertsWithoutCorrelation}</p>
              </div>
              <div>
                <p className="micro">MTTA</p>
                <p className="mono text-[17px] text-chalk">{fmtMinutes(home.stats.mttaMinutes)}</p>
              </div>
              <div>
                <p className="micro">MTTR</p>
                <p className="mono text-[17px] text-chalk">{fmtMinutes(home.stats.mttrMinutes)}</p>
              </div>
            </div>
          </div>
        </Panel>
      </div>

      <Panel>
        <PanelHead
          title="Alert rules by volume"
          subtitle="Rules that fired most often, and how much of their volume was folded into an incident"
        />
        <div className="overflow-x-auto">
          <table className="data-table min-w-[680px]">
            <thead>
              <tr>
                <th scope="col">alert rule</th>
                <th scope="col">top service</th>
                <th scope="col" className="num">fired</th>
                <th scope="col" className="num">suppressed</th>
                <th scope="col" className="text-right">suppressed share</th>
              </tr>
            </thead>
            <tbody>
              {topRules.map((rule) => (
                <tr key={`${rule.rule}-${rule.service}`}>
                  <td className="mono text-chalk">{rule.rule}</td>
                  <td className="mono">{rule.service}</td>
                  <td className="num">{rule.count}</td>
                  <td className="num text-mint">{rule.suppressed}</td>
                  <td>
                    <div className="flex items-center justify-end gap-2">
                      <div aria-hidden className="h-1 w-20 overflow-hidden rounded-full bg-line-soft">
                        <div
                          className="h-full rounded-full bg-mint/70"
                          style={{ width: `${Math.round((rule.suppressed / Math.max(1, rule.count)) * 100)}%` }}
                        />
                      </div>
                      <span className="mono w-8 text-right text-[10.5px] text-fog">
                        {Math.round((rule.suppressed / Math.max(1, rule.count)) * 100)}%
                      </span>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="panel-foot">
          Rules that fire often but rarely correlate are candidates for tuning or retirement.
        </p>
      </Panel>
    </div>
  );
}
