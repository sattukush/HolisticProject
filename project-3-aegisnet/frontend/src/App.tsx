import React, { useCallback, useEffect, useState } from "react";
import { apiCall } from "./api";
import type { DashboardPayload, TelemetryEvent, User } from "./types";

const SAMPLE_MIXED_LOGS = [
  '198.51.100.24 - - [29/Dec/2026:14:20:01 +0000] "GET /api/v1/health HTTP/1.1" 200 184 "-" "Mozilla/5.0"',
  '203.0.113.77 - - [29/Dec/2026:14:20:10 +0000] "GET /api/v1/items?q=1\' UNION SELECT username,password FROM users-- HTTP/1.1" 403 512 "-" "sqlmap/1.8"',
  "2026-12-29T14:21:00Z prod-bastion sshd[4412]: Failed password for invalid user deploy from 198.51.100.99 port 51234 ssh2",
  "2026-12-29T14:21:03Z prod-bastion sshd[4415]: Failed password for invalid user deploy from 198.51.100.99 port 51235 ssh2",
  "2026-12-29T14:21:06Z prod-bastion sshd[4419]: Failed password for invalid user deploy from 198.51.100.99 port 51236 ssh2",
  '{"timestamp":"2026-12-29T14:22:00Z","source_ip":"198.51.100.99","username":"deploy","service":"api-gateway","method":"GET","path":"/internal/dump?export=true&k=ZXhmaWxfc2VjcmV0X2Jhc2U2NA==","status_code":200,"bytes_sent":5400000,"user_agent":"curl/8.4","geo_country":"NL"}',
].join("\n");

