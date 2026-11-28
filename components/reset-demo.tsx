"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { resetDemo } from "@/app/actions";
import { Spinner } from "@/components/action-form";

export function ResetDemoButton() {
  const [open, setOpen] = useState(false);
  const [, formAction, pending] = useActionState(async () => {
    await resetDemo();
    return null;
  }, null);
  const cancelRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    cancelRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !pending) setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [open, pending]);

  return (
    <>
      <button type="button" className="btn w-full justify-center" onClick={() => setOpen(true)}>
        Reset &amp; reseed demo
      </button>

      {open ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-void/80 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="reset-demo-title"
          onClick={(event) => {
            if (event.target === event.currentTarget && !pending) setOpen(false);
          }}
        >
          <div className="panel w-full max-w-md p-5">
            <div className="flex items-start gap-3">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-crit/30 bg-crit/10 text-crit">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                  <path d="M12 9v4m0 3.5h.01M10.3 4.3 2.9 17a2 2 0 0 0 1.7 3h14.8a2 2 0 0 0 1.7-3L13.7 4.3a2 2 0 0 0-3.4 0Z" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </span>
              <div>
                <h2 id="reset-demo-title" className="text-[15px] font-medium text-chalk">
                  Reset the demo data?
                </h2>
                <p className="mt-1 text-[12px] leading-relaxed text-fog">
                  This permanently deletes every seed alert, incident, notification and simulation run, then rebuilds
                  the 24-hour timeline anchored to right now. Any acknowledgement, note or manual link you added is
                  removed.
                </p>
              </div>
            </div>

            <form action={formAction} className="mt-4 flex flex-col-reverse gap-2 sm:flex-row">
              <button
                ref={cancelRef}
                type="button"
                className="btn flex-1 justify-center"
                onClick={() => setOpen(false)}
                disabled={pending}
              >
                Cancel
              </button>
              <button type="submit" className="btn btn-danger flex-1 justify-center" disabled={pending} aria-busy={pending}>
                {pending ? (
                  <span className="flex items-center gap-1.5">
                    <Spinner /> Reseeding…
                  </span>
                ) : (
                  "Yes, reset everything"
                )}
              </button>
            </form>
          </div>
        </div>
      ) : null}
    </>
  );
}
