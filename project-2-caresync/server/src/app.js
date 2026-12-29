/**
 * CareSync Express Application: RBAC Auth, Triage Queue, Conflict-Free Scheduling,
 * SOAP Consultations, Prescriptions, Vitals Tracking, and Admin Operations.
 */
const express = require("express");
const cors = require("cors");
const { createDatabase, DEFAULT_DB_PATH } = require("./database");
const { hashPassword, verifyPassword, signToken, verifyToken } = require("./security");
const { computeTriageAssessment } = require("./triage");
const {
  HttpError,
  assertNonEmptyString,
  assertEmail,
  assertIsoDate,
  assertTimeSlot,
  assertOptionalNumber,
} = require("./validators");

function generateTimeSlots(startHour, endHour) {
  const slots = [];
  for (let h = startHour; h < endHour; h += 1) {
    const hh = String(h).padStart(2, "0");
    slots.push(`${hh}:00`);
    slots.push(`${hh}:30`);
  }
  return slots;
}

function formatAppointmentRow(row) {
  return {
    id: row.id,
    patientId: row.patient_id,
    patientName: row.patient_name,
    patientEmail: row.patient_email,
    bloodType: row.blood_type,
    allergies: row.allergies,
    chronicConditions: row.chronic_conditions,
    doctorId: row.doctor_id,
    doctorName: row.doctor_name,
    specialty: row.specialty,
    roomNumber: row.room_number,
    appointmentDate: row.appointment_date,
    slotTime: row.slot_time,
    status: row.status,
    symptoms: row.symptoms,
    redFlags: JSON.parse(row.red_flags_json || "[]"),
    painLevel: row.pain_level,
    temperatureC: row.temperature_c,
    heartRate: row.heart_rate,
    systolicBp: row.systolic_bp,
    spo2: row.spo2,
    acuityScore: row.acuity_score,
    triageLevel: row.triage_level,
    triageRank: row.triage_rank,
    triageReasons: JSON.parse(row.triage_reasons_json || "[]"),
    createdAt: row.created_at,
  };
}

