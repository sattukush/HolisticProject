const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createApp } = require("../src/app");
const { computeTriageAssessment } = require("../src/triage");

describe("CareSync Triage & API Integration Tests", () => {
  let tmpDir;
  let server;
  let baseUrl;

  let app;

  before(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "caresync-test-"));
    const dbPath = path.join(tmpDir, "test.db");
    app = createApp(dbPath, true);
    await new Promise((resolve) => {
      server = app.listen(0, "127.0.0.1", () => {
        const addr = server.address();
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
    app.locals.db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  async function api(route, method = "GET", body = null, token = null) {
    const headers = { "Content-Type": "application/json" };
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetch(`${baseUrl}${route}`, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json();
    return { status: res.status, data };
  }

  it("computes CRITICAL triage for cardiac red flags and low SpO2", () => {
    const triage = computeTriageAssessment({
      symptoms: "Radiating chest pain",
      redFlags: ["chest_pain", "shortness_of_breath"],
      painLevel: 9,
      spo2: 90,
    });
    assert.equal(triage.triageLevel, "CRITICAL");
    assert.ok(triage.acuityScore >= 70);
  });

  it("enforces RBAC authentication and prevents double-booking slots", async () => {
    const unauth = await api("/api/appointments");
    assert.equal(unauth.status, 401);

    const loginPatient = await api("/api/auth/login", "POST", {
      email: "alex.rivera@patient.io",
      password: "CareSync#2026",
    });
    assert.equal(loginPatient.status, 200);
    const patientToken = loginPatient.data.token;

    // Patient cannot access admin metrics
    const forbidden = await api("/api/admin/metrics", "GET", null, patientToken);
    assert.equal(forbidden.status, 403);

    // Book a new slot
    const book1 = await api(
      "/api/appointments",
      "POST",
      {
        doctorId: 1,
        appointmentDate: "2026-12-31",
        slotTime: "15:00",
        symptoms: "Sharp chest tightness and shortness of breath",
        redFlags: ["chest_pain"],
        painLevel: 8,
        spo2: 93,
      },
      patientToken
    );
    assert.equal(book1.status, 201);
    assert.equal(book1.data.appointment.triageLevel, "CRITICAL");

    // Attempt double-booking same doctor/date/slot
    const book2 = await api(
      "/api/appointments",
      "POST",
      {
        doctorId: 1,
        appointmentDate: "2026-12-31",
        slotTime: "15:00",
        symptoms: "Routine checkup",
        painLevel: 1,
      },
      patientToken
    );
    assert.equal(book2.status, 409);
  });

  it("allows doctor to record SOAP consultation and prescriptions", async () => {
    const loginDoc = await api("/api/auth/login", "POST", {
      email: "elena.vance@caresync.health",
      password: "CareSync#2026",
    });
    assert.equal(loginDoc.status, 200);
    const docToken = loginDoc.data.token;

    const queue = await api("/api/appointments", "GET", null, docToken);
    assert.equal(queue.status, 200);
    const targetAppt = queue.data.appointments.find((a) => a.status === "checked_in");
    assert.ok(targetAppt);

    const consultRes = await api(
      `/api/appointments/${targetAppt.id}/consultation`,
      "POST",
      {
        subjective: "Patient reports radiating chest tightness for 40 minutes.",
        objective: "HR 118 bpm, BP 168/95, SpO2 93%. ECG ordered immediately.",
        assessment: "Suspected acute coronary syndrome / hypertensive urgency.",
        plan: "Administer aspirin, obtain troponin I stat, continuous telemetry.",
        followUpDate: "2026-12-31",
        prescriptions: [
          {
            medication: "Aspirin",
            dosage: "325 mg",
            frequency: "Once stat",
            durationDays: 1,
            instructions: "Chew immediately",
          },
        ],
      },
      docToken
    );
    assert.equal(consultRes.status, 201);
    assert.equal(consultRes.data.status, "completed");
  });
});
