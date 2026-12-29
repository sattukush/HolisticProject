# CareSync — Multi-Role Clinical Triage, Scheduling & Patient Record Portal

## Problem Statement
Outpatient clinics frequently face unprioritized walk-in/booking queues, double-booked physician slots, and fragmented patient vitals or allergy warnings across intake forms and consultation notes.

## Real-World Use Case
CareSync connects **Patients**, **Physicians**, and **Clinic Administrators** in one unified clinical workflow: patients self-report symptoms and vitals while receiving automated triage scoring, doctors work through a risk-sorted queue with allergy safety banners and SOAP/e-prescription charting, and admins monitor clinic throughput and manage physician schedules.

## Key Features
- **Role-Based Access Control (RBAC) & Crypto Security**: Salted `scrypt` password hashing, HMAC-SHA256 JWT authentication, and strict role guards (`patient`, `doctor`, `admin`).
- **Deterministic Clinical Triage Engine**: Evaluates red-flag symptoms, pain score, temperature, heart rate, systolic BP, and `SpO2` to compute an acuity score (`0-100`) and classify visits as `CRITICAL`, `URGENT`, `STANDARD`, or `ROUTINE` with transparent clinical reasoning.
- **Conflict-Free Slot Scheduler**: Generates live 30-minute availability from doctor hours and prevents double-booking using SQLite `BEGIN IMMEDIATE` transactions and partial unique indexes.
- **Doctor Consultation Workbench**: Allergy/condition safety banners, prioritized queue ordering, structured SOAP note entry, and multi-medication e-prescriptions.
- **Patient Health Portal**: Live triage preview while booking, longitudinal SVG vitals trend chart, check-in/cancel controls, and printable Clinical Visit Summary & Prescription cards.
- **Admin Operations Console**: Clinic-wide visit/triage metrics, physician onboarding, and schedule pause/activate toggles.

## Tech Stack
- **Backend**: Node.js (v24+), Express 4, `node:sqlite`, `node:crypto`
- **Frontend**: React 19, Vite 6, Custom CSS3 & SVG Data Visualization
- **Testing**: `node --test` integration test suite

## Folder Structure
```text
project-2-caresync/
├── README.md
├── client/
│   ├── index.html
│   ├── package.json
│   ├── vite.config.js
│   └── src/
│       ├── App.jsx
│       ├── api.js
│       ├── main.jsx
│       ├── styles.css
│       └── components/VitalsChart.jsx
└── server/
    ├── package.json
    ├── src/
    │   ├── app.js
    │   ├── database.js
    │   ├── index.js
    │   ├── security.js
    │   ├── triage.js
    │   └── validators.js
    └── tests/api.test.js
```

## Run Locally in VS Code
1. Open `project-2-caresync` in VS Code and open two integrated terminals.
2. **Terminal 1 (Backend API + Tests)**:
   ```powershell
   cd server
   npm install
   npm test
   npm start
   ```
   The API runs on `http://127.0.0.1:5002`.
3. **Terminal 2 (React Frontend)**:
   ```powershell
   cd client
   npm install
   npm run dev
   ```
4. Open `http://localhost:5173` and use the one-click **Demo Login** buttons (`Patient`, `Doctor`, `Admin` — password `CareSync#2026`) or register a new patient.

## Future Improvements
- HL7 FHIR R4 export for interoperability with hospital EHRs.
- Automated SMS/email appointment reminders and WebSocket live waiting-room board.
- ICD-10 diagnostic code autocomplete during SOAP Assessment entry.
