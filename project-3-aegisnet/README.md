# AegisNet — Real-Time Log Anomaly Detection & Cyber Threat Triage Workbench

## Problem Statement
Small-to-midsize engineering teams generate thousands of API gateway, Nginx, and SSH authentication logs daily, leaving subtle multi-stage attacks (credential stuffing pivots, obfuscated SQLi/SSRF probes, and sudden data exfiltration spikes) buried until damage occurs.

## Real-World Use Case
SecOps analysts and DevSecOps engineers stream or upload multi-format production logs into AegisNet to score every event with statistical + entropy + MITRE ATT&CK intelligence, investigate anomalies in real time over Server-Sent Events (SSE), execute RBAC-protected IP quarantine playbooks, and export Markdown post-mortem incident reports.

## Key Features
- **Multi-Format Log Parser**: Normalizes structured JSON API logs, Nginx/Apache combined access logs, and OpenSSH syslog lines into canonical telemetry events.
- **Hybrid ML / Statistical Anomaly Engine**:
  - Character-level **Shannon Entropy** scoring on URI paths/tokens to catch obfuscated payloads.
  - **NumPy Z-Score** deviation detector on outbound `bytes_sent` against rolling healthy baselines to detect data exfiltration spikes.
  - **Auth-Pivot & Burst Velocity** correlation (`401` bursts followed by `200 OK` account takeover).
  - **MITRE ATT&CK** technique tagging (`T1190`, `T1110`, `T1078`, `T1041`, `T1027`, `T1083`).
- **Live SSE Telemetry Stream & Attack Simulator**: Real-time `EventSource` updates plus one-click attack wave simulations (`credential_stuffing`, `sqli_recon`, `exfiltration`).
- **RBAC Containment Playbooks & Incident Management**: PBKDF2-SHA256 + JWT authentication (`lead_secops` vs `analyst`), firewall IP quarantine blocklist, incident case lifecycle tracking, immutable audit logs, and Markdown Incident Report downloads.

## Tech Stack
- **Backend**: Python 3.14, FastAPI, Uvicorn, NumPy, SQLite3, Server-Sent Events (SSE)
- **Frontend**: React 19, TypeScript, Vite 6
- **Testing**: `pytest` + FastAPI `TestClient`

## Folder Structure
```text
project-3-aegisnet/
├── README.md
├── sample_data/
│   └── mixed_access_auth.log
├── backend/
│   ├── requirements.txt
│   ├── app/
│   │   ├── __init__.py
│   │   ├── database.py
│   │   ├── detector.py
│   │   ├── main.py
│   │   ├── parser.py
│   │   └── security.py
│   └── tests/
│       └── test_aegisnet.py
└── frontend/
    ├── index.html
    ├── package.json
    ├── tsconfig.json
    ├── vite.config.ts
    └── src/
        ├── App.tsx
        ├── api.ts
        ├── main.tsx
        ├── styles.css
        └── types.ts
```

## Run Locally in VS Code
1. Open `project-3-aegisnet` in VS Code and open two integrated terminals.
2. **Terminal 1 (FastAPI Backend + Tests)**:
   ```powershell
   cd backend
   python -m venv .venv
   .\.venv\Scripts\Activate.ps1
   pip install -r requirements.txt
   python -m pytest -v
   python -m uvicorn app.main:app --host 127.0.0.1 --port 5003
   ```
3. **Terminal 2 (React + TypeScript Frontend)**:
   ```powershell
   cd frontend
   npm install
   npm run dev
   ```
4. Open `http://localhost:5174` and click **Lead SecOps** or **Tier-1 Analyst** demo login (`AegisSec#2026`). You can test log ingestion using `sample_data/mixed_access_auth.log`.

## Future Improvements
- Isolation Forest / PyTorch autoencoder model training on rolling 30-day enterprise baselines.
- Automated Slack/PagerDuty webhook alerting and GeoIP ASN lookup enrichment.
- Direct iptables / Cloudflare WAF API connector for live edge firewall sync.