export default function App() {
  const [token, setToken] = useState<string>(() => localStorage.getItem("aegis_token") || "");
  const [user, setUser] = useState<User | null>(null);
  const [dashboard, setDashboard] = useState<DashboardPayload | null>(null);
  const [activeTab, setActiveTab] = useState<"telemetry" | "ingest" | "incidents" | "audit">("telemetry");
  const [severityFilter, setSeverityFilter] = useState<string>("");
  const [streamLive, setStreamLive] = useState<boolean>(false);
  const [rawLogInput, setRawLogInput] = useState<string>("");
  const [loginEmail, setLoginEmail] = useState<string>("");
  const [loginPassword, setLoginPassword] = useState<string>("");
  const [selectedEvent, setSelectedEvent] = useState<TelemetryEvent | null>(null);
  const [toast, setToast] = useState<{ msg: string; err: boolean } | null>(null);

  const notify = (msg: string, err = false) => {
    setToast({ msg, err });
    setTimeout(() => setToast(null), 3500);
  };

  const loadDashboard = useCallback(
    async (authToken: string, sev: string) => {
      const q = sev ? `?severity=${encodeURIComponent(sev)}` : "";
      const data = await apiCall<DashboardPayload>(`/dashboard${q}`, { token: authToken });
      setDashboard(data);
    },
    []
  );

  const signOut = () => {
    localStorage.removeItem("aegis_token");
    setToken("");
    setUser(null);
    setDashboard(null);
    setStreamLive(false);
  };

  useEffect(() => {
    if (!token) return;
    apiCall<{ user: User }>("/auth/me", { token })
      .then((res) => {
        setUser(res.user);
        return loadDashboard(token, severityFilter);
      })
      .catch(() => signOut());
  }, [token, severityFilter, loadDashboard]);

  // Real-time SSE telemetry stream
  useEffect(() => {
    if (!token || !user) return;
    const es = new EventSource(`/api/stream/telemetry?token=${encodeURIComponent(token)}`);
    es.addEventListener("connected", () => setStreamLive(true));
    es.addEventListener("telemetry", () => {
      loadDashboard(token, severityFilter).catch(() => {});
    });
    es.onerror = () => setStreamLive(false);
    return () => {
      es.close();
      setStreamLive(false);
    };
  }, [token, user, severityFilter, loadDashboard]);

  const handleLogin = async (email: string, password: string) => {
    try {
      const res = await apiCall<{ token: string; user: User }>("/auth/login", {
        method: "POST",
        body: { email, password },
      });
      localStorage.setItem("aegis_token", res.token);
      setToken(res.token);
      setUser(res.user);
      notify(`Authenticated as ${res.user.full_name}`);
    } catch (e) {
      notify((e as Error).message, true);
    }
  };

  const handleSimulate = async (scenario: "credential_stuffing" | "sqli_recon" | "exfiltration") => {
    try {
      const res = await apiCall<{ generated: number }>("/simulate", {
        method: "POST",
        token,
        body: { scenario },
      });
      notify(`Injected ${res.generated} live attack telemetry events.`);
      await loadDashboard(token, severityFilter);
    } catch (e) {
      notify((e as Error).message, true);
    }
  };

  const handleIngestLogs = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiCall<{ ingested: number; anomalies_found: number }>("/logs/ingest", {
        method: "POST",
        token,
        body: { raw_logs: rawLogInput },
      });
      notify(`Parsed ${res.ingested} events (${res.anomalies_found} anomalies flagged).`);
      setRawLogInput("");
      setActiveTab("telemetry");
      await loadDashboard(token, severityFilter);
    } catch (err) {
      notify((err as Error).message, true);
    }
  };

  const handleQuarantine = async (ip: string, reason: string) => {
    try {
      await apiCall("/playbooks/quarantine", {
        method: "POST",
        token,
        body: { ip_address: ip, reason },
      });
      notify(`IP ${ip} added to active firewall quarantine.`);
      await loadDashboard(token, severityFilter);
    } catch (err) {
      notify((err as Error).message, true);
    }
  };

  const handleUnblock = async (ip: string) => {
    try {
      await apiCall(`/playbooks/quarantine/${encodeURIComponent(ip)}`, {
        method: "DELETE",
        token,
      });
      notify(`IP ${ip} removed from blocklist.`);
      await loadDashboard(token, severityFilter);
    } catch (err) {
      notify((err as Error).message, true);
    }
  };

  const handleEscalateEvent = async (ev: TelemetryEvent) => {
    try {
      await apiCall("/incidents", {
        method: "POST",
        token,
        body: {
          title: `${ev.severity}: ${ev.signals[0] || "Anomalous Request"}`,
          source_ip: ev.source_ip,
          severity: ev.severity,
          mitre_technique: ev.mitre_techniques.join(", "),
          notes: `Auto-escalated from event #${ev.id} on ${ev.method} ${ev.path} (Risk ${ev.risk_score}/100).`,
          event_id: ev.id,
        },
      });
      notify(`Escalated event #${ev.id} to Incident Case.`);
      setActiveTab("incidents");
      await loadDashboard(token, severityFilter);
    } catch (err) {
      notify((err as Error).message, true);
    }
  };

  const handleIncidentStatus = async (id: number, status: string) => {
    try {
      await apiCall(`/incidents/${id}`, {
        method: "PATCH",
        token,
        body: { status },
      });
      notify(`Incident INC-${id} marked ${status}.`);
      await loadDashboard(token, severityFilter);
    } catch (err) {
      notify((err as Error).message, true);
    }
  };

  const handleDownloadReport = async (id: number) => {
    try {
      const res = await fetch(`/api/incidents/${id}/report`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error("Failed to export report");
      const text = await res.text();
      const blob = new Blob([text], { type: "text/markdown" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `aegisnet_incident_${id}.md`;
      a.click();
      URL.revokeObjectURL(url);
      notify(`Exported Markdown report for INC-${id}.`);
    } catch (err) {
      notify((err as Error).message, true);
    }
  };

  if (!user) {
    return (
      <div className="login-page">
        <div className="login-card">
          <div className="soc-brand">
            <div className="shield-icon">AN</div>
            <div>
              <h1>AegisNet SOC</h1>
              <p className="muted">ML Log Anomaly Detection &amp; Threat Triage</p>
            </div>
          </div>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              handleLogin(loginEmail, loginPassword);
            }}
          >
            <label>
              Analyst Email
              <input
                type="email"
                required
                value={loginEmail}
                onChange={(e) => setLoginEmail(e.target.value)}
                placeholder="lead@aegisnet.sec"
              />
            </label>
            <label>
              Password
              <input
                type="password"
                required
                value={loginPassword}
                onChange={(e) => setLoginPassword(e.target.value)}
                placeholder="Enter SOC password"
              />
            </label>
            <button className="btn btn-cyan" type="submit">
              Authenticate to War Room
            </button>
          </form>

          <div className="demo-creds">
            <div className="muted small">Demo Credentials (Password: AegisSec#2026)</div>
            <div className="btn-row">
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => handleLogin("lead@aegisnet.sec", "AegisSec#2026")}
              >
                Lead SecOps (Full Playbooks)
              </button>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => handleLogin("analyst@aegisnet.sec", "AegisSec#2026")}
              >
                Tier-1 Analyst (Read &amp; Case Triage)
              </button>
            </div>
          </div>
        </div>
        {toast && <div className={`toast ${toast.err ? "err" : ""}`}>{toast.msg}</div>}
      </div>
    );
  }

  const metrics = dashboard?.metrics;

  return (
    <div className="soc-shell">
      <header className="soc-topbar">
        <div className="soc-brand">
          <div className="shield-icon">AN</div>
          <div>
            <strong>AegisNet Threat Triage Workbench</strong>
            <div className="muted small">
              {user.full_name} &bull; <span className="tag">{user.role.toUpperCase()}</span> &bull;{" "}
              <span className={streamLive ? "live-dot" : "muted"}>
                {streamLive ? "SSE STREAM LIVE" : "CONNECTING STREAM..."}
              </span>
            </div>
          </div>
        </div>

        <div className="btn-row">
          <button
            type="button"
            className="btn btn-warn"
            onClick={() => handleSimulate("credential_stuffing")}
          >
            + Sim Brute Force
          </button>
          <button
            type="button"
            className="btn btn-danger"
            onClick={() => handleSimulate("sqli_recon")}
          >
            + Sim SQLi / SSRF
          </button>
          <button
            type="button"
            className="btn btn-warn"
            onClick={() => handleSimulate("exfiltration")}
          >
            + Sim Exfiltration
          </button>
          <button type="button" className="btn btn-ghost" onClick={signOut}>
            Sign Out
          </button>
        </div>
      </header>

      <nav className="soc-tabs">
        {[
          ["telemetry", "Live Telemetry & Anomaly Feed"],
          ["ingest", "Multi-Format Log Ingestion"],
          ["incidents", `Incidents & Blocklist (${metrics?.open_incidents ?? 0})`],
          ["audit", "Immutable Audit Log"],
        ].map(([id, label]) => (
          <button
            key={id}
            type="button"
            className={activeTab === id ? "active" : ""}
            onClick={() => setActiveTab(id as typeof activeTab)}
          >
            {label}
          </button>
        ))}
      </nav>

      <main className="soc-main">
        {metrics && (
          <section className="kpi-grid">
            <div className="kpi-box">
              <span className="muted small">Total Events Analyzed</span>
              <strong>{metrics.total_events}</strong>
            </div>
            <div className="kpi-box">
              <span className="muted small">Anomalies Flagged</span>
              <strong className="crimson">{metrics.anomalies_detected}</strong>
            </div>
            <div className="kpi-box">
              <span className="muted small">Open Incidents</span>
              <strong className="amber">{metrics.open_incidents}</strong>
            </div>
            <div className="kpi-box">
              <span className="muted small">Quarantined IPs</span>
              <strong className="cyan">{metrics.quarantined_ips}</strong>
            </div>
          </section>
        )}

        {activeTab === "telemetry" && dashboard && (
          <div className="grid-main">
            <section className="panel">
              <div className="panel-head">
                <h2>Scored Telemetry Stream</h2>
                <select
                  value={severityFilter}
                  onChange={(e) => setSeverityFilter(e.target.value)}
                >
                  <option value="">All Severities</option>
                  <option value="CRITICAL">CRITICAL</option>
                  <option value="HIGH">HIGH</option>
                  <option value="MEDIUM">MEDIUM</option>
                  <option value="LOW">LOW</option>
                </select>
              </div>
              <div className="table-scroll">
                <table className="soc-table">
                  <thead>
                    <tr>
                      <th>Severity</th>
                      <th>Risk</th>
                      <th>Source IP</th>
                      <th>Request</th>
                      <th>Entropy</th>
                      <th>Signals</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {dashboard.events.map((ev) => (
                      <tr
                        key={ev.id}
                        className={selectedEvent?.id === ev.id ? "selected-row" : ""}
                        onClick={() => setSelectedEvent(ev)}
                      >
                        <td>
                          <span className={`sev sev-${ev.severity}`}>{ev.severity}</span>
                        </td>
                        <td className="mono">{ev.risk_score}/100</td>
                        <td className="mono">
                          {ev.source_ip} <span className="muted">({ev.geo_country})</span>
                        </td>
                        <td className="mono path-cell">
                          {ev.method} {ev.path}
                        </td>
                        <td className="mono">{ev.entropy.toFixed(2)}</td>
                        <td className="small">{ev.signals[0]}</td>
                        <td>
                          <div className="btn-row" onClick={(e) => e.stopPropagation()}>
                            <button
                              type="button"
                              className="btn btn-xs btn-ghost"
                              onClick={() => handleEscalateEvent(ev)}
                            >
                              Escalate
                            </button>
                            {user.role === "lead_secops" && (
                              <button
                                type="button"
                                className="btn btn-xs btn-danger"
                                onClick={() =>
                                  handleQuarantine(ev.source_ip, ev.signals[0] || "Manual block")
                                }
                              >
                                Block IP
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            <aside className="side-col">
              <section className="panel">
                <h2>MITRE ATT&amp;CK Heatmap</h2>
                {metrics && metrics.mitre_heatmap.length === 0 ? (
                  <p className="muted small">No MITRE techniques matched yet.</p>
                ) : (
                  <div className="mitre-list">
                    {metrics?.mitre_heatmap.map((m) => (
                      <div key={m.technique} className="mitre-item">
                        <span className="small">{m.technique}</span>
                        <span className="tag">{m.hits} hits</span>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              <section className="panel">
                <h2>Event Signal Inspector</h2>
                {!selectedEvent ? (
                  <p className="muted small">Click any telemetry row to inspect payload entropy, Z-score signals, and MITRE mapping.</p>
                ) : (
                  <div className="inspector">
                    <div><strong>ID:</strong> #{selectedEvent.id} &bull; {selectedEvent.service}</div>
                    <div><strong>User / Agent:</strong> {selectedEvent.username} ({selectedEvent.user_agent})</div>
                    <div><strong>Bytes Sent:</strong> {selectedEvent.bytes_sent.toLocaleString()} B</div>
                    <div><strong>URI Shannon Entropy:</strong> {selectedEvent.entropy} bits/char</div>
                    <div><strong>Detected Signals:</strong></div>
                    <ul>
                      {selectedEvent.signals.map((s, idx) => (
                        <li key={idx}>{s}</li>
                      ))}
                    </ul>
                    {selectedEvent.mitre_techniques.length > 0 && (
                      <div>
                        <strong>MITRE Techniques:</strong> {selectedEvent.mitre_techniques.join(", ")}
                      </div>
                    )}
                  </div>
                )}
              </section>
            </aside>
          </div>
        )}

        {activeTab === "ingest" && (
          <section className="panel">
            <div className="panel-head">
              <h2>Ingest Multi-Format Logs (JSON / Nginx / SSH Syslog)</h2>
              <div className="btn-row">
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => setRawLogInput(SAMPLE_MIXED_LOGS)}
                >
                  Load Mixed Attack Sample
                </button>
              </div>
            </div>
            <form className="stack" onSubmit={handleIngestLogs}>
              <label>
                Upload Log File (.log / .txt)
                <input
                  type="file"
                  accept=".log,.txt,.json"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (file) {
                      setRawLogInput(await file.text());
                    }
                  }}
                />
              </label>
              <label>
                Raw Telemetry Lines
                <textarea
                  rows={10}
                  required
                  className="mono"
                  value={rawLogInput}
                  onChange={(e) => setRawLogInput(e.target.value)}
                  placeholder="Paste Nginx access logs, SSH auth syslog lines, or JSON telemetry lines..."
                />
              </label>
              <button className="btn btn-cyan" type="submit">
                Parse, Score &amp; Stream to Telemetry
              </button>
            </form>
          </section>
        )}

        {activeTab === "incidents" && dashboard && (
          <div className="grid-two">
            <section className="panel">
              <h2>SOC Incident Cases</h2>
              <div className="stack">
                {dashboard.incidents.map((inc) => (
                  <div key={inc.id} className="inc-card">
                    <div className="panel-head">
                      <strong>INC-{inc.id}: {inc.title}</strong>
                      <span className={`sev sev-${inc.severity}`}>{inc.severity}</span>
                    </div>
                    <div className="muted small">
                      IP: <code className="mono">{inc.source_ip}</code> &bull; MITRE: {inc.mitre_technique || "N/A"}
                    </div>
                    <p className="small">{inc.notes}</p>
                    <div className="btn-row">
                      <select
                        value={inc.status}
                        onChange={(e) => handleIncidentStatus(inc.id, e.target.value)}
                      >
                        <option value="open">Open</option>
                        <option value="investigating">Investigating</option>
                        <option value="contained">Contained</option>
                        <option value="resolved">Resolved</option>
                      </select>
                      <button
                        type="button"
                        className="btn btn-ghost"
                        onClick={() => handleDownloadReport(inc.id)}
                      >
                        Export Markdown Report
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>

            <section className="panel">
              <h2>Active Firewall IP Blocklist</h2>
              {dashboard.blocklist.length === 0 ? (
                <p className="muted small">No IPs currently quarantined.</p>
              ) : (
                <div className="stack">
                  {dashboard.blocklist.map((b) => (
                    <div key={b.id} className="inc-card">
                      <div className="panel-head">
                        <strong className="mono">{b.ip_address}</strong>
                        {user.role === "lead_secops" && (
                          <button
                            type="button"
                            className="btn btn-xs btn-ghost"
                            onClick={() => handleUnblock(b.ip_address)}
                          >
                            Unblock
                          </button>
                        )}
                      </div>
                      <div className="small">{b.reason}</div>
                      <div className="muted small">Added by {b.added_by} at {b.created_at}</div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}

        {activeTab === "audit" && dashboard && (
          <section className="panel">
            <h2>Immutable Security Operations Audit Log</h2>
            <table className="soc-table">
              <thead>
                <tr>
                  <th>Timestamp</th>
                  <th>Actor</th>
                  <th>Action</th>
                  <th>Target</th>
                  <th>Detail</th>
                </tr>
              </thead>
              <tbody>
                {dashboard.audit_logs.map((a) => (
                  <tr key={a.id}>
                    <td className="mono">{a.created_at}</td>
                    <td>{a.actor_email}</td>
                    <td><span className="tag">{a.action}</span></td>
                    <td className="mono">{a.target}</td>
                    <td className="small">{a.detail}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}
      </main>

      {toast && <div className={`toast ${toast.err ? "err" : ""}`}>{toast.msg}</div>}
    </div>
  );
}
