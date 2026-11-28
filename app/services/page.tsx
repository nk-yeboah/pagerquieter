import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState, Panel, PanelHead, SeverityBadge, Sparkline } from "@/components/ui";
import { fmtRelative, fmtTime } from "@/lib/format";
import { getServiceHealth } from "@/lib/queries";
import type { ServiceHealth } from "@/lib/queries";

export const metadata: Metadata = {
  title: "Service health",
  description:
    "Service status derived from alerts firing in the demo window, plus the dependency map the correlation engine uses to explain cross-service incidents.",
};

const STATUS_LABEL: Record<ServiceHealth["status"], { label: string; className: string; dot: string }> = {
  critical: { label: "critical", className: "border-crit/30 bg-crit/10 text-crit", dot: "bg-crit" },
  degraded: { label: "degraded", className: "border-warn/30 bg-warn/10 text-warn", dot: "bg-warn" },
  healthy: { label: "healthy", className: "border-ok/25 bg-ok/10 text-ok", dot: "bg-ok" },
};

const NODE_POS: Record<string, { x: number; y: number }> = {
  "checkout-api": { x: 40, y: 104 },
  "payments-service": { x: 296, y: 32 },
  "inventory-service": { x: 596, y: 56 },
  "search-api": { x: 716, y: 196 },
  "user-service": { x: 40, y: 256 },
  "notification-worker": { x: 296, y: 276 },
  "database-primary": { x: 400, y: 172 },
  "cdn-edge": { x: 700, y: 24 },
};

function DependencyMap({
  services,
  dependencies,
}: {
  services: ServiceHealth[];
  dependencies: { from: string; to: string }[];
}) {
  const byName = new Map(services.map((s) => [s.name, s]));
  const W = 890;
  const H = 340;
  const nodeW = 138;
  const nodeH = 42;
  const center = (name: string) => {
    const pos = NODE_POS[name];
    return { x: pos.x + nodeW / 2, y: pos.y + nodeH / 2 };
  };

  const edges = dependencies.map((edge) => {
    const from = center(edge.from);
    const to = center(edge.to);
    const mx = (from.x + to.x) / 2;
    const my = (from.y + to.y) / 2 - 24;
    return { ...edge, d: `M ${from.x} ${from.y} Q ${mx} ${my} ${to.x} ${to.y}` };
  });

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full min-w-[640px]" role="img" aria-label="Service dependency map">
      <defs>
        <marker id="arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto">
          <path d="M0 0 L8 4 L0 8 z" fill="var(--color-line)" />
        </marker>
      </defs>

      {[80, 190, 300].map((y) => (
        <line key={y} x1="20" x2={W - 20} y1={y} y2={y} stroke="var(--color-line-soft)" strokeDasharray="2 6" />
      ))}

      {edges.map((edge) => {
        const target = byName.get(edge.to);
        const degraded = target ? target.status !== "healthy" : false;
        return (
          <path
            key={`${edge.from}-${edge.to}`}
            d={edge.d}
            fill="none"
            stroke={degraded ? "var(--color-crit)" : "var(--color-line)"}
            strokeWidth={degraded ? 1.6 : 1.1}
            strokeDasharray={degraded ? "4 3" : undefined}
            markerEnd="url(#arrow)"
            opacity={degraded ? 0.85 : 0.9}
          />
        );
      })}

      {services.map((service) => {
        const pos = NODE_POS[service.name];
        if (!pos) return null;
        const status = STATUS_LABEL[service.status];
        const stroke =
          service.status === "critical" ? "#ff5f5f" : service.status === "degraded" ? "#f7b955" : "#2a3944";
        return (
          <g key={service.name}>
            <rect
              x={pos.x}
              y={pos.y}
              width={nodeW}
              height={nodeH}
              rx="8"
              fill="var(--color-panel)"
              stroke={stroke}
              strokeOpacity={service.status === "healthy" ? 0.7 : 0.9}
            />
            <circle
              cx={pos.x + 12}
              cy={pos.y + 14}
              r="3"
              fill={service.status === "critical" ? "#ff5f5f" : service.status === "degraded" ? "#f7b955" : "#4ade80"}
            />
            <text
              x={pos.x + 22}
              y={pos.y + 18}
              fontSize="10.5"
              fill="var(--color-chalk)"
              fontFamily="var(--font-mono)"
            >
              {service.name}
            </text>
            <text x={pos.x + 12} y={pos.y + 32} fontSize="8.5" fill="var(--color-fog)" fontFamily="var(--font-mono)">
              {service.tier} · {status.label} · {service.alerts_24h} alerts
            </text>
          </g>
        );
      })}

      <g opacity="0.85">
        <rect
          x="540"
          y="276"
          width="150"
          height="38"
          rx="8"
          fill="var(--color-void)"
          stroke="var(--color-line)"
          strokeDasharray="4 3"
        />
        <text x="552" y="292" fontSize="9.5" fill="var(--color-mist)" fontFamily="var(--font-mono)">
          queue:notifications
        </text>
        <text x="552" y="304" fontSize="8" fill="var(--color-fog)" fontFamily="var(--font-mono)">
          shared async dependency
        </text>
        <path
          d="M 434 276 Q 480 250 552 292"
          fill="none"
          stroke="var(--color-line)"
          strokeDasharray="4 3"
          markerEnd="url(#arrow)"
        />
        <path
          d="M 178 276 Q 300 230 552 296"
          fill="none"
          stroke="var(--color-line)"
          strokeDasharray="4 3"
          markerEnd="url(#arrow)"
        />
      </g>
    </svg>
  );
}

