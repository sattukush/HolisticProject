export interface User {
  id: number;
  full_name: string;
  email: string;
  role: "analyst" | "lead_secops";
}

export interface TelemetryEvent {
  id: number;
  timestamp: string;
  source_ip: string;
  username: string;
  service: string;
  method: string;
  path: string;
  status_code: number;
  bytes_sent: number;
  user_agent: string;
  geo_country: string;
  entropy: number;
  risk_score: number;
  severity: "CRITICAL" | "HIGH" | "MEDIUM" | "LOW";
  signals: string[];
  mitre_techniques: string[];
  is_anomaly: boolean;
}

export interface BlocklistEntry {
  id: number;
  ip_address: string;
  reason: string;
  added_by: string;
  created_at: string;
}

export interface Incident {
  id: number;
  title: string;
  source_ip: string;
  severity: string;
  mitre_technique: string;
  status: "open" | "investigating" | "contained" | "resolved";
  assigned_to: string;
  notes: string;
  created_at: string;
}

export interface AuditLog {
  id: number;
  actor_email: string;
  action: string;
  target: string;
  detail: string;
  created_at: string;
}

export interface DashboardPayload {
  metrics: {
    total_events: number;
    anomalies_detected: number;
    open_incidents: number;
    quarantined_ips: number;
    severity_counts: Record<string, number>;
    mitre_heatmap: { technique: string; hits: number }[];
  };
  events: TelemetryEvent[];
  blocklist: BlocklistEntry[];
  incidents: Incident[];
  audit_logs: AuditLog[];
}
