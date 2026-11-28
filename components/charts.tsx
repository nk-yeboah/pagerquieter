import { SEVERITY_META } from "@/lib/format";
import type { Severity } from "@/lib/types";

type Bucket = { label: string; total: number; critical: number; warning: number; info: number; prevented?: number };

/** 24-hour stacked alert volume. */
export function AlertVolumeChart({ data }: { data: Bucket[] }) {
  const W = 760;
  const H = 190;
  const padL = 26;
  const padB = 20;
  const padT = 8;
  const max = Math.max(4, ...data.map((d) => d.total));
  const barW = ((W - padL - 8) / data.length) * 0.62;
  const gap = (W - padL - 8) / data.length;
  const scale = (v: number) => ((H - padB - padT) * v) / max;

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-[190px] w-full max-w-full" role="img" aria-label="Alerts fired per hour, stacked by severity">
      {[0, 0.5, 1].map((ratio) => {
        const y = H - padB - (H - padB - padT) * ratio;
        return (
          <g key={ratio}>
            <line x1={padL} x2={W - 4} y1={y} y2={y} stroke="var(--color-line-soft)" strokeDasharray="2 4" />
            <text x={0} y={y + 3} fontSize="9" fill="var(--color-fog)" fontFamily="var(--font-mono)">
              {Math.round(max * ratio)}
            </text>
          </g>
        );
      })}
      {data.map((bucket, index) => {
        const x = padL + index * gap + (gap - barW) / 2;
        let y = H - padB;
        const parts: { value: number; severity: Severity }[] = [
          { value: bucket.info, severity: "info" },
          { value: bucket.warning, severity: "warning" },
          { value: bucket.critical, severity: "critical" },
        ];
        return (
          <g key={bucket.label}>
            {parts.map((part) => {
              if (part.value <= 0) return null;
              const h = Math.max(1.5, scale(part.value));
              y -= h;
              return (
                <rect
                  key={part.severity}
                  x={x}
                  y={y}
                  width={barW}
                  height={h}
                  rx="1"
                  fill={
                    part.severity === "critical"
                      ? "var(--color-crit)"
                      : part.severity === "warning"
                        ? "var(--color-warn)"
                        : "var(--color-info)"
                  }
                  opacity={0.9}
                >
                  <title>{`${bucket.label} · ${bucket.total} alerts (${bucket.critical} critical / ${bucket.warning} warning / ${bucket.info} info)`}</title>
                </rect>
              );
            })}
            {index % 4 === 0 ? (
              <text
                x={x + barW / 2}
                y={H - 6}
                fontSize="9"
                fill="var(--color-fog)"
                textAnchor="middle"
                fontFamily="var(--font-mono)"
              >
                {bucket.label}
              </text>
            ) : null}
          </g>
        );
      })}
      <text x={W - 4} y={H - 6} fontSize="9" fill="var(--color-fog)" textAnchor="end" fontFamily="var(--font-mono)">
        UTC
      </text>
    </svg>
  );
}

/** Pages prevented per hour. */
export function PreventedChart({ data }: { data: Bucket[] }) {
  const W = 760;
  const H = 150;
  const padB = 18;
  const max = Math.max(1, ...data.map((d) => d.prevented ?? 0));
  const gap = (W - 8) / data.length;
  const barW = gap * 0.56;

  const points = data.map((d, index) => {
    const x = index * gap + gap / 2;
    const y = H - padB - ((d.prevented ?? 0) / max) * (H - padB - 8);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-[150px] w-full max-w-full" role="img" aria-label="Duplicate pages prevented per hour">
      <defs>
        <linearGradient id="prevented-fill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="var(--color-mint)" stopOpacity="0.28" />
          <stop offset="100%" stopColor="var(--color-mint)" stopOpacity="0" />
        </linearGradient>
      </defs>
      {[0, 0.5, 1].map((ratio) => {
        const y = H - padB - (H - padB - 8) * ratio;
        return <line key={ratio} x1="0" x2={W} y1={y} y2={y} stroke="var(--color-line-soft)" strokeDasharray="2 4" />;
      })}
      <polygon points={`0,${H - padB} ${points.join(" ")} ${W},${H - padB}`} fill="url(#prevented-fill)" />
      <polyline points={points.join(" ")} fill="none" stroke="var(--color-mint)" strokeWidth="1.6" />
      {data.map((bucket, index) => {
        if (!bucket.prevented) return null;
        return (
          <rect
            key={bucket.label}
            x={index * gap + (gap - barW) / 2}
            y={H - padB - (bucket.prevented / max) * (H - padB - 8)}
            width={barW}
            height={(bucket.prevented / max) * (H - padB - 8)}
            fill="var(--color-mint)"
            opacity="0.26"
            rx="1"
          >
            <title>{`${bucket.label} · ${bucket.prevented} duplicate pages suppressed`}</title>
          </rect>
        );
      })}
      {data.map((bucket, index) =>
        index % 4 === 0 ? (
          <text
            key={`label-${bucket.label}`}
            x={index * gap + gap / 2}
            y={H - 4}
            fontSize="9"
            fill="var(--color-fog)"
            textAnchor="middle"
            fontFamily="var(--font-mono)"
          >
            {bucket.label}
          </text>
        ) : null,
      )}
    </svg>
  );
}

export function DuplicateRateChart({ data }: { data: Bucket[] }) {
  const W = 760;
  const H = 130;
  const padL = 30;
  const padB = 18;
  const points = data.map((d, index) => {
    const fired = d.total > 0;
    const rate = fired ? Math.round(((d.prevented ?? 0) / d.total) * 100) : null;
    const x = padL + (index / Math.max(1, data.length - 1)) * (W - padL - 8);
    const y = H - padB - (Math.min(100, rate ?? 0) / 100) * (H - padB - 8);
    return { x, y, rate, fired, label: d.label };
  });

  // Hours with no traffic are genuine gaps, so the line breaks instead of dropping to zero.
  const segments: string[] = [];
  let run: string[] = [];
  for (const point of points) {
    if (point.fired) {
      run.push(`${point.x},${point.y}`);
    } else {
      if (run.length > 1) segments.push(run.join(" "));
      run = [];
    }
  }
  if (run.length > 1) segments.push(run.join(" "));

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-[130px] w-full max-w-full" role="img" aria-label="Duplicate alert rate over time">
      {[0, 50, 100].map((rate) => {
        const y = H - padB - (rate / 100) * (H - padB - 8);
        return (
          <g key={rate}>
            <line x1={padL} x2={W} y1={y} y2={y} stroke="var(--color-line-soft)" strokeDasharray="2 4" />
            <text
              x={padL - 6}
              y={y + 3}
              fontSize="8"
              textAnchor="end"
              fill="var(--color-fog)"
              fontFamily="var(--font-mono)"
            >
              {rate}%
            </text>
          </g>
        );
      })}
      {segments.map((segment) => (
        <polyline key={segment} points={segment} fill="none" stroke="var(--color-info)" strokeWidth="1.5" />
      ))}
      {points.map((point) =>
        point.fired ? (
          <circle key={point.label} cx={point.x} cy={point.y} r="2" fill="var(--color-info)">
            <title>{`${point.label} UTC · ${point.rate}% duplicate rate`}</title>
          </circle>
        ) : null,
      )}
    </svg>
  );
}

