import React, { useEffect, useState, useCallback } from "react";
import { apiRequest } from "./api";
import VitalsChart from "./components/VitalsChart";

const RED_FLAG_OPTIONS = [
  { id: "chest_pain", label: "Chest Pain / Tightness" },
  { id: "shortness_of_breath", label: "Shortness of Breath" },
  { id: "neurological_deficit", label: "Sudden Confusion / Weakness" },
  { id: "uncontrolled_bleeding", label: "Active Bleeding" },
  { id: "high_fever_chills", label: "High Fever with Chills" },
];

export default function App() {
  const [token, setToken] = useState(() => localStorage.getItem("caresync_token") || "");
  const [user, setUser] = useState(null);
  const [toast, setToast] = useState(null);

  const [authMode, setAuthMode] = useState("login");
  const [loginForm, setLoginForm] = useState({ email: "", password: "" });
  const [regForm, setRegForm] = useState({
    fullName: "",
    email: "",
    password: "",
    phone: "",
    bloodType: "O+",
    allergies: "None reported",
    chronicConditions: "None reported",
  });

  const [doctors, setDoctors] = useState([]);
  const [appointments, setAppointments] = useState([]);
  const [vitals, setVitals] = useState([]);
  const [adminMetrics, setAdminMetrics] = useState(null);

  // Patient booking form
  const [bookForm, setBookForm] = useState({
    doctorId: "",
    appointmentDate: "2026-12-30",
    slotTime: "",
    symptoms: "",
    redFlags: [],
    painLevel: 2,
    temperatureC: "36.8",
    heartRate: "76",
    systolicBp: "122",
    spo2: "98",
  });
  const [slots, setSlots] = useState([]);
  const [triagePreview, setTriagePreview] = useState(null);
  const [selectedSummary, setSelectedSummary] = useState(null);

  // Doctor consultation workbench
  const [activeVisit, setActiveVisit] = useState(null);
  const [soapForm, setSoapForm] = useState({
    subjective: "",
    objective: "",
    assessment: "",
    plan: "",
    followUpDate: "",
    prescriptions: [
      { medication: "", dosage: "", frequency: "", durationDays: 7, instructions: "" },
    ],
  });

  // Admin add doctor form
  const [newDoctor, setNewDoctor] = useState({
    fullName: "",
    email: "",
    specialty: "",
    roomNumber: "",
    startHour: 9,
    endHour: 17,
    bio: "",
  });

  const notify = (msg, isError = false) => {
    setToast({ msg, isError });
    setTimeout(() => setToast(null), 3600);
  };

  const logout = () => {
    localStorage.removeItem("caresync_token");
    setToken("");
    setUser(null);
    setAppointments([]);
    setActiveVisit(null);
  };

  const loadWorkspace = useCallback(async (authToken, currentUser) => {
    const [docsRes, apptsRes] = await Promise.all([
      apiRequest("/doctors", { token: authToken }),
      apiRequest("/appointments", { token: authToken }),
    ]);
    setDoctors(docsRes.doctors);
    setAppointments(apptsRes.appointments);

    if (!bookForm.doctorId && docsRes.doctors.length > 0) {
      const firstActive = docsRes.doctors.find((d) => d.isActive);
      if (firstActive) {
        setBookForm((prev) => ({ ...prev, doctorId: String(firstActive.id) }));
      }
    }

    if (currentUser.role === "patient") {
      const vRes = await apiRequest(`/patients/${currentUser.id}/vitals`, { token: authToken });
      setVitals(vRes.vitals);
    }

    if (currentUser.role === "admin") {
      const mRes = await apiRequest("/admin/metrics", { token: authToken });
      setAdminMetrics(mRes);
    }
  }, [bookForm.doctorId]);

  useEffect(() => {
    if (!token) return;
    apiRequest("/auth/me", { token })
      .then((res) => {
        setUser(res.user);
        return loadWorkspace(token, res.user);
      })
      .catch(() => logout());
  }, [token, loadWorkspace]);

  // Fetch available slots when doctor or date changes
  useEffect(() => {
    if (!token || !bookForm.doctorId || !bookForm.appointmentDate) return;
    apiRequest(`/doctors/${bookForm.doctorId}/slots?date=${bookForm.appointmentDate}`, { token })
      .then((res) => {
        setSlots(res.slots);
        const firstAvail = res.slots.find((s) => s.available);
        setBookForm((prev) => ({
          ...prev,
          slotTime: res.slots.some((s) => s.time === prev.slotTime && s.available)
            ? prev.slotTime
            : firstAvail
              ? firstAvail.time
              : "",
        }));
      })
      .catch((err) => notify(err.message, true));
  }, [token, bookForm.doctorId, bookForm.appointmentDate]);

  // Live Triage Preview
  useEffect(() => {
    if (!token || user?.role !== "patient") return;
    const timer = setTimeout(() => {
      apiRequest("/triage/preview", {
        method: "POST",
        token,
        body: {
          symptoms: bookForm.symptoms,
          redFlags: bookForm.redFlags,
          painLevel: Number(bookForm.painLevel),
          temperatureC: bookForm.temperatureC,
          heartRate: bookForm.heartRate,
          systolicBp: bookForm.systolicBp,
          spo2: bookForm.spo2,
        },
      })
        .then(setTriagePreview)
        .catch(() => {});
    }, 220);
    return () => clearTimeout(timer);
  }, [
    token,
    user?.role,
    bookForm.symptoms,
    bookForm.redFlags,
    bookForm.painLevel,
    bookForm.temperatureC,
    bookForm.heartRate,
    bookForm.systolicBp,
    bookForm.spo2,
  ]);

  const handleLogin = async (email, password) => {
    try {
      const res = await apiRequest("/auth/login", {
        method: "POST",
        body: { email, password },
      });
      localStorage.setItem("caresync_token", res.token);
      setToken(res.token);
      setUser(res.user);
      notify(`Welcome back, ${res.user.fullName}`);
    } catch (err) {
      notify(err.message, true);
    }
  };

  const handleRegister = async (e) => {
    e.preventDefault();
    try {
      const res = await apiRequest("/auth/register", {
        method: "POST",
        body: regForm,
      });
      localStorage.setItem("caresync_token", res.token);
      setToken(res.token);
      setUser(res.user);
      notify("Patient account created!");
    } catch (err) {
      notify(err.message, true);
    }
  };

  const handleBookAppointment = async (e) => {
    e.preventDefault();
    try {
      await apiRequest("/appointments", {
        method: "POST",
        token,
        body: {
          ...bookForm,
          doctorId: Number(bookForm.doctorId),
          painLevel: Number(bookForm.painLevel),
        },
      });
      notify("Appointment scheduled and triaged.");
      setBookForm((prev) => ({ ...prev, symptoms: "", redFlags: [] }));
      await loadWorkspace(token, user);
    } catch (err) {
      notify(err.message, true);
    }
  };

  const handleStatusChange = async (apptId, status) => {
    try {
      await apiRequest(`/appointments/${apptId}/status`, {
        method: "PATCH",
        token,
        body: { status },
      });
      notify(`Visit status updated to ${status.replace("_", " ")}.`);
      await loadWorkspace(token, user);
    } catch (err) {
      notify(err.message, true);
    }
  };

  const handleConsultSubmit = async (e) => {
    e.preventDefault();
    if (!activeVisit) return;
    try {
      const cleanRx = soapForm.prescriptions.filter((p) => p.medication.trim() !== "");
      await apiRequest(`/appointments/${activeVisit.id}/consultation`, {
        method: "POST",
        token,
        body: { ...soapForm, prescriptions: cleanRx },
      });
      notify("SOAP consultation & prescription finalized.");
      setActiveVisit(null);
      setSoapForm({
        subjective: "",
        objective: "",
        assessment: "",
        plan: "",
        followUpDate: "",
        prescriptions: [
          { medication: "", dosage: "", frequency: "", durationDays: 7, instructions: "" },
        ],
      });
      await loadWorkspace(token, user);
    } catch (err) {
      notify(err.message, true);
    }
  };

  const handleAddDoctor = async (e) => {
    e.preventDefault();
    try {
      await apiRequest("/admin/doctors", {
        method: "POST",
        token,
        body: {
          ...newDoctor,
          startHour: Number(newDoctor.startHour),
          endHour: Number(newDoctor.endHour),
        },
      });
      notify("Doctor added to clinic roster.");
      setNewDoctor({
        fullName: "",
        email: "",
        specialty: "",
        roomNumber: "",
        startHour: 9,
        endHour: 17,
        bio: "",
      });
      await loadWorkspace(token, user);
    } catch (err) {
      notify(err.message, true);
    }
  };

  const handleToggleDoctor = async (doctorId) => {
    try {
      await apiRequest(`/admin/doctors/${doctorId}/toggle`, {
        method: "PATCH",
        token,
      });
      notify("Doctor availability updated.");
      await loadWorkspace(token, user);
    } catch (err) {
      notify(err.message, true);
    }
  };

  if (!user) {
    return (
      <div className="auth-wrapper">
        <div className="auth-card">
          <div className="brand-header">
            <div className="brand-badge">CS</div>
            <div>
              <h1>CareSync Health</h1>
              <p className="muted">Clinical Triage, Scheduling &amp; EHR Portal</p>
            </div>
          </div>

          <div className="auth-tabs">
            <button
              className={authMode === "login" ? "active" : ""}
              onClick={() => setAuthMode("login")}
              type="button"
            >
              Sign In
            </button>
            <button
              className={authMode === "register" ? "active" : ""}
              onClick={() => setAuthMode("register")}
              type="button"
            >
              New Patient Registration
            </button>
          </div>

          {authMode === "login" ? (
            <form
              className="stack-form"
              onSubmit={(e) => {
                e.preventDefault();
                handleLogin(loginForm.email, loginForm.password);
              }}
            >
              <label>
                Email
                <input
                  type="email"
                  required
                  value={loginForm.email}
                  onChange={(e) => setLoginForm({ ...loginForm, email: e.target.value })}
                  placeholder="name@caresync.health"
                />
              </label>
              <label>
                Password
                <input
                  type="password"
                  required
                  value={loginForm.password}
                  onChange={(e) => setLoginForm({ ...loginForm, password: e.target.value })}
                  placeholder="Enter password"
                />
              </label>
              <button className="btn btn-primary" type="submit">
                Sign In to Portal
              </button>

              <div className="demo-box">
                <div className="demo-title">Instant Portfolio Demo Logins (Password: CareSync#2026)</div>
                <div className="demo-buttons">
                  <button
                    type="button"
                    className="btn btn-outline"
                    onClick={() => handleLogin("alex.rivera@patient.io", "CareSync#2026")}
                  >
                    Patient: Alex Rivera
                  </button>
                  <button
                    type="button"
                    className="btn btn-outline"
                    onClick={() => handleLogin("elena.vance@caresync.health", "CareSync#2026")}
                  >
                    Doctor: Dr. Elena Vance
                  </button>
                  <button
                    type="button"
                    className="btn btn-outline"
                    onClick={() => handleLogin("admin@caresync.health", "CareSync#2026")}
                  >
                    Admin: Maya Lin
                  </button>
                </div>
              </div>
            </form>
          ) : (
            <form className="stack-form" onSubmit={handleRegister}>
              <div className="two-col">
                <label>
                  Full Name
                  <input
                    required
                    value={regForm.fullName}
                    onChange={(e) => setRegForm({ ...regForm, fullName: e.target.value })}
                  />
                </label>
                <label>
                  Blood Type
                  <select
                    value={regForm.bloodType}
                    onChange={(e) => setRegForm({ ...regForm, bloodType: e.target.value })}
                  >
                    {["O+", "O-", "A+", "A-", "B+", "B-", "AB+", "AB-"].map((b) => (
                      <option key={b}>{b}</option>
                    ))}
                  </select>
                </label>
              </div>
              <label>
                Email
                <input
                  type="email"
                  required
                  value={regForm.email}
                  onChange={(e) => setRegForm({ ...regForm, email: e.target.value })}
                />
              </label>
              <label>
                Password (min 8 chars)
                <input
                  type="password"
                  minLength={8}
                  required
                  value={regForm.password}
                  onChange={(e) => setRegForm({ ...regForm, password: e.target.value })}
                />
              </label>
              <label>
                Known Allergies
                <input
                  value={regForm.allergies}
                  onChange={(e) => setRegForm({ ...regForm, allergies: e.target.value })}
                />
              </label>
              <label>
                Chronic Conditions
                <input
                  value={regForm.chronicConditions}
                  onChange={(e) => setRegForm({ ...regForm, chronicConditions: e.target.value })}
                />
              </label>
              <button className="btn btn-primary" type="submit">
                Create Patient Account
              </button>
            </form>
          )}
        </div>
        {toast && <div className={`toast ${toast.isError ? "error" : ""}`}>{toast.msg}</div>}
      </div>
    );
  }

  return (
    <div className="portal-shell">
      <header className="portal-header">
        <div className="brand-header">
          <div className="brand-badge">CS</div>
          <div>
            <strong>CareSync Clinical Portal</strong>
            <div className="muted small">
              Signed in as {user.fullName} &bull; <span className="role-pill">{user.role.toUpperCase()}</span>
            </div>
          </div>
        </div>
        <button className="btn btn-outline" onClick={logout} type="button">
          Sign Out
        </button>
      </header>

      <main className="portal-main">
        {/* PATIENT PORTAL */}
        {user.role === "patient" && (
          <>
            <section className="alert-banner">
              <div>
                <strong>Blood Type:</strong> {user.bloodType} &nbsp;|&nbsp;
                <strong>Allergies:</strong> <span className="danger-text">{user.allergies}</span> &nbsp;|&nbsp;
                <strong>Conditions:</strong> {user.chronicConditions}
              </div>
            </section>

            <div className="grid-two">
              <section className="card">
                <div className="card-head">
                  <h2>Book Triaged Appointment</h2>
                  {triagePreview && (
                    <span className={`triage-badge triage-${triagePreview.triageLevel}`}>
                      {triagePreview.triageLevel} (Score {triagePreview.acuityScore})
                    </span>
                  )}
                </div>

                <form className="stack-form" onSubmit={handleBookAppointment}>
                  <div className="two-col">
                    <label>
                      Specialist
                      <select
                        value={bookForm.doctorId}
                        onChange={(e) => setBookForm({ ...bookForm, doctorId: e.target.value })}
                        required
                      >
                        {doctors
                          .filter((d) => d.isActive)
                          .map((d) => (
                            <option key={d.id} value={d.id}>
                              {d.fullName} — {d.specialty}
                            </option>
                          ))}
                      </select>
                    </label>
                    <label>
                      Date
                      <input
                        type="date"
                        value={bookForm.appointmentDate}
                        onChange={(e) => setBookForm({ ...bookForm, appointmentDate: e.target.value })}
                        required
                      />
                    </label>
                  </div>

                  <div>
                    <span className="field-label">Available 30-Min Slots</span>
                    <div className="slots-grid">
                      {slots.map((s) => (
                        <button
                          key={s.time}
                          type="button"
                          disabled={!s.available}
                          className={`slot-btn ${bookForm.slotTime === s.time ? "selected" : ""}`}
                          onClick={() => setBookForm({ ...bookForm, slotTime: s.time })}
                        >
                          {s.time}
                        </button>
                      ))}
                    </div>
                  </div>

                  <label>
                    Chief Complaint &amp; Symptoms
                    <textarea
                      rows={2}
                      required
                      minLength={5}
                      value={bookForm.symptoms}
                      onChange={(e) => setBookForm({ ...bookForm, symptoms: e.target.value })}
                      placeholder="Describe symptoms, onset, and severity..."
                    />
                  </label>

                  <div>
                    <span className="field-label">Red-Flag Screening</span>
                    <div className="flags-grid">
                      {RED_FLAG_OPTIONS.map((rf) => (
                        <label key={rf.id} className="check-pill">
                          <input
                            type="checkbox"
                            checked={bookForm.redFlags.includes(rf.id)}
                            onChange={(e) => {
                              const next = e.target.checked
                                ? [...bookForm.redFlags, rf.id]
                                : bookForm.redFlags.filter((x) => x !== rf.id);
                              setBookForm({ ...bookForm, redFlags: next });
                            }}
                          />
                          {rf.label}
                        </label>
                      ))}
                    </div>
                  </div>

                  <div className="four-col">
                    <label>
                      Pain (0-10): {bookForm.painLevel}
                      <input
                        type="range"
                        min="0"
                        max="10"
                        value={bookForm.painLevel}
                        onChange={(e) => setBookForm({ ...bookForm, painLevel: e.target.value })}
                      />
                    </label>
                    <label>
                      Temp (°C)
                      <input
                        type="number"
                        step="0.1"
                        value={bookForm.temperatureC}
                        onChange={(e) => setBookForm({ ...bookForm, temperatureC: e.target.value })}
                      />
                    </label>
                    <label>
                      HR (bpm)
                      <input
                        type="number"
                        value={bookForm.heartRate}
                        onChange={(e) => setBookForm({ ...bookForm, heartRate: e.target.value })}
                      />
                    </label>
                    <label>
                      SpO2 (%)
                      <input
                        type="number"
                        value={bookForm.spo2}
                        onChange={(e) => setBookForm({ ...bookForm, spo2: e.target.value })}
                      />
                    </label>
                  </div>

                  {triagePreview && (
                    <div className="triage-rationale">
                      <strong>Triage Rationale:</strong> {triagePreview.reasons.join(" • ")}
                    </div>
                  )}

                  <button className="btn btn-primary" type="submit" disabled={!bookForm.slotTime}>
                    Confirm Triaged Booking
                  </button>
                </form>
              </section>

              <section className="card">
                <div className="card-head">
                  <h2>Longitudinal Vitals Trend</h2>
                  <span className="muted small">{vitals.length} readings</span>
                </div>
                <VitalsChart vitals={vitals} />

                <h2 className="mt-20">My Visits &amp; Summaries</h2>
                <div className="visits-list">
                  {appointments.map((a) => (
                    <div key={a.id} className="visit-item">
                      <div className="visit-top">
                        <div>
                          <strong>{a.doctorName}</strong> ({a.specialty})
                          <div className="muted small">
                            {a.appointmentDate} at {a.slotTime} &bull; {a.roomNumber}
                          </div>
                        </div>
                        <span className={`triage-badge triage-${a.triageLevel}`}>
                          {a.triageLevel}
                        </span>
                      </div>
                      <p className="small">{a.symptoms}</p>
                      <div className="visit-actions">
                        <span className="status-chip">{a.status.replace("_", " ")}</span>
                        {a.status === "scheduled" && (
                          <>
                            <button
                              type="button"
                              className="btn btn-sm btn-primary"
                              onClick={() => handleStatusChange(a.id, "checked_in")}
                            >
                              Check In
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm btn-danger"
                              onClick={() => handleStatusChange(a.id, "cancelled")}
                            >
                              Cancel
                            </button>
                          </>
                        )}
                        {a.consultation && (
                          <button
                            type="button"
                            className="btn btn-sm btn-outline"
                            onClick={() => setSelectedSummary(a)}
                          >
                            View Clinical Summary &amp; Rx
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            </div>
          </>
        )}

        {/* DOCTOR WORKBENCH */}
        {user.role === "doctor" && (
          <div className="grid-two">
            <section className="card">
              <div className="card-head">
                <h2>Prioritized Triage Queue</h2>
                <span className="muted small">{user.specialty}</span>
              </div>
              <div className="visits-list">
                {appointments.map((a) => (
                  <div
                    key={a.id}
                    className={`visit-item ${activeVisit?.id === a.id ? "active-card" : ""}`}
                  >
                    <div className="visit-top">
                      <div>
                        <strong>{a.patientName}</strong> &bull; {a.bloodType}
                        <div className="muted small">
                          {a.appointmentDate} {a.slotTime} &bull; Status: {a.status.replace("_", " ")}
                        </div>
                      </div>
                      <span className={`triage-badge triage-${a.triageLevel}`}>
                        {a.triageLevel} ({a.acuityScore})
                      </span>
                    </div>
                    <div className="allergy-strip">
                      Allergies: <strong>{a.allergies}</strong> &bull; Conditions: {a.chronicConditions}
                    </div>
                    <p className="small">{a.symptoms}</p>
                    <div className="muted small">
                      Vitals: HR {a.heartRate ?? "-"} | BP {a.systolicBp ?? "-"} | Temp {a.temperatureC ?? "-"}°C | SpO2 {a.spo2 ?? "-"}%
                    </div>
                    <div className="visit-actions">
                      {["scheduled", "checked_in", "in_consultation"].includes(a.status) && (
                        <button
                          type="button"
                          className="btn btn-sm btn-primary"
                          onClick={async () => {
                            if (a.status !== "in_consultation") {
                              await handleStatusChange(a.id, "in_consultation");
                            }
                            setActiveVisit(a);
                            setSoapForm((prev) => ({
                              ...prev,
                              subjective: `Patient reports: ${a.symptoms}`,
                              objective: `Pain ${a.painLevel}/10, HR ${a.heartRate ?? "N/A"}, BP ${a.systolicBp ?? "N/A"}, Temp ${a.temperatureC ?? "N/A"}°C, SpO2 ${a.spo2 ?? "N/A"}%`,
                            }));
                          }}
                        >
                          Open Consultation
                        </button>
                      )}
                      {a.consultation && (
                        <button
                          type="button"
                          className="btn btn-sm btn-outline"
                          onClick={() => setSelectedSummary(a)}
                        >
                          View Completed Note
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </section>

            <section className="card">
              <div className="card-head">
                <h2>SOAP Note &amp; E-Prescription</h2>
                {activeVisit && <span className="status-chip">{activeVisit.patientName}</span>}
              </div>
              {!activeVisit ? (
                <p className="muted">
                  Select a patient from the prioritized queue on the left to begin consultation documentation.
                </p>
              ) : (
                <form className="stack-form" onSubmit={handleConsultSubmit}>
                  <div className="allergy-strip">
                    Safety Check — Allergies: <strong>{activeVisit.allergies}</strong>
                  </div>
                  <label>
                    Subjective (S)
                    <textarea
                      rows={2}
                      required
                      value={soapForm.subjective}
                      onChange={(e) => setSoapForm({ ...soapForm, subjective: e.target.value })}
                    />
                  </label>
                  <label>
                    Objective (O)
                    <textarea
                      rows={2}
                      required
                      value={soapForm.objective}
                      onChange={(e) => setSoapForm({ ...soapForm, objective: e.target.value })}
                    />
                  </label>
                  <label>
                    Assessment (A)
                    <textarea
                      rows={2}
                      required
                      value={soapForm.assessment}
                      onChange={(e) => setSoapForm({ ...soapForm, assessment: e.target.value })}
                      placeholder="Primary differential diagnosis..."
                    />
                  </label>
                  <label>
                    Plan (P)
                    <textarea
                      rows={2}
                      required
                      value={soapForm.plan}
                      onChange={(e) => setSoapForm({ ...soapForm, plan: e.target.value })}
                      placeholder="Diagnostic labs, therapy, patient guidance..."
                    />
                  </label>

                  <div>
                    <div className="card-head">
                      <span className="field-label">Prescriptions</span>
                      <button
                        type="button"
                        className="btn btn-sm btn-outline"
                        onClick={() =>
                          setSoapForm({
                            ...soapForm,
                            prescriptions: [
                              ...soapForm.prescriptions,
                              { medication: "", dosage: "", frequency: "", durationDays: 7, instructions: "" },
                            ],
                          })
                        }
                      >
                        + Add Medication
                      </button>
                    </div>
                    {soapForm.prescriptions.map((rx, idx) => (
                      <div key={idx} className="rx-row">
                        <input
                          placeholder="Medication"
                          value={rx.medication}
                          onChange={(e) => {
                            const next = [...soapForm.prescriptions];
                            next[idx].medication = e.target.value;
                            setSoapForm({ ...soapForm, prescriptions: next });
                          }}
                        />
                        <input
                          placeholder="Dosage (e.g. 500 mg)"
                          value={rx.dosage}
                          onChange={(e) => {
                            const next = [...soapForm.prescriptions];
                            next[idx].dosage = e.target.value;
                            setSoapForm({ ...soapForm, prescriptions: next });
                          }}
                        />
                        <input
                          placeholder="Frequency"
                          value={rx.frequency}
                          onChange={(e) => {
                            const next = [...soapForm.prescriptions];
                            next[idx].frequency = e.target.value;
                            setSoapForm({ ...soapForm, prescriptions: next });
                          }}
                        />
                        <input
                          type="number"
                          min="1"
                          placeholder="Days"
                          value={rx.durationDays}
                          onChange={(e) => {
                            const next = [...soapForm.prescriptions];
                            next[idx].durationDays = Number(e.target.value);
                            setSoapForm({ ...soapForm, prescriptions: next });
                          }}
                        />
                      </div>
                    ))}
                  </div>

                  <label>
                    Follow-up Date (Optional)
                    <input
                      type="date"
                      value={soapForm.followUpDate}
                      onChange={(e) => setSoapForm({ ...soapForm, followUpDate: e.target.value })}
                    />
                  </label>

                  <button className="btn btn-primary" type="submit">
                    Sign &amp; Complete Consultation
                  </button>
                </form>
              )}
            </section>
          </div>
        )}

        {/* ADMIN CONSOLE */}
        {user.role === "admin" && adminMetrics && (
          <>
            <div className="kpi-row">
              <div className="card">
                <div className="muted small">Total Clinic Visits</div>
                <strong className="big-num">{adminMetrics.totalAppointments}</strong>
              </div>
              <div className="card">
                <div className="muted small">Registered Patients</div>
                <strong className="big-num">{adminMetrics.activePatients}</strong>
              </div>
              <div className="card">
                <div className="muted small">Active Physicians</div>
                <strong className="big-num">{adminMetrics.activeDoctors}</strong>
              </div>
              <div className="card">
                <div className="muted small">Triage Distribution</div>
                <div className="triage-pills">
                  {adminMetrics.triageBreakdown.map((t) => (
                    <span key={t.level} className={`triage-badge triage-${t.level}`}>
                      {t.level}: {t.count}
                    </span>
                  ))}
                </div>
              </div>
            </div>

            <div className="grid-two mt-20">
              <section className="card">
                <h2>Physician Roster &amp; Availability</h2>
                <div className="visits-list">
                  {doctors.map((d) => (
                    <div key={d.id} className="visit-item">
                      <div className="visit-top">
                        <div>
                          <strong>{d.fullName}</strong> &bull; {d.specialty}
                          <div className="muted small">
                            {d.roomNumber} &bull; {d.startHour}:00–{d.endHour}:00
                          </div>
                        </div>
                        <button
                          type="button"
                          className={`btn btn-sm ${d.isActive ? "btn-danger" : "btn-primary"}`}
                          onClick={() => handleToggleDoctor(d.id)}
                        >
                          {d.isActive ? "Pause Schedule" : "Activate"}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </section>

              <section className="card">
                <h2>Onboard New Physician</h2>
                <form className="stack-form" onSubmit={handleAddDoctor}>
                  <label>
                    Doctor Full Name
                    <input
                      required
                      value={newDoctor.fullName}
                      onChange={(e) => setNewDoctor({ ...newDoctor, fullName: e.target.value })}
                      placeholder="Dr. Samuel Cho, MD"
                    />
                  </label>
                  <label>
                    Clinic Email
                    <input
                      type="email"
                      required
                      value={newDoctor.email}
                      onChange={(e) => setNewDoctor({ ...newDoctor, email: e.target.value })}
                      placeholder="samuel.cho@caresync.health"
                    />
                  </label>
                  <div className="two-col">
                    <label>
                      Specialty
                      <input
                        required
                        value={newDoctor.specialty}
                        onChange={(e) => setNewDoctor({ ...newDoctor, specialty: e.target.value })}
                      />
                    </label>
                    <label>
                      Room
                      <input
                        required
                        value={newDoctor.roomNumber}
                        onChange={(e) => setNewDoctor({ ...newDoctor, roomNumber: e.target.value })}
                      />
                    </label>
                  </div>
                  <button className="btn btn-primary" type="submit">
                    Add Physician to Roster
                  </button>
                </form>
              </section>
            </div>
          </>
        )}
      </main>

      {/* PRINTABLE CLINICAL SUMMARY MODAL */}
      {selectedSummary && selectedSummary.consultation && (
        <div className="modal-backdrop">
          <div className="modal-box">
            <div className="card-head">
              <h2>Clinical Visit Summary &amp; Prescription</h2>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() => setSelectedSummary(null)}
              >
                Close
              </button>
            </div>
            <p className="small muted">
              Patient: <strong>{selectedSummary.patientName}</strong> &bull; Physician:{" "}
              <strong>{selectedSummary.doctorName}</strong> &bull; Date: {selectedSummary.appointmentDate}
            </p>
            <div className="soap-grid">
              <div><strong>Subjective:</strong> {selectedSummary.consultation.subjective}</div>
              <div><strong>Objective:</strong> {selectedSummary.consultation.objective}</div>
              <div><strong>Assessment:</strong> {selectedSummary.consultation.assessment}</div>
              <div><strong>Plan:</strong> {selectedSummary.consultation.plan}</div>
            </div>
            {selectedSummary.consultation.prescriptions.length > 0 && (
              <>
                <h3>Prescribed Medications</h3>
                <ul className="rx-list">
                  {selectedSummary.consultation.prescriptions.map((rx) => (
                    <li key={rx.id}>
                      <strong>{rx.medication}</strong> — {rx.dosage}, {rx.frequency} ({rx.durationDays} days).{" "}
                      {rx.instructions}
                    </li>
                  ))}
                </ul>
              </>
            )}
            <div className="mt-20">
              <button className="btn btn-primary" type="button" onClick={() => window.print()}>
                Print Visit Report
              </button>
            </div>
          </div>
        </div>
      )}

      {toast && <div className={`toast ${toast.isError ? "error" : ""}`}>{toast.msg}</div>}
    </div>
  );
}
