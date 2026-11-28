"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { replayTick, skipReplayNow, startReplay } from "@/app/replay-actions";
import { Spinner } from "@/components/action-form";
import type { ReplayDecision, ReplaySnapshot, ReplayStep } from "@/lib/replay";

const SEVERITY_DOT: Record<string, string> = {
  critical: "bg-crit",
  warning: "bg-warn",
  info: "bg-info",
};

const DECISION_META: Record<ReplayDecision, { label: string; className: string }> = {
  anchor: { label: "anchor · opens group", className: "border-line bg-void/60 text-fog" },
  holding: { label: "holding · below threshold", className: "border-warn/30 bg-warn/10 text-warn" },
  threshold: { label: "threshold reached · incident opened", className: "border-mint/40 bg-mint/10 text-mint" },
  joined: { label: "joined incident", className: "border-mint/25 bg-mint/[0.07] text-mint" },
};

const seconds = (ms: number) => `${(Math.max(0, ms) / 1000).toFixed(1)}s`;

function useReplayPolling(initial: ReplaySnapshot, halted: { current: boolean }) {
  const router = useRouter();
  const [snapshot, setSnapshot] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const previous = useRef(initial.status);

  useEffect(() => {
    if (snapshot.status !== "running") return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;

    // Self-scheduling: wait for each tick to finish before requesting the next
    // one. Overlapping ticks queue behind user actions (Skip) and starve them.
    const poll = async () => {
      if (halted.current) return;
      let stillRunning = true;
      try {
        const next = await replayTick();
        // A skip may have landed while this tick was in flight; never let a
        // stale running snapshot undo the finished state.
        if (!alive || halted.current) return;
        setSnapshot(next);
        setError(null);
        stillRunning = next.status === "running";
      } catch {
        if (alive && !halted.current) setError("The replay could not advance. It will retry on the next tick.");
      }
      if (alive && stillRunning && !halted.current) timer = setTimeout(poll, 400);
    };

    void poll();
    return () => {
      alive = false;
      if (timer) clearTimeout(timer);
    };
  }, [snapshot.status, halted]);

  useEffect(() => {
    if (previous.current !== snapshot.status && snapshot.status === "complete") router.refresh();
    previous.current = snapshot.status;
  }, [snapshot.status, router]);

  return { snapshot, setSnapshot, error, setError };
}

function useReplayControls(
  setSnapshot: (snapshot: ReplaySnapshot) => void,
  setError: (message: string | null) => void,
  halted: { current: boolean },
) {
  const router = useRouter();
  const [busy, startTransition] = useTransition();

  const run = (task: () => Promise<ReplaySnapshot>, refresh: boolean, onError?: () => void) => {
    startTransition(async () => {
      setError(null);
      try {
        setSnapshot(await task());
        // Starting resets the demo, so refreshing here would 404 an incident page
        // until the replay recreates the incident. The panel refreshes on completion.
        if (refresh) router.refresh();
      } catch {
        if (onError) onError();
        setError("That replay action failed. Check the demo database and try again.");
      }
    });
  };

  return {
    busy,
    start: () => {
      halted.current = false;
      run(startReplay, false);
    },
    skip: () => {
      halted.current = true;
      run(skipReplayNow, true, () => {
        halted.current = false;
      });
    },
  };
}

function Progress({ snapshot }: { snapshot: ReplaySnapshot }) {
  const percent =
    snapshot.status === "complete"
      ? 100
      : Math.min(100, Math.round((snapshot.elapsedMs / snapshot.durationMs) * 100));

  return (
    <div>
      <div className="flex items-center justify-between gap-3">
        <p className="mono text-[10px] text-fog">
          {snapshot.status === "running"
            ? `t+${seconds(snapshot.elapsedMs)} / ${seconds(snapshot.durationMs)}`
            : snapshot.status === "complete"
              ? `replay ${snapshot.skipped ? "skipped" : "finished"} · ${seconds(snapshot.elapsedMs)}`
              : `0s / ${seconds(snapshot.durationMs)}`}
        </p>
        <p className="mono text-[10px] text-fog">
          {snapshot.committed} / {snapshot.total} alerts
        </p>
      </div>
      <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-line-soft">
        <div
          className={`h-full rounded-full transition-[width] duration-500 ${snapshot.status === "complete" ? "bg-mint" : "bg-mint/70"}`}
          style={{ width: `${percent}%` }}
        />
      </div>
      <div className="mt-2 flex gap-1">
        {snapshot.steps.map((step) => (
          <span
            key={step.index}
            title={`${step.service} · ${step.title}`}
            className={`h-1 flex-1 rounded-full ${
              step.committed
                ? step.eval.decision === "threshold"
                  ? "bg-mint"
                  : "bg-mint/55"
                : snapshot.status === "running" && step.index === snapshot.committed
                  ? "animate-pulse bg-mint/30"
                  : "bg-line-soft"
            }`}
          />
        ))}
      </div>
    </div>
  );
}

