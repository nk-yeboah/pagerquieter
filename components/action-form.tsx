"use client";

import { useActionState, useEffect, useRef } from "react";

type ActionResult = { ok: boolean; message: string } | null;

/**
 * Form wrapper that gives every server action a visible loading, success and
 * error state without needing client-side data fetching.
 */
export function ActionForm({
  action,
  fields = {},
  children,
  label,
  pendingLabel = "Working…",
  successLabel,
  successMessage,
  variant = "default",
  className = "",
  feedbackClassName = "",
  resetOnSuccess = false,
  fullWidth = true,
}: {
  action: (formData: FormData) => Promise<void> | void;
  fields?: Record<string, string | number>;
  children?: React.ReactNode;
  label: string;
  pendingLabel?: string;
  successLabel?: string;
  successMessage?: string;
  variant?: "default" | "primary" | "danger";
  className?: string;
  feedbackClassName?: string;
  resetOnSuccess?: boolean;
  fullWidth?: boolean;
}) {
  const formRef = useRef<HTMLFormElement>(null);
  const [state, formAction, pending] = useActionState<ActionResult, FormData>(async (_previous, formData) => {
    try {
      await action(formData);
      return { ok: true, message: successMessage ?? "Done." };
    } catch (error) {
      return {
        ok: false,
        message: error instanceof Error ? error.message : "That action failed. Please try again.",
      };
    }
  }, null);

  useEffect(() => {
    if (state?.ok && resetOnSuccess) formRef.current?.reset();
  }, [state, resetOnSuccess]);

  const variantClass = variant === "primary" ? "btn-primary" : variant === "danger" ? "btn-danger" : "";

  return (
    <form ref={formRef} action={formAction} className={className}>
      {Object.entries(fields).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      {children}
      <button
        type="submit"
        disabled={pending}
        aria-busy={pending}
        className={`btn ${variantClass} ${fullWidth ? "w-full justify-center" : ""}`}
      >
        {pending ? (
          <span className="flex items-center gap-1.5">
            <Spinner />
            {pendingLabel}
          </span>
        ) : state?.ok && successLabel ? (
          <span className="text-mint">✓ {successLabel}</span>
        ) : (
          label
        )}
      </button>
      {state ? (
        <p
          role="status"
          aria-live="polite"
          className={`mt-1.5 flex items-start gap-1 text-[10.5px] leading-relaxed ${
            state.ok ? "text-mint/90" : "text-crit"
          } ${feedbackClassName}`}
        >
          <span aria-hidden>{state.ok ? "✓" : "⚠"}</span>
          <span>{state.message}</span>
        </p>
      ) : null}
    </form>
  );
}

export function Spinner() {
  return (
    <span
      aria-hidden
      className="inline-block h-3 w-3 animate-spin rounded-full border-[1.5px] border-current border-t-transparent"
    />
  );
}
