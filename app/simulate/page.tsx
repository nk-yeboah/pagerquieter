import type { Metadata } from "next";
import Link from "next/link";
import { ReplayPanel } from "@/components/replay-panel";
import { ResetDemoButton } from "@/components/reset-demo";
import { SimulationRunner } from "@/components/simulation-runner";
import { EmptyState, Panel, PanelHead } from "@/components/ui";
import { fmtRelative, fmtTime } from "@/lib/format";
import { getAnchor, getSimulationRuns } from "@/lib/queries";
import { getReplaySnapshot } from "@/lib/replay";

export const metadata: Metadata = {
  title: "Simulation console",
  description:
    "Replay a 25-second database outage or inject a bad deploy, cache failure, queue backlog or false-positive storm.",
};

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function SimulatePage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const selected = typeof params.scenario === "string" ? params.scenario : "";
  const [runs, anchor, replay] = await Promise.all([getSimulationRuns(), getAnchor(), getReplaySnapshot()]);

  return (
    <div className="space-y-5">
      <header>
        <p className="micro">simulation console · synthetic, local, no external systems</p>
        <h1 className="mt-1 text-[24px] leading-tight font-semibold tracking-tight text-chalk lg:text-[27px]">
          Run a synthetic incident scenario
        </h1>
        <p className="mt-1 max-w-3xl text-[13px] leading-relaxed text-fog">
          Each scenario writes a burst of alerts across the last few minutes, then runs the same correlation engine
          used on the seeded day. 7–8 separate pages end up as one incident with one recommended first response.
        </p>
      </header>

      <ReplayPanel initial={replay} />

      <SimulationRunner initialScenario={selected} />

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <Panel>
          <PanelHead
            title="Simulation log"
            subtitle="Each run writes alerts, an incident, links and timeline events"
            action={<span className="mono text-[10px] text-fog">{runs.length} recent runs</span>}
          />
          {runs.length === 0 ? (
            <EmptyState
              title="No simulations run yet"
              description="Pick a scenario above — the result appears in the incident feed immediately, with a direct link to the new incident."
            />
          ) : (
            <div className="divide-y divide-line-soft">
              {runs.map((run) => (
                <div key={run.id} className="flex flex-wrap items-center gap-x-2 gap-y-1 px-4 py-2.5">
                  <span className="mono text-[10px] text-fog">{fmtTime(run.started_at)}</span>
                  <span className="mono rounded border border-line bg-void/60 px-1.5 py-0.5 text-[9.5px] text-mist">
                    {run.scenario}
                  </span>
                  <span className="min-w-0 flex-1 text-[11.5px] leading-relaxed text-mist">{run.summary}</span>
                  {run.incident_id ? (
                    <Link
                      href={`/incidents/${run.incident_id}`}
                      className="mono text-[10.5px] text-info hover:text-chalk"
                    >
                      {run.incident_id} →
                    </Link>
                  ) : (
                    <span className="mono text-[10.5px] text-fog">no incident</span>
                  )}
                  <span className="mono w-full text-[9.5px] text-fog sm:w-auto">
                    {fmtRelative(run.started_at, anchor)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </Panel>

        <div className="space-y-4">
          <Panel>
            <PanelHead title="What happens on click" subtitle="Same pipeline as the seeded day" />
            <ol className="space-y-2 px-4 py-3.5">
              {[
                "8–10 alerts are inserted with timestamps, metrics, sources and tags.",
                "The engine extracts entities and normalizes each alert into an error signature.",
                "Weighted signals decide whether each alert joins the growing cluster.",
                "An ordered root-cause rule writes the hypothesis, confidence, action and checklist.",
                "One primary page is sent; every duplicate is recorded as suppressed.",
              ].map((step, index) => (
                <li key={step} className="flex gap-2.5 text-[11.5px] leading-relaxed text-mist">
                  <span className="mono w-4 shrink-0 text-[10px] text-mint">{String(index + 1).padStart(2, "0")}</span>
                  {step}
                </li>
              ))}
            </ol>
          </Panel>

          <Panel className="border-crit/20">
            <PanelHead title="Reset demo data" subtitle="Rebuild the 24-hour seed from scratch" />
            <div className="px-4 py-3.5">
              <p className="text-[11.5px] leading-relaxed text-fog">
                Clears every alert, incident, notification and simulation run, then reseeds the anchor to the
                current time. You&apos;ll be asked to confirm first. Use this before a presentation so relative
                timestamps read “minutes ago”.
              </p>
              <div className="mt-3">
                <ResetDemoButton />
              </div>
            </div>
          </Panel>
        </div>
      </div>
    </div>
  );
}
