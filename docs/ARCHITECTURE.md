# System Architecture Overview

This repository demonstrates three progressive tiers of full-stack engineering:

## 1. SpendLens (`project-1-spendlens`) — Monolithic MVC + Intelligence Layer
- **Pattern:** Flask REST API + Jinja2 SSR shell + Vanilla ES6 interactive client.
- **Core Algorithms:**
  - Deterministic SHA-256 transaction fingerprinting to block duplicate CSV imports.
  - Cadence-based recurring subscription detector (weekly/biweekly/monthly/quarterly/annual) using mean interval and coefficient of variation (`pstdev / mean <= 0.15`).
  - Category burn-rate pacing and `2.2x` median spend anomaly detection.

## 2. CareSync (`project-2-caresync`) — Decoupled Node.js API + React SPA
- **Pattern:** Express REST backend (`node:sqlite` + `node:crypto`) + React 19 Vite SPA.
- **Core Mechanisms:**
  - RBAC JWT authorization separating `patient`, `doctor`, and `admin` workflows.
  - Deterministic clinical acuity scorer (`0-100`) evaluating red flags and physiological vitals (`SpO2`, BP, HR, Temp, Pain).
  - Atomic slot booking protected by `BEGIN IMMEDIATE` transactions and partial unique SQLite indexes.

## 3. AegisNet (`project-3-aegisnet`) — Event-Driven FastAPI + TypeScript SOC Workbench
- **Pattern:** Async FastAPI + Server-Sent Events (SSE) + React 19 TypeScript Vite SPA.
- **Core Mechanisms:**
  - Multi-format log normalization (JSON, Nginx combined, OpenSSH syslog).
  - Hybrid anomaly scoring: Shannon entropy (`H(X)`), NumPy Z-score outbound byte deviation (`z >= 2.8`), brute-force pivot correlation, and MITRE ATT&CK technique mapping.
  - Role-gated containment playbooks (`lead_secops`) with immutable SQLite audit trail.
