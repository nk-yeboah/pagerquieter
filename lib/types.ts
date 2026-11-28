export type Severity = "critical" | "warning" | "info";
export type AlertStatus = "firing" | "acknowledged" | "resolved" | "suppressed";
export type IncidentStatus = "open" | "acknowledged" | "mitigated" | "resolved";

export type ServiceRecord = {
  id: number;
  name: string;
  tier: string;
  owner_team: string;
  environment: string;
  description: string;
  dependencies: string[];
  baseline_error_rate: number;
  baseline_p99_ms: number;
  baseline_saturation: number;
};

export type AlertRecord = {
  id: number;
  title: string;
  severity: Severity;
  service_id: number;
  service_name: string;
  status: AlertStatus;
  fired_at: string;
  resolved_at: string | null;
  alert_source: string;
  raw_message: string;
  metric_name: string | null;
  metric_value: number | null;
  threshold: number | null;
  tags: string[];
  rule_name: string | null;
  fingerprint: string | null;
  endpoint: string | null;
  deployment: string | null;
  region: string | null;
};

export type IncidentRecord = {
  id: string;
  title: string;
  status: IncidentStatus;
  severity: Severity;
  started_at: string;
  resolved_at: string | null;
  acknowledged_at: string | null;
  acknowledged_by: string | null;
  root_cause_hypothesis: string;
  confidence_score: number;
  affected_services: string[];
  recommended_action: string;
  user_impact: string;
  evidence: EvidenceItem[];
  checklist: string[];
  correlation_summary: string;
  primary_alert_id: number | null;
  created_by: string;
  suppressed_count: number;
};

export type EvidenceItem = {
  alertId: number;
  service: string;
  title: string;
  detail: string;
  firedAt: string;
};

export type LinkedAlert = AlertRecord & {
  correlation_reason: string;
  similarity_score: number;
  signals: { label: string; points: number }[];
  is_primary: boolean;
};

export type TimelineEvent = {
  id: number;
  incident_id: string;
  timestamp: string;
  event_type: string;
  description: string;
  actor: string;
};

export type OnCallShift = {
  id: number;
  engineer_name: string;
  role: string;
  start_time: string;
  end_time: string;
  team: string;
  contact: string;
};

export type NotificationRecord = {
  id: number;
  alert_id: number;
  incident_id: string | null;
  channel: string;
  recipient: string;
  sent_at: string;
  status: "sent" | "suppressed";
  suppressed_reason: string | null;
};

export type SimulationRun = {
  id: number;
  scenario: string;
  started_at: string;
  alert_count: number;
  incident_id: string | null;
  summary: string;
};

export type AlertWithLink = AlertRecord & {
  incident_id: string | null;
  incident_title: string | null;
  incident_status: IncidentStatus | null;
  similarity_score: number | null;
  correlation_reason: string | null;
};

export const severityRank: Record<Severity, number> = {
  critical: 0,
  warning: 1,
  info: 2,
};
