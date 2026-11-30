import Link from "next/link";
import type { AlertStatus, IncidentStatus, Severity } from "@/lib/types";
import { ALERT_STATUS_META, SEVERITY_META, STATUS_META } from "@/lib/format";

export function SeverityBadge({ severity, className = "" }: { severity: Severity; className?: string }) {
  const meta = SEVERITY_META[severity] ?? SEVERITY_META.info;
  return (
    <span className={`badge ${meta.badge} ${className}`}>
      <span aria-hidden className={`h-1.5 w-1.5 rounded-full ${meta.dot}`} />
      {meta.label}
    </span>
  );
}

export function IncidentStatusBadge({ status }: { status: IncidentStatus }) {
  const meta = STATUS_META[status] ?? STATUS_META.open;
  return (
    <span className={`badge ${meta.badge}`}>
      <span aria-hidden className={`h-1.5 w-1.5 rounded-full ${meta.dot}`} />
      {meta.label}
    </span>
  );
}

export function AlertStatusBadge({ status }: { status: AlertStatus }) {
  const meta = ALERT_STATUS_META[status] ?? ALERT_STATUS_META.firing;
  return <span className={`badge ${meta.badge}`}>{meta.label}</span>;
}

export function Panel({
  children,
  className = "",
  id,
  as: Tag = "section",
}: {
  children: React.ReactNode;
  className?: string;
  id?: string;
  as?: "section" | "div" | "article";
}) {
  return (
    <Tag id={id} className={`panel scroll-mt-24 ${className}`}>
      {children}
    </Tag>
  );
}

export function PanelHead({
  title,
  subtitle,
  action,
}: {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    <div className="panel-head flex-wrap">
      <div className="min-w-0 flex-1">
        <h2 className="type-section truncate">{title}</h2>
        {subtitle ? <p className="mt-1 line-clamp-2 text-[11px] leading-snug text-fog">{subtitle}</p> : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}

export function Stat({
  label,
  value,
  hint,
  tone = "default",
  emphasis = false,
  className = "",
}: {
  label: string;
  value: React.ReactNode;
  hint?: React.ReactNode;
  tone?: "default" | "mint" | "crit" | "warn";
  emphasis?: boolean;
  className?: string;
}) {
  const toneClass =
    tone === "mint" ? "text-mint" : tone === "crit" ? "text-crit" : tone === "warn" ? "text-warn" : "text-chalk";
  return (
    <div
      className={`min-w-0 rounded-[var(--radius-card)] border px-4 py-3.5 ${
        emphasis ? "border-mint/25 bg-raise" : "border-line bg-panel"
      } ${className}`}
    >
      <p className="micro truncate">{label}</p>
      <p className={`metric mt-2 text-[26px] font-medium tracking-tight ${toneClass}`}>{value}</p>
      {hint ? <p className="mt-2 text-[11px] leading-snug text-fog">{hint}</p> : null}
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
  icon = "dot",
  compact = false,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
  icon?: "dot" | "check";
  compact?: boolean;
}) {
  return (
    <div
      className={`flex flex-col items-center justify-center text-center ${
        compact ? "gap-1.5 px-4 py-7" : "gap-2 px-6 py-14"
      }`}
    >
      <div
        aria-hidden
        className={`flex items-center justify-center rounded-full border border-line bg-raise text-fog ${
          compact ? "mb-0.5 h-8 w-8" : "mb-1 h-10 w-10"
        }`}
      >
        <svg
          width={compact ? 14 : 18}
          height={compact ? 14 : 18}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.7"
        >
          {icon === "check" ? (
            <path d="M5 13l4 4L19 7" strokeLinecap="round" strokeLinejoin="round" />
          ) : (
            <path d="M7 12h10" strokeLinecap="round" />
          )}
        </svg>
      </div>
      <p className={`font-medium text-chalk ${compact ? "text-[12.5px]" : "text-[14px]"}`}>{title}</p>
      <p className={`max-w-sm leading-relaxed text-fog ${compact ? "text-[11.5px]" : "text-[12px]"}`}>
        {description}
      </p>
      {action ? <div className="mt-2">{action}</div> : null}
    </div>
  );
}

export function ConfidenceMeter({
  score,
  compact = false,
  hideValue = false,
}: {
  score: number;
  compact?: boolean;
  hideValue?: boolean;
}) {
  const segments = 10;
  const filled = Math.round(score / 10);
  const tone = score >= 80 ? "bg-mint" : score >= 60 ? "bg-info" : "bg-warn";
  return (
    <div className={compact ? "flex items-center gap-2" : "space-y-2"}>
      <div className="flex items-end gap-1" aria-hidden>
        {Array.from({ length: segments }).map((_, index) => (
          <span
            key={index}
            className={`w-1.5 rounded-sm ${index < filled ? tone : "bg-line"}`}
            style={{ height: 6 + index * 1.6 }}
          />
        ))}
      </div>
      {hideValue ? null : (
        <div className={compact ? "mono text-[12px] text-chalk" : "flex items-baseline gap-2"}>
          <span className={compact ? "" : "metric text-[24px] text-chalk"}>{score}%</span>
          {!compact && <span className="text-[11px] text-fog">confidence</span>}
        </div>
      )}
    </div>
  );
}

export function Sparkline({
  values,
  width = 120,
  height = 28,
  color = "var(--color-mint)",
}: {
  values: number[];
  width?: number;
  height?: number;
  color?: string;
}) {
  const max = Math.max(1, ...values);
  const step = values.length > 1 ? width / (values.length - 1) : width;
  const points = values.map((v, i) => `${(i * step).toFixed(1)},${(height - (v / max) * (height - 4) - 2).toFixed(1)}`);
  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className="max-w-full"
      aria-hidden
      focusable="false"
    >
      <polyline
        points={points.join(" ")}
        fill="none"
        stroke={color}
        strokeWidth="1.5"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function KeyValue({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="micro">{label}</dt>
      <dd className="mt-1 text-[12.5px] leading-relaxed break-words text-mist">{value}</dd>
    </div>
  );
}

export function IncidentLink({ id, title }: { id: string; title?: string | null }) {
  return (
    <Link href={`/incidents/${id}`} className="mono text-[11px] text-info transition-colors hover:text-chalk">
      {id}
      {title ? <span className="ml-1.5 font-sans text-[11px] text-fog">· {title}</span> : null}
    </Link>
  );
}

export function SourceTag({ source }: { source: string }) {
  return <span className="chip">{source}</span>;
}
