"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useActionState, useEffect, useState } from "react";
import { runSimulation, type SimulationState } from "@/app/actions";
import { Spinner } from "@/components/action-form";
import { SCENARIOS } from "@/lib/scenarios";

const STEPS = [
  { label: "Alerts arriving", detail: "Writes alerts with metrics, sources and tags into the same tables the feed reads." },
  { label: "Correlation updating", detail: "Normalizing messages, extracting entities and scoring signals." },
  { label: "Incident created", detail: "Root-cause rule builds the hypothesis, action and checklist." },
  { label: "Duplicates suppressed", detail: "One primary page routed; every duplicate recorded as suppressed." },
];

function useProgress(pending: boolean, done: boolean) {
  const [step, setStep] = useState(0);
  useEffect(() => {
    if (!pending) return;
    setStep(0);
    const timer = setInterval(() => {
      setStep((current) => Math.min(current + 1, STEPS.length - 1));
    }, 850);
    return () => clearInterval(timer);
  }, [pending]);
  return done ? STEPS.length : step;
}

export function SimulationRunner({
  inline = false,
  only,
  initialScenario,
}: {
  inline?: boolean;
  only?: string;
  initialScenario?: string;
}) {
  const router = useRouter();
  const [state, formAction, pending] = useActionState<SimulationState, FormData>(runSimulation, null);
  const completed = state !== null && state.status !== "error";
  const step = useProgress(pending, completed);

  useEffect(() => {
    if (completed) router.refresh();
  }, [completed, router]);

  if (inline) {
    const scenario = SCENARIOS.find((s) => s.id === only) ?? SCENARIOS[0];
    return (
      <div>
        <form action={formAction} className="flex flex-wrap items-center gap-2">
          <input type="hidden" name="scenario" value={scenario.id} />
          <button
            type="submit"
            disabled={pending}
            aria-busy={pending}
            className="btn btn-primary gap-2 px-4 py-2.5 text-[13px]"
          >
            {pending ? <Spinner /> : <BoltIcon />}
            {pending ? "Simulating database outage…" : "Run database outage simulation"}
          </button>
          <Link href="/simulate" className="mono text-[10.5px] text-fog hover:text-mint">
            all scenarios →
          </Link>
        </form>

        {pending ? (
          <p className="mono mt-2 flex items-center gap-2 text-[10.5px] text-mint/90" aria-live="polite">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-mint" />
            {STEPS[step].label} — {STEPS[step].detail}
          </p>
        ) : null}

        {state?.status === "incident" ? (
          <div className="mt-2 flex flex-wrap items-center gap-2 rounded-md border border-mint/25 bg-mint/[0.06] px-2.5 py-2 text-[11px]">
            <span className="text-mint">✓ {state.alerts} alerts → 1 incident</span>
            <span className="text-fog">· {state.suppressed} duplicates suppressed</span>
            <Link href={`/incidents/${state.incidentId}`} className="mono text-info hover:text-chalk">
              Open {state.incidentId} →
            </Link>
          </div>
        ) : null}
        {state?.status === "noise" ? (
          <p className="mt-2 rounded-md border border-line bg-void/50 px-2.5 py-2 text-[11px] text-mist">
            {state.alerts} canary alerts fired, 0 incidents created. Every one was recorded as suppressed.
          </p>
        ) : null}
        {state?.status === "error" ? (
          <p className="mt-2 rounded-md border border-crit/30 bg-crit/[0.07] px-2.5 py-2 text-[11px] text-crit">
            ⚠ {state.message}
          </p>
        ) : null}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {pending || state ? (
        <div
          className={`panel overflow-hidden ${
            pending
              ? "border-mint/25"
              : state?.status === "incident"
                ? "border-mint/30"
                : state?.status === "noise"
                  ? "border-info/25"
                  : "border-crit/30"
          }`}
          aria-live="polite"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line-soft px-4 py-2.5">
            <p className="flex items-center gap-2 text-[12px] text-chalk">
              {pending ? <Spinner /> : <span className="text-mint">✓</span>}
              {pending
                ? "Running simulation…"
                : state?.status === "incident"
                  ? `Incident ${state.incidentId} created`
                  : state?.status === "noise"
                    ? "No incident created — every alert was canary, staging or synthetic"
                    : "Simulation failed"}
            </p>
            <span className="mono text-[10px] text-fog">deterministic pipeline · no external calls</span>
          </div>

          <div className="px-4 py-3">
            {state?.status === "error" ? (
              <p className="flex items-start gap-2 text-[12px] text-crit">⚠ {state.message}</p>
            ) : (
              <ol className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
                {STEPS.map((item, index) => {
                  const active = pending && index === step;
                  const complete = completed || index < step;
                  return (
                    <li
                      key={item.label}
                      className={`rounded-lg border px-2.5 py-2 transition-colors ${
                        active
                          ? "border-mint/40 bg-mint/[0.07]"
                          : complete
                            ? "border-mint/20 bg-mint/[0.03]"
                            : "border-line bg-void/40"
                      }`}
                    >
                      <p className="flex items-center gap-1.5 text-[11px] text-chalk">
                        <span
                          className={`flex h-4 w-4 items-center justify-center rounded-full border font-mono text-[8.5px] ${
                            complete
                              ? "border-mint/40 bg-mint/15 text-mint"
                              : active
                                ? "border-mint/40 text-mint"
                                : "border-line text-fog"
                          }`}
                        >
                          {complete ? "✓" : index + 1}
                        </span>
                        {item.label}
                      </p>
                      <p className="mt-1 text-[10px] leading-snug text-fog">{item.detail}</p>
                    </li>
                  );
                })}
              </ol>
            )}

            {state?.status === "incident" ? (
              <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-mint/25 bg-mint/[0.05] px-3 py-2.5">
                <div>
                  <p className="micro text-mint/80">result</p>
                  <p className="mono mt-0.5 text-[12.5px] text-chalk">
                    {state.alerts} alerts → 1 incident page
                  </p>
                </div>
                <div>
                  <p className="micro">duplicates suppressed</p>
                  <p className="mono mt-0.5 text-[12.5px] text-mint">{state.suppressed}</p>
                </div>
                <Link href={`/incidents/${state.incidentId}`} className="btn btn-primary ml-auto">
                  Open {state.incidentId} →
                </Link>
              </div>
            ) : null}

            {state?.status === "noise" ? (
              <div className="mt-3 flex flex-wrap items-center gap-3 rounded-lg border border-info/25 bg-info/[0.05] px-3 py-2.5">
                <p className="text-[11.5px] leading-relaxed text-mist">
                  {state.alerts} staging and synthetic alerts fired. The engine suppressed all of them and created{" "}
                  <span className="text-chalk">zero incidents</span> — no page reached a phone.
                </p>
                <Link href="/alerts?incident=none" className="btn ml-auto">
                  View suppressed alerts →
                </Link>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}

      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {SCENARIOS.filter((scenario) => !only || scenario.id === only).map((scenario) => {
          const highlighted = initialScenario === scenario.id;
          return (
            <section
              key={scenario.id}
              className={`panel flex min-w-0 flex-col ${highlighted ? "border-mint/40 ring-1 ring-mint/20" : ""}`}
            >
              <div className="flex items-start justify-between gap-2 px-4 pt-3.5">
                <div className="min-w-0">
                  <h2 className="text-[14px] font-medium text-chalk">
                    {scenario.label}
                    {highlighted ? (
                      <span className="ml-2 align-middle text-[9px] text-mint">selected from home</span>
                    ) : null}
                  </h2>
                  <p className="mt-1 text-[11.5px] leading-relaxed text-fog">{scenario.blurb}</p>
                </div>
                <span className="mono shrink-0 rounded border border-line bg-void/60 px-1.5 py-0.5 text-[9.5px] text-fog">
                  {scenario.alerts.length} alerts
                </span>
              </div>

              <div className="mt-3 space-y-1.5 px-4">
                {scenario.alerts.slice(0, 4).map((alert) => (
                  <div key={`${scenario.id}-${alert.title}-${alert.secondsAgo}`} className="flex items-center gap-2">
                    <span
                      className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                        alert.severity === "critical" ? "bg-crit" : alert.severity === "warning" ? "bg-warn" : "bg-info"
                      }`}
                    />
                    <span className="mono truncate text-[10.5px] text-mist">{alert.title}</span>
                    <span className="mono ml-auto shrink-0 text-[9.5px] text-fog">{alert.service}</span>
                  </div>
                ))}
                {scenario.alerts.length > 4 ? (
                  <p className="mono text-[10px] text-fog">+{scenario.alerts.length - 4} more alerts in the burst</p>
                ) : null}
              </div>

              <div className="mt-3 rounded-md border border-line-soft bg-void/40 px-3 py-2">
                <p className="micro">expected result</p>
                <p className="mt-0.5 text-[11.5px] text-mint">{scenario.expect}</p>
              </div>

              <form action={formAction} className="mt-auto px-4 py-3">
                <input type="hidden" name="scenario" value={scenario.id} />
                <button
                  type="submit"
                  disabled={pending}
                  aria-busy={pending}
                  className={`btn w-full justify-center ${scenario.id === SCENARIOS[0].id ? "btn-primary" : ""}`}
                >
                  {pending ? <Spinner /> : null}
                  {pending ? "Running…" : `Run “${scenario.label}”`}
                </button>
              </form>
            </section>
          );
        })}
      </div>
    </div>
  );
}

function BoltIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <path d="M13 2 4.5 13.5H11l-1 8.5L19.5 10H13l0-8z" />
    </svg>
  );
}
