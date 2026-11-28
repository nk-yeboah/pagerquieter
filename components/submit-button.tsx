"use client";

import { useFormStatus } from "react-dom";

export function SubmitButton({
  children,
  pendingLabel,
  variant = "default",
  className = "",
  title,
}: {
  children: React.ReactNode;
  pendingLabel?: string;
  variant?: "default" | "primary" | "danger";
  className?: string;
  title?: string;
}) {
  const { pending } = useFormStatus();
  const variantClass =
    variant === "primary" ? "btn-primary" : variant === "danger" ? "btn-danger" : "";
  return (
    <button
      type="submit"
      title={title}
      disabled={pending}
      className={`btn ${variantClass} ${className}`}
      aria-busy={pending}
    >
      {pending ? (pendingLabel ?? "Working…") : children}
    </button>
  );
}
