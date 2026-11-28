import type { AlertStatus, IncidentStatus, Severity } from "./types";

export const SEVERITY_META: Record<
  Severity,
  { label: string; badge: string; dot: string; text: string; bar: string }
> = {
  critical: {
    label: "Critical",
    badge: "border-crit/30 bg-crit/10 text-crit",
    dot: "bg-crit",
    text: "text-crit",
    bar: "bg-crit",
  },
  warning: {
    label: "Warning",
    badge: "border-warn/30 bg-warn/10 text-warn",
    dot: "bg-warn",
    text: "text-warn",
    bar: "bg-warn",
  },
  info: {
    label: "Info",
    badge: "border-info/30 bg-info/10 text-info",
    dot: "bg-info",
    text: "text-info",
    bar: "bg-info",
  },
};

export const STATUS_META: Record<IncidentStatus, { label: string; badge: string; dot: string }> = {
  open: { label: "Open", badge: "border-crit/30 bg-crit/10 text-crit", dot: "bg-crit" },
  acknowledged: {
    label: "Acknowledged",
    badge: "border-warn/30 bg-warn/10 text-warn",
    dot: "bg-warn",
  },
  mitigated: {
    label: "Mitigated",
    badge: "border-info/30 bg-info/10 text-info",
    dot: "bg-info",
  },
  resolved: {
    label: "Resolved",
    badge: "border-ok/25 bg-ok/10 text-ok",
    dot: "bg-ok",
  },
};

export const ALERT_STATUS_META: Record<AlertStatus, { label: string; badge: string }> = {
  firing: { label: "Firing", badge: "border-crit/30 bg-crit/10 text-crit" },
  acknowledged: { label: "Acked", badge: "border-warn/30 bg-warn/10 text-warn" },
  resolved: { label: "Resolved", badge: "border-ok/25 bg-ok/10 text-ok" },
  suppressed: { label: "Suppressed", badge: "border-line bg-raise text-fog" },
};

const pad = (n: number) => String(n).padStart(2, "0");

/** HH:MM:SS in UTC — the demo timeline is anchored to UTC. */
export function fmtTime(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
}

export function fmtDateTime(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${months[d.getUTCMonth()]} ${d.getUTCDate()}, ${fmtTime(iso)} UTC`;
}

export function fmtRelative(iso: string | null, anchor: number): string {
  if (!iso) return "—";
  const diff = Math.max(0, anchor - new Date(iso).getTime());
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  const rem = mins % 60;
  if (hours < 24) return rem ? `${hours}h ${rem}m ago` : `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ${hours % 24}h ago`;
}

export function fmtMinutes(mins: number | null): string {
  if (mins === null || Number.isNaN(mins)) return "—";
  if (mins < 1) return "<1m";
  if (mins < 60) return `${Math.round(mins)}m`;
  const h = Math.floor(mins / 60);
  const m = Math.round(mins % 60);
  return m ? `${h}h ${m}m` : `${h}h`;
}

export function minutesBetween(a: string, b: string): number {
  return (new Date(b).getTime() - new Date(a).getTime()) / 60000;
}

export function fmtMetric(value: number | null, threshold: number | null, unit = ""): string {
  if (value === null) return "—";
  const shown = Number.isInteger(value) ? value.toString() : value.toFixed(1);
  if (threshold === null) return `${shown}${unit}`;
  return `${shown}${unit} / ${threshold}${unit}`;
}

export function fmtCount(n: number): string {
  return new Intl.NumberFormat("en-US").format(n);
}

export function titleCase(value: string): string {
  return value
    .replace(/[_-]+/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .trim();
}
