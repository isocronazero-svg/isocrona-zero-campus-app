const { buildDiplomaLayout, renderDiplomaPagesHtml } = require("./diploma-layout");
const { getCourseCertificateSections: buildSections } = require("./course-certificate-settings");

function clean(value) {
  return String(value || "").trim();
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function safeDate(value) {
  const raw = clean(value);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return "";
  const date = new Date(`${raw}T12:00:00Z`);
  return Number.isFinite(date.getTime()) ? date : null;
}

function formatDate(value) {
  const date = safeDate(value);
  if (!date) return clean(value) || "fecha por definir";
  return new Intl.DateTimeFormat("es-ES", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(date);
}

function formatDateRange(startDate, endDate) {
  const start = clean(startDate);
  const end = clean(endDate);
  if (!start && !end) return "Fechas por definir";
  if (!end || start === end) return `Realizado el ${formatDate(start || end)}`;
  return `Realizado del ${formatDate(start)} al ${formatDate(end)}`;
}

function normalizeContents(value) {
  if (!Array.isArray(value)) return [];
  return value.map((item) => clean(item)).filter(Boolean).slice(0, 250);
}

function normalizePreviewCourse(payload = {}) {
  const course = payload.course && typeof payload.course === "object" ? payload.course : payload;
  return {
    id: clean(course.id || "preview-course"),
    title: clean(course.title) || "NOMBRE DEL CURSO",
    startDate: clean(course.startDate),
    endDate: clean(course.endDate),
    hours: Math.max(0, Number(course.hours || 0)),
    diplomaTemplate: clean(course.diplomaTemplate || "Aprovechamiento"),
    certificateCity: clean(course.certificateCity),
    certificateContents: normalizeContents(course.certificateContents),
    modules: Array.isArray(course.modules) ? course.modules : [],
    objectives: normalizeContents(course.objectives)
  };
}

function buildPreviewModel(state, course) {
  return {
    kind: "student",
    preview: true,
    certificateTitle: "CERTIFICADO DE APROVECHAMIENTO",
    member: { id: "preview-member", name: "NOMBRE APELLIDOS" },
    documentId: "00000000X",
    course,
    registryNumber: "VISTA PREVIA",
    code: "SIN VALIDEZ",
    dateRange: formatDateRange(course.startDate, course.endDate),
    issueDate: formatDate(new Date().toISOString().slice(0, 10)),
    city: course.certificateCity || state.settings?.certificateCity || "Madrid",
    sections: buildSections(course)
  };
}

function createDiplomaPreviewHandler(deps) {
  return async function handle(req, res, url) {
    if (url.pathname !== "/api/admin/diploma-preview") return false;
    const state = deps.readState();
    const account = deps.requireAuthenticatedAccount(req, res, state);
    if (!account) return true;
    if (account.role !== "admin") {
      deps.sendJson(res, 403, { ok: false, error: "La previsualizacion del diploma esta reservada a administracion" });
      return true;
    }
    if (req.method !== "POST") {
      deps.sendJson(res, 405, { ok: false, error: "Metodo no permitido" });
      return true;
    }
    try {
      const payload = await deps.readJsonBody(req, 256 * 1024);
      const course = normalizePreviewCourse(payload);
      const model = buildPreviewModel(state, course);
      const pages = buildDiplomaLayout(model, state.settings || {}, "");
      const html = renderDiplomaPagesHtml(pages, `Vista previa · ${course.title}`, escapeHtml)
        .replace("<body>", '<body><div style="position:fixed;right:14px;bottom:14px;z-index:99;padding:8px 12px;border-radius:999px;background:#b91c32;color:white;font:700 12px Arial">VISTA PREVIA · SIN VALIDEZ</div>');
      res.writeHead(200, {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff"
      });
      res.end(html);
      return true;
    } catch (error) {
      deps.sendJsonError(res, error, "No se pudo generar la vista previa del diploma");
      return true;
    }
  };
}

module.exports = {
  buildPreviewModel,
  buildSections,
  createDiplomaPreviewHandler,
  normalizePreviewCourse
};