export function HorizontalBars({
  items,
  accent = "mint",
  valueSuffix = "",
}: {
  items: { label: string; value: number; note?: string; color?: string }[];
  accent?: "mint" | "info" | "warn" | "crit";
  valueSuffix?: string;
}) {
  const max = Math.max(1, ...items.map((i) => i.value));
  const color =
    accent === "info" ? "var(--color-info)" : accent === "warn" ? "var(--color-warn)" : accent === "crit" ? "var(--color-crit)" : "var(--color-mint)";
  return (
    <div className="space-y-2.5">
      {items.map((item) => (
        <div key={item.label} className="group">
          <div className="flex items-baseline justify-between gap-3">
            <span className="mono truncate text-[11.5px] text-mist">{item.label}</span>
            <span className="mono shrink-0 text-[11px] text-fog">
              {item.value}
              {valueSuffix}
              {item.note ? <span className="ml-2 text-fog">{item.note}</span> : null}
            </span>
          </div>
          <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-line-soft">
            <div
              className="h-full rounded-full opacity-80 transition-all group-hover:opacity-100"
              style={{ width: `${Math.max(2, (item.value / max) * 100)}%`, background: item.color ?? color }}
            />
          </div>
        </div>
      ))}
    </div>
  );
}

export function SeverityLegend() {
  return (
    <div className="flex items-center gap-3">
      {(["critical", "warning", "info"] as Severity[]).map((severity) => (
        <span key={severity} className="flex items-center gap-1.5 text-[10px] text-fog">
          <span className={`h-1.5 w-1.5 rounded-full ${SEVERITY_META[severity].dot}`} />
          {SEVERITY_META[severity].label}
        </span>
      ))}
    </div>
  );
}

/** Correlated vs. uncorrelated acknowledgement comparison. */
export function CorrelationCompare({
  pagesSent,
  pagesPrevented,
  alerts,
  incidents,
}: {
  pagesSent: number;
  pagesPrevented: number;
  alerts: number;
  incidents: number;
}) {
  const total = Math.max(pagesSent + pagesPrevented, 1);
  return (
    <div className="space-y-4">
      <div>
        <div className="mb-1 flex items-baseline justify-between">
          <span className="text-[12px] text-mist">With correlation</span>
          <span className="mono text-[12px] text-mint">{pagesSent} pages</span>
        </div>
        <div className="h-2.5 overflow-hidden rounded-full bg-line-soft">
          <div className="h-full rounded-full bg-mint/70" style={{ width: `${(pagesSent / total) * 100}%` }} />
        </div>
      </div>
      <div>
        <div className="mb-1 flex items-baseline justify-between">
          <span className="text-[12px] text-mist">Without correlation</span>
          <span className="mono text-[12px] text-fog">{pagesSent + pagesPrevented} pages</span>
        </div>
        <div className="h-2.5 overflow-hidden rounded-full bg-line-soft">
          <div className="h-full rounded-full bg-crit/40" style={{ width: "100%" }} />
        </div>
      </div>
      <p className="text-[11.5px] leading-relaxed text-fog">
        {alerts} alerts across {incidents} incidents would have produced {pagesSent + pagesPrevented} pages
        without grouping. PagerQuieter sent {pagesSent} and suppressed {pagesPrevented} duplicates.
      </p>
    </div>
  );
}