function Counters({ snapshot }: { snapshot: ReplaySnapshot }) {
  const items = [
    { label: "active incidents", value: snapshot.counters.activeIncidents, tone: "text-crit" },
    { label: "alerts correlated", value: snapshot.counters.alertsCorrelated, tone: "text-chalk" },
    { label: "pages prevented", value: snapshot.counters.pagesPrevented, tone: "text-mint" },
    { label: "duplicate alerts suppressed", value: snapshot.counters.duplicatesSuppressed, tone: "text-mint" },
  ];

  return (
    <div className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-line bg-line-soft sm:grid-cols-4">
      {items.map((item) => (
        <div key={item.label} className="bg-panel px-3 py-2">
          <p className="micro leading-tight">{item.label}</p>
          <p className={`mono mt-1 text-[20px] leading-none ${item.tone}`}>{item.value}</p>
        </div>
      ))}
    </div>
  );
}

function FeedRow({ step }: { step: ReplayStep }) {
  const decision = DECISION_META[step.eval.decision];
  const signals = [...step.eval.signals].sort((a, b) => b.points - a.points).slice(0, 3);

  return (
    <li className="px-3 py-2.5 sm:px-4">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="mono w-8 shrink-0 text-[10px] text-fog">+{Math.round(step.arrivalMs / 1000)}s</span>
        <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${SEVERITY_DOT[step.severity] ?? "bg-info"}`} />
        <span className="mono text-[10.5px] text-mist">{step.service}</span>
        <span className="min-w-0 flex-1 truncate text-[12px] text-chalk">{step.title}</span>
        <span className="mono shrink-0 rounded border border-line bg-void/60 px-1.5 py-0.5 text-[9.5px] text-mist">
          {step.eval.score}/100
        </span>
        <span
          className={`mono shrink-0 rounded border px-1.5 py-0.5 text-[9px] uppercase tracking-[0.06em] ${decision.className}`}
        >
          {decision.label}
        </span>
      </div>

      <p className="mt-1 text-[10.5px] leading-relaxed text-fog">{step.eval.explanation}</p>

      {signals.length > 0 ? (
        <div className="mt-1 flex flex-wrap gap-1">
          {signals.map((signal) => (
            <span
              key={`${step.index}-${signal.label}`}
              className="rounded border border-line bg-void/50 px-1.5 py-0.5 font-mono text-[9.5px] text-fog"
            >
              {signal.label}
              <span className="ml-1 text-mint">+{signal.points}</span>
            </span>
          ))}
        </div>
      ) : null}
    </li>
  );
}

export function ReplayPanel({ initial, compact = false }: { initial: ReplaySnapshot; compact?: boolean }) {
  const halted = useRef(false);
  const { snapshot, setSnapshot, error, setError } = useReplayPolling(initial, halted);
  const { busy, start, skip } = useReplayControls(setSnapshot, setError, halted);
  const running = snapshot.status === "running";
  const nextStep = running ? snapshot.steps.find((step) => !step.committed) : undefined;

  return (
    <section className="panel overflow-hidden border-mint/20" aria-live="polite">
      <div className="pointer-events-none relative border-b border-line-soft bg-[radial-gradient(520px_140px_at_12%_-30%,rgba(79,224,166,0.10),transparent_70%)] px-4 py-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <p className="micro">incident replay</p>
              <span className="mono rounded border border-line bg-void/60 px-1.5 py-0.5 text-[9.5px] text-fog">
                deterministic · {seconds(snapshot.durationMs)}
              </span>
              <span className="mono rounded border border-line bg-void/60 px-1.5 py-0.5 text-[9.5px] text-fog">
                {snapshot.total} alerts · 5 services
              </span>
            </div>
            <h2 className="mt-1 text-[15px] font-medium text-chalk">Replay database outage</h2>
            <p className="mt-1 max-w-2xl text-[11.5px] leading-relaxed text-fog">
              Resets the demo to the three-incident baseline, then replays a recorded 14-minute database outage in
              about {seconds(snapshot.durationMs)}. Alerts arrive one at a time with their similarity score and the
              signals behind it. The third alert opens INC-2044, the rest join it, and every joined alert is recorded
              as a suppressed duplicate page.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {running ? (
              <button type="button" className="btn" onClick={skip}>
                Skip replay
              </button>
            ) : null}
            <button type="button" className="btn btn-primary" onClick={start} disabled={busy} aria-busy={busy}>
              {busy ? <Spinner /> : <ReplayIcon />}
              Replay database outage
            </button>
          </div>
        </div>

        {error ? (
          <p className="mt-2 rounded border border-crit/30 bg-crit/[0.07] px-2 py-1.5 text-[11px] text-crit">⚠ {error}</p>
        ) : null}
      </div>

      <div className="space-y-3 px-4 py-3.5">
        <Progress snapshot={snapshot} />

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[10.5px] text-fog">
          <span className={running ? "text-mint" : ""}>
            {running
              ? `Replaying · ${snapshot.committed} of ${snapshot.total} alerts correlated`
              : snapshot.status === "complete"
                ? `Replay ${snapshot.skipped ? "skipped to the end" : "complete"} · ${snapshot.incident ? `${snapshot.incident.id} is live` : "no incident"}`
                : "Ready to replay"}
          </span>
          <span className="mono">
            threshold: similarity ≥ 50 · {snapshot.steps[2]?.eval.clusterSize ?? 3} alerts incl. one critical
          </span>
          <span className="mono ml-auto">
            incident id fixed at INC-2044 · repeated clicks never duplicate it
          </span>
        </div>

        {!compact ? <Counters snapshot={snapshot} /> : null}

        {snapshot.incident ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-mint/25 bg-mint/[0.06] px-3 py-2.5">
            <div className="min-w-0">
              <p className="micro text-mint/80">incident opened · alerts moved into it</p>
              <p className="mt-0.5 text-[12.5px] leading-snug text-chalk">
                <span className="mono text-mint">{snapshot.incident.id}</span> · {snapshot.incident.title}
              </p>
              <p className="mono mt-0.5 text-[10px] text-fog">
                {snapshot.incident.confidence}% confidence · {snapshot.incident.services.length} services ·{" "}
                {Math.max(0, snapshot.committed - 1)} duplicate pages suppressed
              </p>
            </div>
            <Link href={`/incidents/${snapshot.incident.id}`} className="btn btn-primary ml-auto px-3 py-1.5 text-[12px]">
              Open {snapshot.incident.id} →
            </Link>
          </div>
        ) : null}

        {!compact && snapshot.steps.length > 0 ? (
          <div className="overflow-hidden rounded-lg border border-line">
            <div className="flex items-center justify-between border-b border-line-soft bg-void/40 px-3 py-1.5">
              <p className="micro">live correlation feed</p>
              <p className="mono text-[9.5px] text-fog">alert → signals → similarity → cluster decision</p>
            </div>
            <ul className="max-h-[360px] divide-y divide-line-soft overflow-y-auto">
              {snapshot.steps.filter((step) => step.committed).map((step) => (
                <FeedRow key={step.index} step={step} />
              ))}
              {nextStep ? (
                <li className="flex items-center gap-2 px-3 py-2.5 sm:px-4">
                  <span className="mono w-8 shrink-0 text-[10px] text-fog">+{Math.round(nextStep.arrivalMs / 1000)}s</span>
                  <span className="h-1.5 w-1.5 shrink-0 animate-pulse rounded-full bg-mint/60" />
                  <span className="mono text-[10.5px] text-fog">{nextStep.service}</span>
                  <span className="text-[11.5px] text-fog">waiting for the next alert…</span>
                </li>
              ) : null}
            </ul>
          </div>
        ) : null}

        {snapshot.summary ? (
          <div className="rounded-lg border border-mint/30 bg-mint/[0.07] px-3 py-3">
            <p className="micro text-mint/80">replay summary</p>
            <p className="mt-1 text-[13px] leading-relaxed text-chalk">{snapshot.summary}</p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <span className="mono rounded border border-line bg-void/50 px-1.5 py-0.5 text-[10px] text-fog">
                1 primary page sent
              </span>
              <span className="mono rounded border border-line bg-void/50 px-1.5 py-0.5 text-[10px] text-fog">
                25s playback · 14-minute recorded window
              </span>
              {snapshot.incident ? (
                <Link href={`/incidents/${snapshot.incident.id}`} className="mono text-[10.5px] text-info hover:text-chalk">
                  review {snapshot.incident.id} →
                </Link>
              ) : null}
              <Link href="/" className="mono ml-auto text-[10.5px] text-fog hover:text-mint">
                see home counters →
              </Link>
            </div>
          </div>
        ) : null}
      </div>
    </section>
  );
}

/** Home-page mirror of the four counters the replay moves. */
export function ReplayLiveBanner({ initial }: { initial: ReplaySnapshot }) {
  const halted = useRef(false);
  const { snapshot } = useReplayPolling(initial, halted);

  if (snapshot.status === "idle") return null;
  const running = snapshot.status === "running";

  return (
    <section
      className={`panel min-w-0 overflow-hidden ${running ? "border-mint/30" : "border-line"}`}
      aria-live="polite"
    >
      <div className="flex flex-wrap items-center gap-2 border-b border-line-soft px-4 py-2.5">
        {running ? <span className="live-dot h-2 w-2 rounded-full bg-mint" /> : <span className="text-mint">✓</span>}
        <p className="text-[12px] text-chalk">
          {running ? "Incident replay running" : "Incident replay complete"}
        </p>
        <span className="mono text-[10px] text-fog">
          {running
            ? `${snapshot.committed}/${snapshot.total} alerts · ${seconds(snapshot.elapsedMs)} of ${seconds(snapshot.durationMs)}`
            : snapshot.summary}
        </span>
        <div className="ml-auto flex items-center gap-2">
          {snapshot.incident ? (
            <Link href={`/incidents/${snapshot.incident.id}`} className="mono text-[10.5px] text-info hover:text-chalk">
              {snapshot.incident.id} →
            </Link>
          ) : null}
          <Link href="/simulate" className="mono text-[10.5px] text-fog hover:text-mint">
            replay console →
          </Link>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-px bg-line-soft sm:grid-cols-4">
        {[
          { label: "active incidents", value: snapshot.counters.activeIncidents, tone: "text-crit" },
          { label: "alerts correlated", value: snapshot.counters.alertsCorrelated, tone: "text-chalk" },
          { label: "pages prevented", value: snapshot.counters.pagesPrevented, tone: "text-mint" },
          { label: "duplicate alerts suppressed", value: snapshot.counters.duplicatesSuppressed, tone: "text-mint" },
        ].map((item) => (
          <div key={item.label} className="bg-panel px-4 py-2.5">
            <p className="micro leading-tight">{item.label}</p>
            <p className={`mono mt-1 text-[22px] leading-none ${item.tone}`}>{item.value}</p>
          </div>
        ))}
      </div>

      <div className="h-1 bg-line-soft">
        <div
          className="h-full bg-mint/70 transition-[width] duration-500"
          style={{
            width: `${snapshot.status === "complete" ? 100 : Math.min(100, Math.round((snapshot.elapsedMs / snapshot.durationMs) * 100))}%`,
          }}
        />
      </div>
    </section>
  );
}

function ReplayIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
      <path d="M4 9a8 8 0 1 1 1.6 6.4M4 4v5h5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
