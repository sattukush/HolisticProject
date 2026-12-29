/**
 * Input validation helpers for CareSync API routes.
 */

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function assertNonEmptyString(val, field, min = 2, max = 200) {
  if (typeof val !== "string") {
    throw new HttpError(400, `${field} must be a string.`);
  }
  const trimmed = val.trim();
  if (trimmed.length < min || trimmed.length > max) {
    throw new HttpError(400, `${field} must be between ${min} and ${max} characters.`);
  }
  return trimmed;
}

function assertEmail(val) {
  const email = assertNonEmptyString(val, "email", 5, 120).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new HttpError(400, "Invalid email address format.");
  }
  return email;
}

function assertIsoDate(val, field = "appointmentDate") {
  const s = assertNonEmptyString(val, field, 10, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    throw new HttpError(400, `${field} must be in YYYY-MM-DD format.`);
  }
  const parsed = new Date(`${s}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) {
    throw new HttpError(400, `${field} is not a valid calendar date.`);
  }
  return s;
}

function assertTimeSlot(val) {
  const s = assertNonEmptyString(val, "slotTime", 5, 5);
  if (!/^\d{2}:(00|30)$/.test(s)) {
    throw new HttpError(400, "slotTime must be in HH:00 or HH:30 format.");
  }
  return s;
}

function assertOptionalNumber(val, field, min, max) {
  if (val === undefined || val === null || val === "") return null;
  const num = Number(val);
  if (Number.isNaN(num) || num < min || num > max) {
    throw new HttpError(400, `${field} must be between ${min} and ${max}.`);
  }
  return num;
}

module.exports = {
  HttpError,
  assertNonEmptyString,
  assertEmail,
  assertIsoDate,
  assertTimeSlot,
  assertOptionalNumber,
};
