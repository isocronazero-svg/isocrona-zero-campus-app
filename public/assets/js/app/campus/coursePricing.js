function hasOwn(object, key) {
  return Boolean(object) && Object.prototype.hasOwnProperty.call(object, key);
}

function normalizeFee(value, fallback = 0) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) {
    const fallbackValue = Number(fallback);
    return Number.isFinite(fallbackValue) && fallbackValue >= 0 ? fallbackValue : 0;
  }
  return Math.round(parsed * 100) / 100;
}

export function getLegacyEnrollmentFee(course) {
  return normalizeFee(course?.enrollmentFee, 0);
}

export function getMemberEnrollmentFee(course) {
  const legacy = getLegacyEnrollmentFee(course);
  return hasOwn(course, "memberEnrollmentFee")
    ? normalizeFee(course.memberEnrollmentFee, legacy)
    : legacy;
}

export function getNonMemberEnrollmentFee(course) {
  const legacy = getLegacyEnrollmentFee(course);
  return hasOwn(course, "nonMemberEnrollmentFee")
    ? normalizeFee(course.nonMemberEnrollmentFee, legacy)
    : legacy;
}

export function getApplicableCourseFee(course, participantType) {
  const type = String(participantType || "").trim().toLowerCase();
  return ["member", "socio", "associate"].includes(type)
    ? getMemberEnrollmentFee(course)
    : getNonMemberEnrollmentFee(course);
}

export function formatCourseFee(value) {
  const fee = normalizeFee(value, 0);
  if (fee <= 0) return "Sin coste";
  return new Intl.NumberFormat("es-ES", {
    style: "currency",
    currency: "EUR",
    minimumFractionDigits: Number.isInteger(fee) ? 0 : 2,
    maximumFractionDigits: 2
  }).format(fee);
}


// Display must not turn a missing price into a promise of free enrollment.
export function parseConfiguredFee(value) {
  if ((typeof value !== "number" && typeof value !== "string") ||
      (typeof value === "string" && !value.trim())) return null;
  const amount = Number(value);
  return Number.isFinite(amount) && amount >= 0 ? Math.round(amount * 100) / 100 : null;
}

export function getConfiguredCourseFee(course, participantType) {
  const field = participantType === "member" ? "memberEnrollmentFee" : "nonMemberEnrollmentFee";
  return hasOwn(course, field) ? parseConfiguredFee(course[field]) : parseConfiguredFee(course?.enrollmentFee);
}

export function courseFeeLabel(course, participantType) {
  const group = participantType === "member" ? "socios" : "no socios";
  const price = getConfiguredCourseFee(course, participantType);
  if (price === 0) return `Gratuito para ${group}`;
  return `Precio ${group}: ${price === null ? "por confirmar" : formatCourseFee(price)}`;
}
