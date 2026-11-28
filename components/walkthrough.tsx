"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

const STORAGE_KEY = "pagerquieter.tour.dismissed.v1";

const STEPS = [
  {
    kicker: "step 1 of 3 · the idea",
    title: "One incident instead of 27 pages",
    body: "PagerQuieter reads a synthetic alert stream, groups alerts that share a cause, and shows one incident with a transparent root-cause hypothesis, confidence score and a single recommended first action.",
    detail: "The on-call home is the overview: active incident, suppressed pages, MTTA and duplicate page share.",
  },
  {
    kicker: "step 2 of 3 · the simulation",
    title: "Run the database-outage replay",
    body: "On the simulation page, “Replay database outage” resets the demo and walks a 14-minute outage through 25 seconds: alerts arrive, each one is scored, and an incident is created at the third correlated alert.",
    detail: "Any scenario can be run once; the replay turns 8 alerts into 1 incident with 7 duplicate pages suppressed.",
  },
  {
    kicker: "step 3 of 3 · the incident page",
    title: "Inspect why the engine decided",
    body: "Open the incident to see the evidence chain, the confidence breakdown, the per-alert correlation reason and weighted signals — then acknowledge once, suppress duplicates, add a note or resolve.",
    detail: "Everything is deterministic and auditable: no model, no external integrations, no customer data.",
  },
];

export function Walkthrough() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState(0);
  const dialogRef = useRef<HTMLDivElement>(null);
  const nextRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    let dismissed = false;
    try {
      dismissed = window.localStorage.getItem(STORAGE_KEY) === "1";
    } catch {
      dismissed = false;
    }
    if (!dismissed) setOpen(true);
  }, []);

  useEffect(() => {
    if (!open) return;
    nextRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") dismiss();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  function dismiss() {
    try {
      window.localStorage.setItem(STORAGE_KEY, "1");
    } catch {
      /* storage unavailable — the tour simply reappears next visit */
    }
    setOpen(false);
  }

  if (!open) return null;

  const current = STEPS[step];
  const last = step === STEPS.length - 1;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-void/75 p-3 backdrop-blur-sm sm:items-center sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="walkthrough-title"
      aria-describedby="walkthrough-body"
    >
      <div
        ref={dialogRef}
        className="panel w-full max-w-lg overflow-hidden border-mint/25 shadow-[0_30px_80px_-20px_rgba(0,0,0,0.9)]"
      >
        <div className="flex items-center justify-between gap-3 border-b border-line-soft bg-mint/[0.04] px-4 py-2.5">
          <p className="mono text-[10px] uppercase tracking-[0.14em] text-mint/90">{current.kicker}</p>
          <button type="button" onClick={dismiss} className="mono text-[10.5px] text-fog hover:text-chalk">
            Skip tour
          </button>
        </div>

        <div className="px-4 py-4 sm:px-5">
          <h2 id="walkthrough-title" className="text-[18px] leading-snug font-semibold tracking-tight text-chalk">
            {current.title}
          </h2>
          <p id="walkthrough-body" className="mt-2 text-[12.5px] leading-relaxed text-mist">
            {current.body}
          </p>
          <p className="mt-2.5 rounded-md border border-line-soft bg-void/50 px-2.5 py-2 text-[11px] leading-relaxed text-fog">
            {current.detail}
          </p>

          <div className="mt-4 flex items-center gap-2">
            <div className="flex items-center gap-1.5" aria-hidden>
              {STEPS.map((item, index) => (
                <span
                  key={item.kicker}
                  className={`h-1.5 rounded-full transition-all ${
                    index === step ? "w-5 bg-mint" : index < step ? "w-1.5 bg-mint/50" : "w-1.5 bg-line"
                  }`}
                />
              ))}
            </div>
            <span className="mono text-[10px] text-fog">{step + 1}/3</span>

            <div className="ml-auto flex items-center gap-2">
              {step > 0 ? (
                <button type="button" className="btn px-3 py-1.5 text-[12px]" onClick={() => setStep(step - 1)}>
                  Back
                </button>
              ) : null}
              <button
                ref={nextRef}
                type="button"
                className="btn btn-primary px-3.5 py-1.5 text-[12px]"
                onClick={() => {
                  if (last) {
                    dismiss();
                    router.push("/simulate");
                  } else {
                    setStep(step + 1);
                  }
                }}
              >
                {last ? "Open simulation →" : "Next"}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
