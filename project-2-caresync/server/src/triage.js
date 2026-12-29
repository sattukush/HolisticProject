/**
 * Deterministic Clinical Triage Acuity Scoring Engine.
 * Evaluates reported symptoms, red flags, pain level, and physiological vitals
 * to assign standardized triage urgency and transparent clinical reasoning.
 */

const RED_FLAG_WEIGHTS = {
  chest_pain: { points: 40, label: "Chest pain / cardiac red flag" },
  shortness_of_breath: { points: 35, label: "Acute dyspnea / breathing difficulty" },
  neurological_deficit: { points: 45, label: "Sudden confusion / neurological deficit" },
  uncontrolled_bleeding: { points: 40, label: "Active uncontrolled bleeding" },
  high_fever_chills: { points: 20, label: "Persistent high fever with rigors" },
};

const LEVEL_RANK = {
  CRITICAL: 4,
  URGENT: 3,
  STANDARD: 2,
  ROUTINE: 1,
};

function computeTriageAssessment(input) {
  const reasons = [];
  let score = 0;

  const pain = Number(input.painLevel ?? 0);
  if (pain >= 8) {
    score += 28;
    reasons.push(`Severe pain (${pain}/10)`);
  } else if (pain >= 5) {
    score += 14;
    reasons.push(`Moderate pain (${pain}/10)`);
  } else if (pain >= 1) {
    score += 4;
  }

  const redFlags = Array.isArray(input.redFlags) ? input.redFlags : [];
  for (const flag of redFlags) {
    const rule = RED_FLAG_WEIGHTS[flag];
    if (rule) {
      score += rule.points;
      reasons.push(rule.label);
    }
  }

  const tempC = input.temperatureC !== undefined && input.temperatureC !== "" ? Number(input.temperatureC) : null;
  if (tempC !== null && !Number.isNaN(tempC)) {
    if (tempC >= 39.5 || tempC <= 35.0) {
      score += 24;
      reasons.push(`Critical temperature (${tempC.toFixed(1)}°C)`);
    } else if (tempC >= 38.2) {
      score += 12;
      reasons.push(`Fever (${tempC.toFixed(1)}°C)`);
    }
  }

  const spo2 = input.spo2 !== undefined && input.spo2 !== "" ? Number(input.spo2) : null;
  if (spo2 !== null && !Number.isNaN(spo2)) {
    if (spo2 < 92) {
      score += 38;
      reasons.push(`Hypoxemia (SpO2 ${spo2}%)`);
    } else if (spo2 < 95) {
      score += 18;
      reasons.push(`Borderline SpO2 (${spo2}%)`);
    }
  }

  const hr = input.heartRate !== undefined && input.heartRate !== "" ? Number(input.heartRate) : null;
  if (hr !== null && !Number.isNaN(hr)) {
    if (hr >= 125 || hr <= 45) {
      score += 25;
      reasons.push(`Abnormal heart rate (${hr} bpm)`);
    } else if (hr >= 105) {
      score += 10;
      reasons.push(`Elevated heart rate (${hr} bpm)`);
    }
  }

  const sysBp = input.systolicBp !== undefined && input.systolicBp !== "" ? Number(input.systolicBp) : null;
  if (sysBp !== null && !Number.isNaN(sysBp)) {
    if (sysBp >= 180 || sysBp <= 85) {
      score += 30;
      reasons.push(`Critical systolic BP (${sysBp} mmHg)`);
    } else if (sysBp >= 150) {
      score += 10;
      reasons.push(`Elevated systolic BP (${sysBp} mmHg)`);
    }
  }

  const symptomsText = String(input.symptoms || "").toLowerCase();
  if (/\b(faint|syncope|radiating|palpitation|wheezing)\b/.test(symptomsText)) {
    score += 15;
    reasons.push("High-risk symptom keyword detected");
  }

  const clampedScore = Math.min(100, Math.max(5, Math.round(score)));
  let triageLevel = "ROUTINE";
  if (clampedScore >= 70) triageLevel = "CRITICAL";
  else if (clampedScore >= 42) triageLevel = "URGENT";
  else if (clampedScore >= 20) triageLevel = "STANDARD";

  if (reasons.length === 0) {
    reasons.push("Stable vitals and low-acuity presentation");
  }

  return {
    acuityScore: clampedScore,
    triageLevel,
    triageRank: LEVEL_RANK[triageLevel],
    reasons,
  };
}

module.exports = {
  computeTriageAssessment,
  LEVEL_RANK,
};