function createApp(dbPath = DEFAULT_DB_PATH, seedIfEmpty = true) {
  const app = express();
  const db = createDatabase(dbPath, seedIfEmpty);
  app.locals.db = db;

  app.use(cors());
  app.use(express.json());

  function requireAuth(req, _res, next) {
    const authHeader = req.headers.authorization || "";
    const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : null;
    const payload = verifyToken(token);
    if (!payload) {
      return next(new HttpError(401, "Authentication required. Please log in."));
    }
    req.user = payload;
    return next();
  }

  function requireRole(...roles) {
    return (req, _res, next) => {
      if (!req.user || !roles.includes(req.user.role)) {
        return next(new HttpError(403, "Insufficient permissions for this action."));
      }
      return next();
    };
  }

  app.get("/api/health", (_req, res) => {
    res.json({ status: "ok", service: "CareSync" });
  });

  // --- AUTHENTICATION ---
  app.post("/api/auth/register", (req, res, next) => {
    try {
      const fullName = assertNonEmptyString(req.body.fullName, "fullName", 2, 100);
      const email = assertEmail(req.body.email);
      const password = assertNonEmptyString(req.body.password, "password", 8, 100);
      const phone = String(req.body.phone || "").trim().slice(0, 30);
      const dob = String(req.body.dateOfBirth || "").trim().slice(0, 10);
      const bloodType = String(req.body.bloodType || "O+").trim().slice(0, 5);
      const allergies = String(req.body.allergies || "None reported").trim().slice(0, 200);
      const chronicConditions = String(req.body.chronicConditions || "None reported").trim().slice(0, 200);

      const existing = db.prepare("SELECT id FROM users WHERE email = ?").get(email);
      if (existing) {
        throw new HttpError(409, "An account with this email already exists.");
      }

      const passwordHash = hashPassword(password);
      const result = db
        .prepare(
          `INSERT INTO users (full_name, email, password_hash, role, phone, date_of_birth, blood_type, allergies, chronic_conditions)
           VALUES (?, ?, ?, 'patient', ?, ?, ?, ?, ?)`
        )
        .run(fullName, email, passwordHash, phone, dob, bloodType, allergies, chronicConditions);

      const user = db
        .prepare(
          "SELECT id, full_name, email, role, blood_type, allergies, chronic_conditions FROM users WHERE id = ?"
        )
        .get(result.lastInsertRowid);

      const token = signToken({ userId: user.id, email: user.email, role: user.role });
      res.status(201).json({
        token,
        user: {
          id: user.id,
          fullName: user.full_name,
          email: user.email,
          role: user.role,
          bloodType: user.blood_type,
          allergies: user.allergies,
          chronicConditions: user.chronic_conditions,
        },
      });
    } catch (err) {
      next(err);
    }
  });

  app.post("/api/auth/login", (req, res, next) => {
    try {
      const email = assertEmail(req.body.email);
      const password = assertNonEmptyString(req.body.password, "password", 4, 100);

      const user = db.prepare("SELECT * FROM users WHERE email = ?").get(email);
      if (!user || !verifyPassword(password, user.password_hash)) {
        throw new HttpError(401, "Invalid email or password.");
      }

      let doctorProfile = null;
      if (user.role === "doctor") {
        doctorProfile = db
          .prepare("SELECT id, specialty, room_number, is_active FROM doctors WHERE user_id = ?")
          .get(user.id);
      }

      const token = signToken({
        userId: user.id,
        email: user.email,
        role: user.role,
        doctorId: doctorProfile ? doctorProfile.id : null,
      });

      res.json({
        token,
        user: {
          id: user.id,
          fullName: user.full_name,
          email: user.email,
          role: user.role,
          bloodType: user.blood_type,
          allergies: user.allergies,
          chronicConditions: user.chronic_conditions,
          doctorId: doctorProfile ? doctorProfile.id : null,
          specialty: doctorProfile ? doctorProfile.specialty : null,
        },
      });
    } catch (err) {
      next(err);
    }
  });

  app.get("/api/auth/me", requireAuth, (req, res) => {
    const user = db
      .prepare(
        "SELECT id, full_name, email, role, phone, date_of_birth, blood_type, allergies, chronic_conditions FROM users WHERE id = ?"
      )
      .get(req.user.userId);
    const doctorProfile =
      user.role === "doctor"
        ? db.prepare("SELECT id, specialty, room_number, is_active FROM doctors WHERE user_id = ?").get(user.id)
        : null;
    res.json({
      user: {
        id: user.id,
        fullName: user.full_name,
        email: user.email,
        role: user.role,
        phone: user.phone,
        dateOfBirth: user.date_of_birth,
        bloodType: user.blood_type,
        allergies: user.allergies,
        chronicConditions: user.chronic_conditions,
        doctorId: doctorProfile ? doctorProfile.id : null,
        specialty: doctorProfile ? doctorProfile.specialty : null,
      },
    });
  });

  // --- DOCTORS & SLOT AVAILABILITY ---
  app.get("/api/doctors", requireAuth, (_req, res) => {
    const rows = db
      .prepare(
        `SELECT d.id, d.user_id, u.full_name, u.email, d.specialty, d.room_number,
                d.start_hour, d.end_hour, d.bio, d.is_active
         FROM doctors d
         JOIN users u ON u.id = d.user_id
         ORDER BY d.id ASC`
      )
      .all();

    res.json({
      doctors: rows.map((r) => ({
        id: r.id,
        userId: r.user_id,
        fullName: r.full_name,
        email: r.email,
        specialty: r.specialty,
        roomNumber: r.room_number,
        startHour: r.start_hour,
        endHour: r.end_hour,
        bio: r.bio,
        isActive: Boolean(r.is_active),
      })),
    });
  });

  app.get("/api/doctors/:doctorId/slots", requireAuth, (req, res, next) => {
    try {
      const doctorId = Number(req.params.doctorId);
      const date = assertIsoDate(req.query.date, "date");

      const doc = db.prepare("SELECT * FROM doctors WHERE id = ?").get(doctorId);
      if (!doc || !doc.is_active) {
        throw new HttpError(404, "Active doctor not found.");
      }

      const booked = db
        .prepare(
          `SELECT slot_time FROM appointments
           WHERE doctor_id = ? AND appointment_date = ? AND status != 'cancelled'`
        )
        .all(doctorId, date)
        .map((r) => r.slot_time);

      const bookedSet = new Set(booked);
      const allSlots = generateTimeSlots(doc.start_hour, doc.end_hour);
      const slots = allSlots.map((time) => ({
        time,
        available: !bookedSet.has(time),
      }));

      res.json({ doctorId, date, slots });
    } catch (err) {
      next(err);
    }
  });

  // --- APPOINTMENTS & TRIAGE ---
  app.post("/api/triage/preview", requireAuth, (req, res) => {
    const assessment = computeTriageAssessment(req.body || {});
    res.json(assessment);
  });

  app.get("/api/appointments", requireAuth, (req, res) => {
    const { role, userId, doctorId } = req.user;
    let whereClause = "1=1";
    const params = [];

    if (role === "patient") {
      whereClause = "a.patient_id = ?";
      params.push(userId);
    } else if (role === "doctor") {
      whereClause = "a.doctor_id = ?";
      params.push(doctorId);
    }

    const rows = db
      .prepare(
        `SELECT a.*,
                p.full_name AS patient_name, p.email AS patient_email,
                p.blood_type, p.allergies, p.chronic_conditions,
                du.full_name AS doctor_name, d.specialty, d.room_number
         FROM appointments a
         JOIN users p ON p.id = a.patient_id
         JOIN doctors d ON d.id = a.doctor_id
         JOIN users du ON du.id = d.user_id
         WHERE ${whereClause}
         ORDER BY
           CASE a.status WHEN 'in_consultation' THEN 0 WHEN 'checked_in' THEN 1 WHEN 'scheduled' THEN 2 WHEN 'completed' THEN 3 ELSE 4 END,
           a.triage_rank DESC,
           a.appointment_date ASC,
           a.slot_time ASC`
      )
      .all(...params);

    const appointments = rows.map(formatAppointmentRow);

    // Attach consultation + prescriptions for completed visits
    for (const appt of appointments) {
      const consult = db
        .prepare("SELECT * FROM consultations WHERE appointment_id = ?")
        .get(appt.id);
      if (consult) {
        const meds = db
          .prepare("SELECT * FROM prescriptions WHERE consultation_id = ?")
          .all(consult.id);
        appt.consultation = {
          id: consult.id,
          subjective: consult.subjective,
          objective: consult.objective,
          assessment: consult.assessment,
          plan: consult.plan,
          followUpDate: consult.follow_up_date,
          createdAt: consult.created_at,
          prescriptions: meds.map((m) => ({
            id: m.id,
            medication: m.medication,
            dosage: m.dosage,
            frequency: m.frequency,
            durationDays: m.duration_days,
            instructions: m.instructions,
          })),
        };
      }
    }

    res.json({ appointments });
  });

  app.post("/api/appointments", requireAuth, requireRole("patient", "admin"), (req, res, next) => {
    try {
      const doctorId = Number(req.body.doctorId);
      const appointmentDate = assertIsoDate(req.body.appointmentDate, "appointmentDate");
      const slotTime = assertTimeSlot(req.body.slotTime);
      const symptoms = assertNonEmptyString(req.body.symptoms, "symptoms", 5, 600);
      const painLevel = assertOptionalNumber(req.body.painLevel ?? 0, "painLevel", 0, 10) ?? 0;
      const temperatureC = assertOptionalNumber(req.body.temperatureC, "temperatureC", 33, 43);
      const heartRate = assertOptionalNumber(req.body.heartRate, "heartRate", 30, 220);
      const systolicBp = assertOptionalNumber(req.body.systolicBp, "systolicBp", 60, 260);
      const spo2 = assertOptionalNumber(req.body.spo2, "spo2", 60, 100);
      const redFlags = Array.isArray(req.body.redFlags) ? req.body.redFlags : [];

      const doc = db.prepare("SELECT * FROM doctors WHERE id = ? AND is_active = 1").get(doctorId);
      if (!doc) {
        throw new HttpError(404, "Selected doctor is not active.");
      }

      const validSlots = generateTimeSlots(doc.start_hour, doc.end_hour);
      if (!validSlots.includes(slotTime)) {
        throw new HttpError(400, "Selected time slot is outside the doctor's clinic hours.");
      }

      const patientId =
        req.user.role === "admin" && req.body.patientId
          ? Number(req.body.patientId)
          : req.user.userId;

      const triage = computeTriageAssessment({
        symptoms,
        redFlags,
        painLevel,
        temperatureC,
        heartRate,
        systolicBp,
        spo2,
      });

      let apptId;
      try {
        db.exec("BEGIN IMMEDIATE;");
        const clash = db
          .prepare(
            `SELECT id FROM appointments
             WHERE doctor_id = ? AND appointment_date = ? AND slot_time = ? AND status != 'cancelled'`
          )
          .get(doctorId, appointmentDate, slotTime);
        if (clash) {
          throw new HttpError(409, "This time slot was just booked. Please select another slot.");
        }

        const insertRes = db
          .prepare(
            `INSERT INTO appointments (
              patient_id, doctor_id, appointment_date, slot_time, status, symptoms,
              red_flags_json, pain_level, temperature_c, heart_rate, systolic_bp, spo2,
              acuity_score, triage_level, triage_rank, triage_reasons_json
            ) VALUES (?, ?, ?, ?, 'scheduled', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            patientId,
            doctorId,
            appointmentDate,
            slotTime,
            symptoms,
            JSON.stringify(redFlags),
            Math.round(painLevel),
            temperatureC,
            heartRate !== null ? Math.round(heartRate) : null,
            systolicBp !== null ? Math.round(systolicBp) : null,
            spo2 !== null ? Math.round(spo2) : null,
            triage.acuityScore,
            triage.triageLevel,
            triage.triageRank,
            JSON.stringify(triage.reasons)
          );
        apptId = insertRes.lastInsertRowid;

        if (heartRate !== null || systolicBp !== null || temperatureC !== null || spo2 !== null) {
          db.prepare(
            `INSERT INTO vitals_history (patient_id, recorded_at, heart_rate, systolic_bp, temperature_c, spo2)
             VALUES (?, ?, ?, ?, ?, ?)`
          ).run(
            patientId,
            appointmentDate,
            heartRate !== null ? Math.round(heartRate) : null,
            systolicBp !== null ? Math.round(systolicBp) : null,
            temperatureC,
            spo2 !== null ? Math.round(spo2) : null
          );
        }

        db.exec("COMMIT;");
      } catch (err) {
        try {
          db.exec("ROLLBACK;");
        } catch {
          // ignore rollback errors if not in transaction
        }
        throw err;
      }

      const row = db
        .prepare(
          `SELECT a.*, p.full_name AS patient_name, p.email AS patient_email,
                  p.blood_type, p.allergies, p.chronic_conditions,
                  du.full_name AS doctor_name, d.specialty, d.room_number
           FROM appointments a
           JOIN users p ON p.id = a.patient_id
           JOIN doctors d ON d.id = a.doctor_id
           JOIN users du ON du.id = d.user_id
           WHERE a.id = ?`
        )
        .get(apptId);

      res.status(201).json({ appointment: formatAppointmentRow(row) });
    } catch (err) {
      next(err);
    }
  });

  app.patch("/api/appointments/:id/status", requireAuth, (req, res, next) => {
    try {
      const apptId = Number(req.params.id);
      const nextStatus = String(req.body.status || "").trim();
      const allowedStatuses = new Set(["checked_in", "in_consultation", "completed", "cancelled"]);
      if (!allowedStatuses.has(nextStatus)) {
        throw new HttpError(400, "Invalid appointment status.");
      }

      const existing = db.prepare("SELECT * FROM appointments WHERE id = ?").get(apptId);
      if (!existing) {
        throw new HttpError(404, "Appointment not found.");
      }

      if (req.user.role === "patient") {
        if (existing.patient_id !== req.user.userId) {
          throw new HttpError(403, "Cannot modify another patient's appointment.");
        }
        if (!["checked_in", "cancelled"].includes(nextStatus)) {
          throw new HttpError(403, "Patients may only check in or cancel appointments.");
        }
      }

      if (req.user.role === "doctor" && existing.doctor_id !== req.user.doctorId) {
        throw new HttpError(403, "Cannot modify another doctor's appointment.");
      }

      db.prepare("UPDATE appointments SET status = ? WHERE id = ?").run(nextStatus, apptId);
      res.json({ id: apptId, status: nextStatus });
    } catch (err) {
      next(err);
    }
  });

  // --- DOCTOR CONSULTATIONS & PRESCRIPTIONS ---
  app.post(
    "/api/appointments/:id/consultation",
    requireAuth,
    requireRole("doctor"),
    (req, res, next) => {
      try {
        const apptId = Number(req.params.id);
        const appt = db.prepare("SELECT * FROM appointments WHERE id = ?").get(apptId);
        if (!appt) {
          throw new HttpError(404, "Appointment not found.");
        }
        if (appt.doctor_id !== req.user.doctorId) {
          throw new HttpError(403, "You can only document consultations for your own patients.");
        }

        const subjective = assertNonEmptyString(req.body.subjective, "subjective", 5, 1000);
        const objective = assertNonEmptyString(req.body.objective, "objective", 5, 1000);
        const assessment = assertNonEmptyString(req.body.assessment, "assessment", 5, 1000);
        const plan = assertNonEmptyString(req.body.plan, "plan", 5, 1000);
        const followUpDate = req.body.followUpDate ? assertIsoDate(req.body.followUpDate, "followUpDate") : "";
        const prescriptions = Array.isArray(req.body.prescriptions) ? req.body.prescriptions : [];

        for (const rx of prescriptions) {
          assertNonEmptyString(rx.medication, "medication", 2, 120);
          assertNonEmptyString(rx.dosage, "dosage", 1, 80);
          assertNonEmptyString(rx.frequency, "frequency", 2, 120);
          const days = Number(rx.durationDays);
          if (!Number.isInteger(days) || days < 1 || days > 365) {
            throw new HttpError(400, "durationDays must be an integer between 1 and 365.");
          }
        }

        let consultId;
        db.exec("BEGIN IMMEDIATE;");
        try {
          const existing = db
            .prepare("SELECT id FROM consultations WHERE appointment_id = ?")
            .get(apptId);
          if (existing) {
            throw new HttpError(409, "Consultation SOAP note already recorded for this visit.");
          }

          consultId = db
            .prepare(
              `INSERT INTO consultations (appointment_id, doctor_id, subjective, objective, assessment, plan, follow_up_date)
               VALUES (?, ?, ?, ?, ?, ?, ?)`
            )
            .run(apptId, req.user.doctorId, subjective, objective, assessment, plan, followUpDate)
            .lastInsertRowid;

          const insertRx = db.prepare(
            `INSERT INTO prescriptions (consultation_id, medication, dosage, frequency, duration_days, instructions)
             VALUES (?, ?, ?, ?, ?, ?)`
          );
          for (const rx of prescriptions) {
            insertRx.run(
              consultId,
              rx.medication.trim(),
              rx.dosage.trim(),
              rx.frequency.trim(),
              Number(rx.durationDays),
              String(rx.instructions || "").trim().slice(0, 240)
            );
          }

          db.prepare("UPDATE appointments SET status = 'completed' WHERE id = ?").run(apptId);
          db.exec("COMMIT;");
        } catch (err) {
          try {
            db.exec("ROLLBACK;");
          } catch {
            // ignore
          }
          throw err;
        }

        res.status(201).json({ consultationId: consultId, status: "completed" });
      } catch (err) {
        next(err);
      }
    }
  );

  // --- VITALS HISTORY ---
  app.get("/api/patients/:patientId/vitals", requireAuth, (req, res, next) => {
    try {
      const patientId = Number(req.params.patientId);
      if (req.user.role === "patient" && req.user.userId !== patientId) {
        throw new HttpError(403, "Cannot view another patient's vitals.");
      }
      const rows = db
        .prepare(
          `SELECT id, recorded_at, heart_rate, systolic_bp, temperature_c, spo2
           FROM vitals_history
           WHERE patient_id = ?
           ORDER BY recorded_at ASC, id ASC`
        )
        .all(patientId);
      res.json({
        vitals: rows.map((r) => ({
          id: r.id,
          recordedAt: r.recorded_at,
          heartRate: r.heart_rate,
          systolicBp: r.systolic_bp,
          temperatureC: r.temperature_c,
          spo2: r.spo2,
        })),
      });
    } catch (err) {
      next(err);
    }
  });

  // --- ADMIN OPERATIONS ---
  app.get("/api/admin/metrics", requireAuth, requireRole("admin"), (_req, res) => {
    const totalAppointments = db.prepare("SELECT COUNT(*) AS cnt FROM appointments").get().cnt;
    const activePatients = db
      .prepare("SELECT COUNT(*) AS cnt FROM users WHERE role = 'patient'")
      .get().cnt;
    const activeDoctors = db
      .prepare("SELECT COUNT(*) AS cnt FROM doctors WHERE is_active = 1")
      .get().cnt;

    const triageBreakdown = db
      .prepare(
        `SELECT triage_level AS level, COUNT(*) AS count
         FROM appointments
         WHERE status != 'cancelled'
         GROUP BY triage_level`
      )
      .all();

    const doctorWorkload = db
      .prepare(
        `SELECT du.full_name AS doctorName, d.specialty, COUNT(a.id) AS totalVisits
         FROM doctors d
         JOIN users du ON du.id = d.user_id
         LEFT JOIN appointments a ON a.doctor_id = d.id AND a.status != 'cancelled'
         GROUP BY d.id`
      )
      .all();

    res.json({
      totalAppointments,
      activePatients,
      activeDoctors,
      triageBreakdown,
      doctorWorkload,
    });
  });

  app.post("/api/admin/doctors", requireAuth, requireRole("admin"), (req, res, next) => {
    try {
      const fullName = assertNonEmptyString(req.body.fullName, "fullName", 3, 100);
      const email = assertEmail(req.body.email);
      const specialty = assertNonEmptyString(req.body.specialty, "specialty", 3, 100);
      const roomNumber = assertNonEmptyString(req.body.roomNumber, "roomNumber", 2, 40);
      const startHour = Number(req.body.startHour ?? 9);
      const endHour = Number(req.body.endHour ?? 17);
      const bio = String(req.body.bio || "").trim().slice(0, 300);

      if (!Number.isInteger(startHour) || !Number.isInteger(endHour) || startHour < 6 || endHour > 21 || startHour >= endHour) {
        throw new HttpError(400, "Working hours must be valid integers between 6 and 21.");
      }

      const existing = db.prepare("SELECT id FROM users WHERE email = ?").get(email);
      if (existing) {
        throw new HttpError(409, "Email already registered.");
      }

      const passwordHash = hashPassword("CareSync#2026");
      let doctorId;
      db.exec("BEGIN IMMEDIATE;");
      try {
        const userId = db
          .prepare(
            "INSERT INTO users (full_name, email, password_hash, role) VALUES (?, ?, ?, 'doctor')"
          )
          .run(fullName, email, passwordHash).lastInsertRowid;

        doctorId = db
          .prepare(
            "INSERT INTO doctors (user_id, specialty, room_number, start_hour, end_hour, bio, is_active) VALUES (?, ?, ?, ?, ?, ?, 1)"
          )
          .run(userId, specialty, roomNumber, startHour, endHour, bio).lastInsertRowid;
        db.exec("COMMIT;");
      } catch (err) {
        try {
          db.exec("ROLLBACK;");
        } catch {
          // ignore
        }
        throw err;
      }

      res.status(201).json({ doctorId, fullName, email, specialty, roomNumber });
    } catch (err) {
      next(err);
    }
  });

  app.patch("/api/admin/doctors/:id/toggle", requireAuth, requireRole("admin"), (req, res, next) => {
    try {
      const doctorId = Number(req.params.id);
      const doc = db.prepare("SELECT id, is_active FROM doctors WHERE id = ?").get(doctorId);
      if (!doc) {
        throw new HttpError(404, "Doctor not found.");
      }
      const nextActive = doc.is_active ? 0 : 1;
      db.prepare("UPDATE doctors SET is_active = ? WHERE id = ?").run(nextActive, doctorId);
      res.json({ id: doctorId, isActive: Boolean(nextActive) });
    } catch (err) {
      next(err);
    }
  });

  // Error handler
  app.use((err, _req, res, _next) => {
    const status = err.status || 500;
    res.status(status).json({ error: err.message || "Internal server error" });
  });

  return app;
}

module.exports = { createApp };
