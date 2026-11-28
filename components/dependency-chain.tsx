import type { IncidentChain } from "@/lib/insights";
import { SEVERITY_META } from "@/lib/format";

function Arrow({ label }: { label: string }) {
  return (
    <div className="flex shrink-0 items-center justify-center gap-1.5 py-0.5 lg:flex-col lg:px-1">
      <span aria-hidden className="hidden h-px w-5 bg-line lg:block" />
      <span aria-hidden className="text-[13px] text-fog lg:hidden">
        ↓
      </span>
      <span aria-hidden className="hidden text-[13px] text-fog lg:block">
        →
      </span>
      <span className="mono text-[8.5px] uppercase tracking-[0.12em] text-fog">{label}</span>
      <span aria-hidden className="hidden h-px w-5 bg-line lg:block" />
    </div>
  );
}

/** Visual dependency chain: suspected cause → affected services → user impact. */
export function DependencyChain({ chain }: { chain: IncidentChain }) {
  return (
    <div className="flex flex-col items-stretch gap-1 lg:flex-row lg:items-stretch">
      <div className="min-w-0 flex-1 rounded-lg border border-crit/25 bg-crit/[0.06] p-3">
        <p className="mono flex items-center gap-1.5 text-[9px] uppercase tracking-[0.14em] text-crit/90">
          <span className="h-1.5 w-1.5 rounded-full bg-crit" />
          suspected cause
        </p>
        <p className="mono mt-1.5 text-[13px] text-chalk">{chain.root.label}</p>
        <p className="mono mt-0.5 block truncate text-[10px] text-fog" title={chain.root.detail}>
          {chain.root.detail}
        </p>
      </div>

      <Arrow label="blocks" />

      <div className="min-w-0 flex-[1.35] rounded-lg border border-warn/20 bg-warn/[0.045] p-3">
        <p className="mono text-[9px] uppercase tracking-[0.14em] text-warn/90">affected services</p>
        <ul className="mt-1.5 space-y-1">
          {chain.affected.length === 0 ? (
            <li className="text-[11px] text-fog">No downstream services in this cluster.</li>
          ) : (
            chain.affected.map((node) => (
              <li key={node.label} className="flex items-center gap-1.5">
                <span className={`h-1 w-1 shrink-0 rounded-full ${SEVERITY_META[node.severity ?? "warning"].dot}`} />
                <span className="mono truncate text-[10.5px] text-mist">{node.label}</span>
                <span className="mono ml-auto shrink-0 text-[9.5px] text-fog">×{node.count}</span>
              </li>
            ))
          )}
        </ul>
      </div>

      <Arrow label="degrades" />

      <div className="min-w-0 flex-1 rounded-lg border border-line bg-void/50 p-3">
        <p className="mono text-[9px] uppercase tracking-[0.14em] text-info/90">user impact</p>
        <p className="mt-1.5 text-[11px] text-chalk">{chain.impact.label}</p>
        <ul className="mt-1 space-y-0.5">
          {chain.impact.stats.map((stat) => (
            <li key={stat} className="mono text-[10px] leading-snug text-fog">
              {stat}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