export default async function ServicesPage() {
  const { services, dependencies, anchor } = await getServiceHealth();
  const counts = {
    critical: services.filter((s) => s.status === "critical").length,
    degraded: services.filter((s) => s.status === "degraded").length,
    healthy: services.filter((s) => s.status === "healthy").length,
  };

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="micro">service catalogue · dependency-aware</p>
          <h1 className="mt-1 text-[24px] leading-tight font-semibold tracking-tight text-chalk lg:text-[27px]">
            Service health
          </h1>
          <p className="mt-1 max-w-2xl text-[13px] leading-relaxed text-fog">
            Status derived from alerts firing in the last hour, plus the dependency edges the correlation engine uses
            to explain cross-service incidents.
          </p>
        </div>
        <div className="flex gap-2">
          {(["critical", "degraded", "healthy"] as const).map((status) => (
            <div key={status} className="panel px-3 py-2">
              <p className="micro flex items-center gap-1.5">
                <span className={`h-1.5 w-1.5 rounded-full ${STATUS_LABEL[status].dot}`} />
                {status}
              </p>
              <p className="mono text-[18px] text-chalk">{counts[status]}</p>
            </div>
          ))}
        </div>
      </header>

      <Panel>
        <PanelHead
          title="Dependency map"
          subtitle="Arrows point at dependencies; dashed red edges touch a degraded component"
          action={<span className="micro hidden sm:block">{dependencies.length} service edges</span>}
        />
        <div className="hidden overflow-x-auto px-3 py-3 md:block">
          <DependencyMap services={services} dependencies={dependencies} />
        </div>
        <div className="space-y-2 px-3 py-3 md:hidden">
          {services.map((service) => {
            const status = STATUS_LABEL[service.status];
            return (
              <div key={service.id} className="rounded-lg border border-line bg-void/40 px-2.5 py-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="mono text-[11.5px] text-chalk">{service.name}</span>
                  <span className={`badge ${status.className}`}>
                    <span className={`h-1.5 w-1.5 rounded-full ${status.dot}`} />
                    {status.label}
                  </span>
                </div>
                <p className="mono mt-1 text-[9.5px] leading-relaxed text-fog">
                  {service.dependencies.length
                    ? `depends on ${service.dependencies.join(", ")}`
                    : "no internal dependencies"}
                </p>
              </div>
            );
          })}
        </div>
        <div className="border-t border-line-soft px-4 py-2.5 text-[11px] leading-relaxed text-fog">
          Shared dependencies are the strongest correlation signal: when checkout-api, payments-service and
          inventory-service degrade together, database-primary is the common edge.
        </div>
      </Panel>

      {services.length === 0 ? (
        <Panel>
          <EmptyState title="No services registered" description="Seed the demo data to populate the catalogue." />
        </Panel>
      ) : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {services.map((service) => {
            const status = STATUS_LABEL[service.status];
            const errorPct = Math.min(100, (service.current_error_rate / 10) * 100);
            const latencyPct = Math.min(100, (service.current_p99_ms / 6000) * 100);
            const saturationPct = Math.min(100, service.saturation);
            return (
              <Panel key={service.id} className="flex flex-col">
                <div className="flex flex-wrap items-start justify-between gap-2 px-4 pt-3.5">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <h2 className="mono truncate text-[13.5px] text-chalk">{service.name}</h2>
                      <span className={`badge ${status.className}`}>
                        <span className={`h-1.5 w-1.5 rounded-full ${status.dot}`} />
                        {status.label}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[11px] text-fog">
                      {service.tier} · {service.owner_team}
                    </p>
                    <p className="mt-1 text-[11.5px] leading-snug text-mist">{service.description}</p>
                  </div>
                  <div className="shrink-0 text-right">
                    <Sparkline values={service.trend} color={service.status === "healthy" ? "var(--color-mint)" : "var(--color-warn)"} />
                    <p className="mono text-[9px] text-fog">alerts / 2h</p>
                  </div>
                </div>

                <div className="mt-3 space-y-2 px-4">
                  {[
                    { label: "error rate", display: `${service.current_error_rate.toFixed(2)}%`, pct: errorPct, tone: "bg-crit" },
                    { label: "p99 latency", display: `${Math.round(service.current_p99_ms)}ms`, pct: latencyPct, tone: "bg-info" },
                    { label: "saturation", display: `${Math.round(service.saturation)}%`, pct: saturationPct, tone: "bg-warn" },
                  ].map((metric) => (
                    <div key={metric.label}>
                      <div className="flex items-baseline justify-between">
                        <span className="micro">{metric.label}</span>
                        <span className="mono text-[10.5px] text-mist">{metric.display}</span>
                      </div>
                      <div className="mt-1 h-1 overflow-hidden rounded-full bg-line-soft">
                        <div className={`h-full rounded-full ${metric.tone} opacity-80`} style={{ width: `${Math.max(2, metric.pct)}%` }} />
                      </div>
                    </div>
                  ))}
                </div>

                <div className="mt-3 flex flex-wrap gap-1.5 px-4">
                  {service.dependencies.length === 0 ? (
                    <span className="mono text-[10px] text-fog">no internal dependencies</span>
                  ) : (
                    service.dependencies.map((dep) => (
                      <span
                        key={dep}
                        className={`mono rounded border px-1.5 py-0.5 text-[9.5px] ${
                          dep.startsWith("queue:")
                            ? "border-line bg-void/60 text-fog"
                            : "border-line bg-void/60 text-mist"
                        }`}
                      >
                        → {dep}
                      </span>
                    ))
                  )}
                </div>

                <div className="mt-auto flex items-center justify-between gap-2 border-t border-line-soft px-4 py-2.5">
                  <div className="min-w-0">
                    <p className="text-[10.5px] text-fog">
                      {service.alerts_24h} alerts · {service.critical_alerts_24h} critical ·{" "}
                      {service.last_alert_at ? `last ${fmtRelative(service.last_alert_at, anchor)}` : "quiet"}
                    </p>
                    {service.open_incidents.length > 0 ? (
                      <Link
                        href={`/incidents/${service.open_incidents[0].id}`}
                        className="mono block truncate text-[10.5px] text-crit hover:text-chalk"
                      >
                        {service.open_incidents[0].id} · {service.open_incidents[0].title}
                      </Link>
                    ) : (
                      <span className="mono text-[10.5px] text-ok">no open incident</span>
                    )}
                  </div>
                  <Link href={`/alerts?service=${encodeURIComponent(service.name)}`} className="btn px-2 py-1 text-[11px]">
                    alerts
                  </Link>
                </div>
              </Panel>
            );
          })}
        </div>
      )}

      <Panel>
        <PanelHead title="Recent service activity" subtitle="Firing alerts now in scope" />
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-left">
            <thead>
              <tr className="border-b border-line-soft">
                {["service", "status", "firing", "24h alerts", "open incident", "last alert"].map((header) => (
                  <th key={header} scope="col" className="micro px-4 py-2 font-normal">
                    {header}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {services
                .slice()
                .sort((a, b) => b.firing_alerts - a.firing_alerts)
                .map((service) => (
                  <tr key={service.id} className="border-b border-line-soft last:border-0">
                    <td className="mono px-4 py-2 text-[11.5px] text-mist">{service.name}</td>
                    <td className="px-4 py-2">
                      <span className={`badge ${STATUS_LABEL[service.status].className}`}>{service.status}</span>
                    </td>
                    <td className="mono px-4 py-2 text-[11.5px] text-chalk">{service.firing_alerts}</td>
                    <td className="mono px-4 py-2 text-[11.5px] text-mist">{service.alerts_24h}</td>
                    <td className="px-4 py-2 text-[11.5px]">
                      {service.open_incidents.length ? (
                        <Link href={`/incidents/${service.open_incidents[0].id}`} className="mono text-info hover:text-chalk">
                          {service.open_incidents[0].id}
                        </Link>
                      ) : (
                        <span className="text-fog">—</span>
                      )}
                    </td>
                    <td className="mono px-4 py-2 text-[11px] text-fog">
                      {service.last_alert_at ? `${fmtTime(service.last_alert_at)} UTC` : "—"}
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </Panel>

      <div className="grid gap-3 md:grid-cols-2">
        <Panel>
          <PanelHead title="Shared dependencies" subtitle="Where one failure becomes many pages" />
          <div className="space-y-2 px-4 py-3">
            {["database-primary", "queue:notifications", "cdn-edge"].map((dep) => {
              const dependents = services.filter((s) => s.dependencies.includes(dep));
              return (
                <div key={dep} className="rounded-md border border-line bg-void/40 px-3 py-2">
                  <div className="flex items-center justify-between">
                    <span className="mono text-[11px] text-mist">{dep}</span>
                    <span className="mono text-[10px] text-fog">{dependents.length} dependents</span>
                  </div>
                  <p className="mt-0.5 text-[10.5px] text-fog">{dependents.map((d) => d.name).join(", ") || "—"}</p>
                </div>
              );
            })}
          </div>
        </Panel>
        <Panel>
          <PanelHead title="Open incidents by service" />
          <div className="divide-y divide-line-soft">
            {services
              .filter((s) => s.open_incidents.length)
              .map((service) => (
                <Link
                  key={service.id}
                  href={`/incidents/${service.open_incidents[0].id}`}
                  className="row-hover flex items-center justify-between gap-2 px-4 py-2.5"
                >
                  <div>
                    <p className="mono text-[11.5px] text-mist">{service.name}</p>
                    <p className="text-[10.5px] text-fog">{service.open_incidents[0].title}</p>
                  </div>
                  <SeverityBadge severity={service.open_incidents[0].severity} />
                </Link>
              ))}
            {services.every((s) => s.open_incidents.length === 0) ? (
              <p className="px-4 py-6 text-[12px] text-fog">No open incidents across the catalogue.</p>
            ) : null}
          </div>
        </Panel>
      </div>
    </div>
  );
}
