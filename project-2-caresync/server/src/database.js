/**
 * SQLite schema initialization and realistic clinical seed data for CareSync.
 * Uses Node.js built-in node:sqlite DatabaseSync.
 */
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");
const { hashPassword } = require("./security");
const { computeTriageAssessment } = require("./triage");

const DEFAULT_DB_PATH = path.resolve(__dirname, "..", "caresync.db");

function createDatabase(dbPath = DEFAULT_DB_PATH, seedIfEmpty = true) {
  const db = new DatabaseSync(dbPath);
  db.exec("PRAGMA foreign_keys = ON;");

  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      full_name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('patient', 'doctor', 'admin')),
      phone TEXT DEFAULT '',
      date_of_birth TEXT DEFAULT '',
      blood_type TEXT DEFAULT 'O+',
      allergies TEXT DEFAULT 'None reported',
      chronic_conditions TEXT DEFAULT 'None reported',
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS doctors (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
      specialty TEXT NOT NULL,
      room_number TEXT NOT NULL,
      start_hour INTEGER NOT NULL DEFAULT 9,
      end_hour INTEGER NOT NULL DEFAULT 17,
      bio TEXT DEFAULT '',
      is_active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS appointments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      patient_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      doctor_id INTEGER NOT NULL REFERENCES doctors(id) ON DELETE CASCADE,
      appointment_date TEXT NOT NULL,
      slot_time TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'scheduled'
        CHECK(status IN ('scheduled', 'checked_in', 'in_consultation', 'completed', 'cancelled')),
      symptoms TEXT NOT NULL,
      red_flags_json TEXT NOT NULL DEFAULT '[]',
      pain_level INTEGER NOT NULL DEFAULT 0,
      temperature_c REAL,
      heart_rate INTEGER,
      systolic_bp INTEGER,
      spo2 INTEGER,
      acuity_score INTEGER NOT NULL,
      triage_level TEXT NOT NULL CHECK(triage_level IN ('CRITICAL', 'URGENT', 'STANDARD', 'ROUTINE')),
      triage_rank INTEGER NOT NULL,
      triage_reasons_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE UNIQUE INDEX IF NOT EXISTS idx_unique_active_slot
      ON appointments(doctor_id, appointment_date, slot_time)
      WHERE status != 'cancelled';

    CREATE TABLE IF NOT EXISTS consultations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      appointment_id INTEGER NOT NULL UNIQUE REFERENCES appointments(id) ON DELETE CASCADE,
      doctor_id INTEGER NOT NULL REFERENCES doctors(id),
      subjective TEXT NOT NULL,
      objective TEXT NOT NULL,
      assessment TEXT NOT NULL,
      plan TEXT NOT NULL,
      follow_up_date TEXT DEFAULT '',
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS prescriptions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      consultation_id INTEGER NOT NULL REFERENCES consultations(id) ON DELETE CASCADE,
      medication TEXT NOT NULL,
      dosage TEXT NOT NULL,
      frequency TEXT NOT NULL,
      duration_days INTEGER NOT NULL,
      instructions TEXT DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS vitals_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      patient_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      recorded_at TEXT NOT NULL,
      heart_rate INTEGER,
      systolic_bp INTEGER,
      temperature_c REAL,
      spo2 INTEGER
    );
  `);

  if (seedIfEmpty) {
    const row = db.prepare("SELECT COUNT(*) AS cnt FROM users").get();
    if (row.cnt === 0) {
      seedDatabase(db);
    }
  }

  return db;
}

function seedDatabase(db) {
  const demoPass = hashPassword("CareSync#2026");

  const insertUser = db.prepare(`
    INSERT INTO users (full_name, email, password_hash, role, phone, date_of_birth, blood_type, allergies, chronic_conditions)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const adminId = insertUser.run(
    "Maya Lin (Clinic Ops)",
    "admin@caresync.health",
    demoPass,
    "admin",
    "555-0100",
    "1988-04-12",
    "A+",
    "None",
    "None"
  ).lastInsertRowid;

  const doc1UserId = insertUser.run(
    "Dr. Elena Vance, MD",
    "elena.vance@caresync.health",
    demoPass,
    "doctor",
    "555-0111",
    "1980-09-21",
    "O+",
    "None",
    "None"
  ).lastInsertRowid;

  const doc2UserId = insertUser.run(
    "Dr. Marcus Sterling, MD",
    "marcus.sterling@caresync.health",
    demoPass,
    "doctor",
    "555-0112",
    "1977-02-14",
    "B+",
    "None",
    "None"
  ).lastInsertRowid;

  const doc3UserId = insertUser.run(
    "Dr. Priya Nair, MD",
    "priya.nair@caresync.health",
    demoPass,
    "doctor",
    "555-0113",
    "1985-11-03",
    "AB+",
    "None",
    "None"
  ).lastInsertRowid;

  const pat1Id = insertUser.run(
    "Alex Rivera",
    "alex.rivera@patient.io",
    demoPass,
    "patient",
    "555-0191",
    "1993-07-18",
    "O+",
    "Penicillin (Anaphylaxis), Sulfa drugs",
    "Mild Asthma"
  ).lastInsertRowid;

  const pat2Id = insertUser.run(
    "Jordan Kim",
    "jordan.kim@patient.io",
    demoPass,
    "patient",
    "555-0192",
    "1984-12-05",
    "A-",
    "Latex",
    "Hypertension (Stage 1)"
  ).lastInsertRowid;

  const pat3Id = insertUser.run(
    "Sophia Patel",
    "sophia.patel@patient.io",
    demoPass,
    "patient",
    "555-0193",
    "2001-03-27",
    "B+",
    "None reported",
    "None reported"
  ).lastInsertRowid;

  const insertDoc = db.prepare(`
    INSERT INTO doctors (user_id, specialty, room_number, start_hour, end_hour, bio, is_active)
    VALUES (?, ?, ?, ?, ?, ?, 1)
  `);

  const doc1Id = insertDoc.run(
    doc1UserId,
    "Cardiology & Acute Care",
    "Suite 204",
    9,
    17,
    "Board-certified cardiologist specializing in chest pain triage and hypertension management."
  ).lastInsertRowid;

  const doc2Id = insertDoc.run(
    doc2UserId,
    "Internal Medicine",
    "Suite 108",
    9,
    17,
    "Primary and urgent internal medicine physician with 15+ years in diagnostic triage."
  ).lastInsertRowid;

  const doc3Id = insertDoc.run(
    doc3UserId,
    "Pulmonology & Respiratory",
    "Suite 310",
    10,
    18,
    "Respiratory specialist focused on asthma, acute bronchitis, and SpO2 monitoring."
  ).lastInsertRowid;

  // Historical vitals for Alex Rivera
  const insertVitals = db.prepare(`
    INSERT INTO vitals_history (patient_id, recorded_at, heart_rate, systolic_bp, temperature_c, spo2)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  [
    ["2026-09-12", 74, 122, 36.7, 98],
    ["2026-10-18", 78, 126, 36.8, 97],
    ["2026-11-22", 82, 130, 37.1, 96],
    ["2026-12-29", 96, 144, 38.4, 94],
  ].forEach(([dt, hr, bp, tmp, spo2]) => {
    insertVitals.run(pat1Id, dt, hr, bp, tmp, spo2);
  });

  // Seed appointments across triage levels
  const insertAppt = db.prepare(`
    INSERT INTO appointments (
      patient_id, doctor_id, appointment_date, slot_time, status, symptoms,
      red_flags_json, pain_level, temperature_c, heart_rate, systolic_bp, spo2,
      acuity_score, triage_level, triage_rank, triage_reasons_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const today = "2026-12-29";
  const tomorrow = "2026-12-30";

  const seedAppts = [
    {
      patientId: pat2Id,
      doctorId: doc1Id,
      date: today,
      slot: "10:30",
      status: "checked_in",
      symptoms: "Tight chest pressure radiating to left jaw for 40 minutes, lightheaded",
      redFlags: ["chest_pain", "shortness_of_breath"],
      painLevel: 8,
      temperatureC: 37.0,
      heartRate: 118,
      systolicBp: 168,
      spo2: 93,
    },
    {
      patientId: pat1Id,
      doctorId: doc1Id,
      date: today,
      slot: "11:00",
      status: "checked_in",
      symptoms: "Persistent dry cough, wheezing after cold air exposure, mild fever",
      redFlags: [],
      painLevel: 4,
      temperatureC: 38.4,
      heartRate: 96,
      systolicBp: 144,
      spo2: 94,
    },
    {
      patientId: pat3Id,
      doctorId: doc2Id,
      date: today,
      slot: "11:30",
      status: "scheduled",
      symptoms: "Annual wellness check and blood panel review",
      redFlags: [],
      painLevel: 0,
      temperatureC: 36.6,
      heartRate: 70,
      systolicBp: 116,
      spo2: 99,
    },
    {
      patientId: pat1Id,
      doctorId: doc2Id,
      date: "2026-11-22",
      slot: "14:00",
      status: "completed",
      symptoms: "Seasonal asthma flare-up and mild sinus congestion",
      redFlags: [],
      painLevel: 3,
      temperatureC: 37.1,
      heartRate: 82,
      systolicBp: 130,
      spo2: 96,
    },
    {
      patientId: pat1Id,
      doctorId: doc3Id,
      date: tomorrow,
      slot: "10:30",
      status: "scheduled",
      symptoms: "Follow-up spirometry and inhaler step-down check",
      redFlags: [],
      painLevel: 1,
      temperatureC: 36.7,
      heartRate: 74,
      systolicBp: 120,
      spo2: 98,
    },
  ];

  const insertedIds = [];
  for (const a of seedAppts) {
    const triage = computeTriageAssessment(a);
    const res = insertAppt.run(
      a.patientId,
      a.doctorId,
      a.date,
      a.slot,
      a.status,
      a.symptoms,
      JSON.stringify(a.redFlags),
      a.painLevel,
      a.temperatureC,
      a.heartRate,
      a.systolicBp,
      a.spo2,
      triage.acuityScore,
      triage.triageLevel,
      triage.triageRank,
      JSON.stringify(triage.reasons)
    );
    insertedIds.push(res.lastInsertRowid);
  }

  // Completed consultation + prescription for Alex Rivera's November visit
  const completedApptId = insertedIds[3];
  const consultId = db
    .prepare(
      `INSERT INTO consultations (appointment_id, doctor_id, subjective, objective, assessment, plan, follow_up_date)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      completedApptId,
      doc2Id,
      "Patient reports 4 days of mild wheezing triggered by cold weather and nasal congestion.",
      "Vitals stable: SpO2 96%, HR 82 bpm, Temp 37.1°C. Mild expiratory wheeze bilaterally.",
      "Mild intermittent asthma exacerbation triggered by upper respiratory irritation.",
      "Continue Albuterol rescue inhaler PRN; add daily Budesonide controller for 30 days; follow up in 4 weeks.",
      "2026-12-30"
    ).lastInsertRowid;

  db.prepare(
    `INSERT INTO prescriptions (consultation_id, medication, dosage, frequency, duration_days, instructions)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(
    consultId,
    "Budesonide Inhaler",
    "180 mcg",
    "2 puffs twice daily",
    30,
    "Rinse mouth with water after each inhalation."
  );

  void adminId;
}

module.exports = {
  createDatabase,
  DEFAULT_DB_PATH,
};
