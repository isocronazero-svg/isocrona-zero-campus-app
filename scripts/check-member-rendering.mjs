import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { getApplicableCourseFee, getConfiguredCourseFee, formatCourseFee, parseConfiguredFee, courseFeeLabel } from "../public/assets/js/app/campus/coursePricing.js";
import feePolicy from "../public/membership-fee-policy.js";

const app = readFileSync(new URL("../public/app.js", import.meta.url), "utf8");
function source(name) {
  const start = app.indexOf(`function ${name}(`);
  const end = app.indexOf("\nfunction ", start + 1);
  assert.ok(start >= 0 && end > start, `${name} must exist`);
  return app.slice(start, end);
}
const escapeHtml = (value) => String(value ?? "").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
for (const associated of [true, false]) {
  const context = {
    effectiveMembershipFeeYear: feePolicy.effectiveMembershipFeeYear,
    session: { name: "QA", email: "qa@example.test" },
    isAdminView: () => false,
    getCurrentAssociate: () => associated ? { annualAmount: 50 } : null,
    getCurrentMember: () => ({ name: "QA", email: "qa@example.test" }),
    getUnreadMemberNotifications: () => [{}],
    getAssociatePortalSnapshot: () => ({ status: "Activa", firstName: "QA <texto>", associateNumber: "1" }),
    getAssociatePayments: () => [],
    getAssociateFeeHistoryRows: () => [],
    getAssociatePaymentSubmissionsForCurrentAssociate: () => [],
    getAssociateProfileRequestsForCurrentAssociate: () => [],
    getAssociateLegacyReviewIssues: () => [],
    getAssociateQuotaGap: () => 0,
    getAssociateCurrentYearFee: () => 50,
    isMemberPreviewSession: () => false,
    escapeHtml,
    formatCurrency: (value) => `${value} EUR`
  };
  const html = vm.runInNewContext(`${source("renderJoinView")}\nrenderJoinView();`, context);
  assert.match(html, associated ? /Solicitar cambio de ficha/ : /Tu acceso actual es solo campus/);
  if (associated) { assert.match(html, /QA &lt;texto&gt;/); assert.match(html, /notice-count">1 sin leer/); }
}

const course = {
  id: "course-qa",
  modules: [{ id: "module-qa", title: "Modulo QA", lessons: [
    { id: "lesson-1", title: "Leccion actual", blocks: [
      { id: "block-1", title: "Primer bloque", required: true },
      { id: "block-2", title: "Segundo bloque", required: true }
    ] },
    { id: "lesson-2", title: "Leccion siguiente", blocks: [] }
  ] }]
};
for (const previewOnly of [true, false]) {
  const context = {
    course, options: { role: "member", memberId: "member-qa", interactive: !previewOnly, previewOnly },
    state: {}, escapeHtml,
    getLearnerCourseModules: (value) => value.modules,
    getLearnerCourseContentStats: () => ({ lessonsCompleted: 0, lessonsTotal: 2, blocksCompleted: 0, blocksTotal: 2, blockProgress: 0 }),
    getCourseProgressEntry: () => ({ lessonIds: [], blockIds: [] }),
    getLearnerActiveModuleIndex: () => 0,
    getLearnerUnlockedModuleIndex: () => 0,
    getLearnerActiveLessonId: () => "lesson-1",
    getCourseBlockFlowMeta: () => ({ chipLabel: "Texto", description: "Contenido QA" }),
    renderLessonBlockPreview: () => "<p>Contenido seguro QA</p>"
  };
  const html = vm.runInNewContext(`${source("renderCourseRoadmap")}\nrenderCourseRoadmap(course, options);`, context);
  assert.match(html, /Leccion actual/);
  assert.match(html, /Leccion siguiente/);
  assert.match(html, /Completa antes Primer bloque/);
  assert.equal(html.includes('data-action="toggle-block-complete"'), !previewOnly);
}
console.log("Member profile and course rendering check passed.");

const normalizeContext = {
  escapeHtml: Object.assign(escapeHtml, { normalizeDisplayText: value => value }),
  normalizeCourseClass: value => value, normalizeCourseAccessScope: () => "members",
  normalizeDateTimeLocalInput: value => value, normalizeCourseModule: value => value,
  normalizeCourseResource: value => value, normalizeCourseQuestion: value => value,
  buildModulesFromSessions: sessions => sessions.map(s => ({ title: s.title, lessons: [] }))
};
for (const [modules, expected] of [[[], 0], [undefined, 1], [[{ title: "Conservar", lessons: [] }], 1]]) {
  const normalized = vm.runInNewContext(`${source("normalizeCourse")}\nnormalizeCourse(course);`, {
    ...normalizeContext, course: { sessions: [{ title: "Practica" }], ...(modules === undefined ? {} : { modules }) }
  });
  assert.equal(normalized.modules.length, expected);
}
const draft = vm.runInNewContext(`${source("readCourseEditorPricing")}\n${source("readCourseEditorDraft")}\nreadCourseEditorDraft(course);`, {
  course: { modules: [], resources: [], sessions: [{ title: "Presencial" }] },
  document: { getElementById: id => id === "courseEditForm" ? { querySelector: () => null } : null }, normalizeCourse: c => c, parseConfiguredFee,
  hasCourseModuleEditors: () => false, hasCourseResourceEditors: () => false,
  readInstructorSelection: (_, fallback) => fallback || [], readJourneyClassification: () => ({}),
  readCourseSharedTestSelection: () => ({}), readCourseTrimmedValue: (_, fallback) => fallback,
  readCourseFieldValue: (_, fallback) => fallback, readCourseNumberValue: (_, fallback) => fallback
});
assert.equal(draft.modules.length, 0);
assert.equal(draft.sessions.length, 1);
for (const modules of [[], [{ id: "module", lessons: [] }]]) {
  const html = vm.runInNewContext(`${source("renderMemberCourseWorkspace")}\nrenderMemberCourseWorkspace(course);`, {
    course: { id: "course", title: "Practico", courseClass: "practico", modules, feedbackEnabled: false },
    state: { selectedMemberId: "member" }, learnerCourseWorkspaceMode: "roadmap", escapeHtml, formatDate: String,
    isMemberPreviewSession: () => false, getLearnerCourseJourney: () => ({ hasDiploma: false }), findMember: () => null,
    normalizeCourseClass: v => v, getLearnerCourseModules: c => c.modules, getVisibleCourseResources: () => [{}],
    describeCourseType: () => "Practico", renderLearnerProgressGuard: () => "",
    renderCourseRoadmap: () => "RECORRIDO_QA", renderCourseResources: () => "DOCUMENTOS_QA"
  });
  assert.ok(html.includes(modules.length ? "RECORRIDO_QA" : "DOCUMENTOS_QA"));
  assert.match(html, /aria-label="Secciones del aula"/);
  assert.match(html, /data-mode="resources"[^>]*>\s*Material/);
  if (modules.length) assert.match(html, /data-mode="roadmap"[^>]*>\s*Programa/);
}
assert.match(app, /id="courseGenerateContent" type="checkbox" \/>/);
assert.match(app, /getElementById\("courseGenerateContent"\)\?\.checked/);
console.log("Optional course content rendering and empty editor draft checks passed.");

const switchStart = app.indexOf('  if (action === "set-course-curriculum-mode") {');
const switchEnd = app.indexOf('\n  if (action ===', switchStart + 1);
assert.ok(switchStart >= 0 && switchEnd > switchStart);
for (const mode of ["modules", "resources"]) {
  const selected = { modules: [], resources: [] };
  const edited = { modules: [{ title: "Modulo editado" }], resources: [{ label: "Documento editado", url: "https://example.test/qa" }] };
  let renders = 0;
  const context = {
    action: "set-course-curriculum-mode", actionTarget: { dataset: { mode } }, courseCurriculumMode: "old",
    getSelectedCourse: () => selected, isAdminSession: () => true, readCourseEditorDraft: () => edited,
    render: () => { assert.deepEqual(selected, edited, "Capture the DOM draft before rerendering"); renders++; },
    requestAnimationFrame: callback => callback(), focusCoursesWorkbench: () => {}
  };
  vm.runInNewContext(`(() => {${app.slice(switchStart, switchEnd)}})();`, context);
  assert.equal(renders, 1);
  assert.equal(context.courseCurriculumMode, mode);
}
console.log("Switching curriculum tabs preserves unsaved module and document fields.");

// Scoped student payloads hide classmates' IDs but retain the total occupancy.
for (const course of [
  { capacity: 12, enrolledCount: 10, enrolledIds: [] },
  { capacity: 12, enrolledCount: 12, enrolledIds: ["self"] },
  { capacity: 2, enrolledIds: ["a", "b", "c"] }
]) {
  const available = vm.runInNewContext(`${source("getCourseEnrolledCount")}\n${source("getCourseSeatsLeft")}\ngetCourseSeatsLeft(course);`, { course });
  assert.equal(available, Math.max(0, course.capacity - (course.enrolledCount ?? course.enrolledIds.length)));
}
console.log("Student seat counts check passed.");

const emptyJourney = {
  enrolled: true, waiting: false, hasDiploma: false, hasDocumentId: true,
  attendance: 0, evaluation: "Pendiente", pendingSteps: ["Asistencia pendiente"],
  progress: { lessonsTotal: 0, blocksTotal: 0, blocksCompleted: 0, blockProgress: 0 }
};
const completedContent = { lessonsTotal: 1, blocksTotal: 2, blocksCompleted: 2, blockProgress: 100 };
for (const [changes, headline] of [
  [{}, "Aula sin contenido publicado"],
  [{ progress: completedContent }, "Requisitos pendientes"],
  [{ progress: completedContent, pendingSteps: [] }, "Contenido completado"],
  [{ hasDiploma: true }, "Diploma disponible"],
  [{ enrolled: false }, "Pendiente de inscripcion"],
  [{ enrolled: false, waiting: true }, "Pendiente de plaza"],
  [{ nextStep: { lessonTitle: "Leccion pendiente", moduleTitle: "Modulo" } }, "Leccion pendiente"]
]) {
  const html = vm.runInNewContext(`${source("renderLearnerJourneyCard")}\nrenderLearnerJourneyCard(course, "member-qa");`, {
    course, session: { role: "member", memberId: "member-qa" }, escapeHtml,
    getLearnerCourseJourney: () => ({ ...emptyJourney, ...changes }),
    getCourseFinalTestStatus: () => ({ exists: false }),
    isMemberPreviewSession: () => false
  });
  assert.ok(html.includes(`<strong>${headline}</strong>`), headline);
  assert.doesNotMatch(html, /Curso completado/);
  if (headline === "Aula sin contenido publicado") assert.match(html, /Todavia no hay contenido publicado/);
  if (headline === "Diploma disponible") assert.match(html, /Ir a Mis certificados/);
}
console.log("Learner journey distinguishes content progress from diploma completion.");

function renderEnrollment({ fee = 0, submission = null, waiting = false, full = false, intent = true, mode = "status", preview = false, open = true, notifications = [] } = {}) {
  return vm.runInNewContext(`${source("renderSelectedCourse")}\nrenderSelectedCourse(course);`, {
    course: { ...course, title: "Curso QA", status: "Inscripcion abierta", capacity: 10,
      enrollmentFee: fee, enrollmentPaymentInstructions: "Transferencia QA", hours: 1 },
    state: { selectedMemberId: "member-qa", memberNotifications: notifications }, learnerCourseDetailsMode: mode, learnerEnrollmentIntent: intent,
    escapeHtml, formatDate: String, getApplicableCourseFee, getConfiguredCourseFee, formatCourseFee, courseFeeLabel,
    isAdminView: () => false, isMemberPreviewSession: () => preview,
    normalizeCourseClass: () => "teorico", describeCourseType: () => "Curso",
    getLearnerCourseJourney: () => ({ ...emptyJourney, enrolled: Boolean(submission) && !waiting, waiting }),
    getCertificateSections: () => [], getVisibleCourseResources: () => [],
    getCourseEnrolledCount: () => 1, isCourseOpenForEnrollment: () => open, getPublishedLessonCount: () => 0,
    getCourseEnrollmentCall: () => ({ waitlistMode: full, audienceLabel: "Solo socios", statusLabel: "Plazas disponibles", ctaLabel: full ? "Unirme a lista de espera" : "Inscribirme ahora" }),
    getCourseEnrollmentSubmission: () => submission, renderLearnerJourneyCard: () => "",
    enrollmentCertificateDownloadUrl: (courseId) => `/api/member/courses/${courseId}/enrollment-certificate.pdf?download=1`,
    getEnrollmentSubmissionStatusLabel: (status) => status, getEnrollmentSubmissionTone: () => "neutral",
    renderStoredProofLink: (proof) => proof ? '<a href="/qa-proof">Abrir justificante</a>' : ""
  });
}
for (const fee of [0, 25]) {
  const html = renderEnrollment({ fee });
  assert.match(html, /id="courseEnrollmentForm"/);
  assert.match(html, /id="courseEnrollmentNote"/);
  assert.doesNotMatch(html, /id="courseEnrollmentAmount"/, "Amount is calculated on the server");
  for (const id of ["courseEnrollmentMethod", "courseEnrollmentProof"]) {
    assert.equal(html.includes(`id="${id}"`), fee > 0, `${id} for fee ${fee}`);
  }
  assert.equal(html.includes("Indicaciones de pago"), fee > 0);
  if (!fee) assert.match(html, /Tu precio: Sin coste/);
}
const freeSubmission = { status: "confirmed", amount: 0, method: "Transferencia", note: "Nota <QA>" };
for (const waiting of [false, true]) {
  const html = renderEnrollment({ submission: { ...freeSubmission, status: waiting ? "waiting" : "confirmed" }, waiting });
  assert.doesNotMatch(html, /courseEnrollmentProofUpdateForm|Justificante pendiente|Adjunta ahora la transferencia/);
  assert.match(html, /Inscripcion sin coste/);
  assert.match(html, /Nota &lt;QA&gt;/);
}
for (const [fee, amount] of [[25, 25], [25, 0], [0, 25], [0, 0]]) {
  const html = renderEnrollment({ fee, submission: { ...freeSubmission, amount, status: "pending-proof" } });
  assert.match(html, /id="courseEnrollmentProofUpdateForm"/);
  assert.match(html, /Justificante pendiente/);
  if (!fee && !amount) assert.match(html, /Justificante solicitado por administracion/);
}
const proofHtml = renderEnrollment({ fee: 25, submission: { ...freeSubmission, amount: 25, paymentProof: { name: "prueba.pdf" } } });
assert.match(proofHtml, /Abrir justificante/);
assert.doesNotMatch(proofHtml, /courseEnrollmentProofUpdateForm/);
for (const resolvedAt of ["", "2026-10-31T12:00:00Z"]) {
  const html = renderEnrollment({ fee: 25,
    submission: { ...freeSubmission, id: "proof-qa", amount: 25, paymentProof: { name: "old.pdf" } },
    notifications: [{ id: `course-proof-request__${encodeURIComponent(course.id)}__proof-qa`, resolvedAt }]
  });
  assert.equal(html.includes('id="courseEnrollmentProofUpdateForm"'), !resolvedAt,
    "Only an unresolved repeat request permits replacing an existing proof");
}
for (const limited of [false, true]) {
  const state = { activeView: "overview" };
  vm.runInNewContext(`${source("normalizePrimaryMemberView")}\nnormalizePrimaryMemberView();`, {
    state, isCurrentMemberLimitedToAssociateProfile: () => limited
  });
  assert.equal(state.activeView, limited ? "join" : "overview");
}
console.log("Free enrollment omits payment requests while paid and historical submissions retain them.");

for (const mode of ["overview", "sessions", "resources", "certificate", "status"]) {
  for (const full of [false, true]) {
    const html = renderEnrollment({ mode, intent: false, full });
    assert.equal((html.match(/data-action="prepare-course-enrollment"/g) || []).length, 1);
    assert.match(html, full ? /Curso completo/ : /Inscribirme ahora/);
    if (full) assert.doesNotMatch(html, /Inscribirme ahora/);
  }
}
assert.doesNotMatch(renderEnrollment(), /data-action="prepare-course-enrollment"/);
assert.match(renderEnrollment(), /id="courseEnrollmentRequestForm" tabindex="-1"/);
for (const options of [{ preview: true }, { open: false }, { waiting: true }, { submission: freeSubmission }]) {
  assert.doesNotMatch(renderEnrollment(options), /data-action="prepare-course-enrollment"|id="courseEnrollmentForm"/);
}
assert.match(renderEnrollment({ submission: freeSubmission }), /Ya estás inscrito/);
const enrollmentHandler = app.slice(app.indexOf('if (event.target.id === "courseEnrollmentForm"'), app.indexOf('if (event.target.id === "courseFeedbackForm"'));
assert.doesNotMatch(enrollmentHandler, /window\.confirm/);
assert.match(enrollmentHandler, /if \(button.disabled\) return/);
assert.match(source("focusCourseEnrollment"), /getElementById\("courseEnrollmentRequestForm"\)/);
assert.doesNotMatch(source("renderCompactCourseCard"), /quick-enroll-banner/);
assert.doesNotMatch(source("renderCompactCourseBucket"), /renderQuickEnrollmentStrip/);

const proofHandler = app.slice(app.indexOf('if (event.target.id === "courseEnrollmentProofUpdateForm"'), app.indexOf('if (event.target.id === "courseEnrollmentForm"'));
const input = { files: [{ name: "qa.pdf" }] };
const button = { disabled: false, textContent: "Enviar justificante" };
const form = { querySelector: selector => selector.startsWith("button") ? button : selector.endsWith("Note") ? { value: "Nota QA" } : input };
let renders = 0;
let requests = 0;
const context = {
  event: { target: { id: "courseEnrollmentProofUpdateForm", ...form }, preventDefault() {} },
  isAdminView: () => false, getSelectedCourse: () => ({ id: "qa" }), isMemberPreviewSession: () => false,
  readFileInput: async element => { assert.equal(element, input); assert.equal(renders, 0); return { name: "qa.pdf" }; },
  fetch: async (_, options) => { requests++; assert.deepEqual(JSON.parse(options.body), { note: "Nota QA", paymentProof: { name: "qa.pdf" } }); return { ok: false, json: async () => ({ error: "Reintentar QA" }) }; },
  render: () => renders++, escapeHtml, toastTimer: null,
  toastLayer: { innerHTML: "", replaceChildren() {} }, setTimeout: () => 1, clearTimeout() {}
};
vm.runInNewContext(source("showToast"), context);
await vm.runInNewContext(`(async () => {${proofHandler}})();`, context);
assert.equal(renders, 0, "Failed upload must retain the selected file");
assert.equal(button.disabled, false);
button.disabled = true;
await vm.runInNewContext(`(async () => {${proofHandler}})();`, context);
assert.equal(requests, 1, "Ignore duplicate submission");
console.log("Single enrollment CTA, direct form, states and proof retry checks passed.");
const sectionRule = source("renderCourses").match(/const showCourseSection = [^;]+;/)[0];
for (const admin of [true, false]) {
  const visible = vm.runInNewContext(`${sectionRule} ["all", "catalog", "details", "workbench"].filter(showCourseSection);`, {
    isAdminView: () => admin, coursesSectionMode: "all"
  });
  assert.deepEqual(Array.from(visible), ["catalog"], "Legacy Todo opens a single catalogue, without mounting editors");
}

const catalogueCourse = (id, extra = {}) => ({
  id, title: `Curso ${id}`, summary: "Resumen", startDate: "2099-01-17", endDate: "2099-01-18",
  hours: 8, capacity: 5, enrollmentFee: 0, courseClass: "practico", status: "Inscripcion abierta",
  enrolledIds: [], waitingIds: [], diplomaReady: [], ...extra
});
const catalogueCourses = [
  catalogueCourse("available"),
  catalogueCourse("mine", { enrolledIds: ["member"] }),
  catalogueCourse("waiting", { waitingIds: ["member"] }),
  catalogueCourse("history", { status: "Cerrado", diplomaReady: ["member"], enrolledIds: ["member"] }),
  catalogueCourse("draft", { status: "Planificacion" }),
  catalogueCourse("closing", { status: "Cierre pendiente" })
];
const buckets = {
  enrollmentOpenCourses: [catalogueCourses[0]], upcomingCourses: [catalogueCourses[0], catalogueCourses[4]],
  activeCourses: [catalogueCourses[1], catalogueCourses[2]], historyCourses: [catalogueCourses[3]]
};
const originalCourses = JSON.stringify(catalogueCourses);
for (const admin of [true, false]) {
  const filters = admin ? ["all", "open", "planned", "closing", "history", "unknown"] : ["all", "mine", "history", "unknown"];
  for (const filter of filters) {
    const c = {
      state: { courses: catalogueCourses }, courseCatalogFilter: filter, memberBuckets: buckets,
      isAdminView: () => admin, escapeHtml,
      renderCompactCourseCard: course => `<article data-qa-course="${course.id}"></article>`
    };
    const html = vm.runInNewContext(`${source("renderCourseCatalog")}\nrenderCourseCatalog(memberBuckets);`, c);
    const ids = [...html.matchAll(/data-qa-course="([^"]+)"/g)].map(match => match[1]);
    assert.equal(new Set(ids).size, ids.length, "Each course appears only once in the selected view");
    assert.equal((html.match(/aria-pressed="true"/g) || []).length, 1);
    if (!admin) {
      assert.doesNotMatch(html, /Crear curso|En preparación|Por cerrar/);
      assert.deepEqual(ids, filter === "mine" ? ["mine", "waiting"] : filter === "history" ? ["history"] : ["available", "draft"]);
    } else if (filter === "closing") assert.deepEqual(ids, ["closing"]);
  }
}
assert.equal(JSON.stringify(catalogueCourses), originalCourses, "Filtering never mutates academic data");

for (const admin of [true, false]) {
  for (const mode of ["all", "catalog", "details", "workbench", ...(admin ? ["create", "import"] : [])]) {
    const html = vm.runInNewContext(`${source("renderCourses")}\nrenderCourses();`, {
      session: { role: admin ? "admin" : "member" }, state: { selectedMemberId: "member", courses: catalogueCourses }, coursesSectionMode: mode,
      canManageCourseAcademic: () => false,
      isAdminView: () => admin, findMember: () => ({ id: "member" }), getSelectedCourse: () => catalogueCourses[1],
      getMemberCourseBuckets: () => buckets, getPrimaryMemberCourse: () => catalogueCourses[1],
      renderCourseCatalog: () => "CATALOGUE_ONLY", renderCourseWorkbench: () => "WORKBENCH_ONLY",
      renderSelectedCourse: () => "DETAILS_ONLY", renderMemberCourseWorkspace: () => "LEARNER_ONLY",
      renderCourseTemplateShowcase: () => "TEMPLATES", renderInstructorSelector: () => "INSTRUCTORS", journeyTypesForForms: () => [], escapeHtml,
      INTENSIVE_DAY_TITLES: [], COURSE_CLASS_LABELS: {}, COURSE_TEMPLATE_LABELS: {}, COURSE_ACCESS_SCOPE_LABELS: {}
    });
    if (["all", "catalog"].includes(mode)) {
      assert.match(html, /CATALOGUE_ONLY/);
      assert.doesNotMatch(html, /WORKBENCH_ONLY|LEARNER_ONLY|DETAILS_ONLY|id="courseForm"|id="courseImportForm"/);
    }
    assert.doesNotMatch(html, />Todo<|Cursos e historial|Como en las plataformas grandes/);
    if (!admin) assert.doesNotMatch(html, /Gestión de cursos|Crear curso|Importar CSV/);
  }
}

for (const scenario of ["available", "mine", "waiting", "history", "full", "scheduled", "closed", "preview", "paid", "admin", "admin-busy"]) {
  const course = structuredClone(catalogueCourses.find(c => c.id === scenario) || catalogueCourses[0]);
  if (scenario === "paid") course.enrollmentFee = 25;
  const member = !["admin", "admin-busy"].includes(scenario);
  const ctx = {
    getConfiguredCourseFee, formatCourseFee, course, role: member ? "member" : "admin", state: { selectedMemberId: "member" }, escapeHtml,
    normalizeCourseClass: v => v, describeCourseType: () => "Práctico", formatDate: v => v,
    normalizeCourseAccessScope: () => "members", COURSE_ACCESS_SCOPE_LABELS: { members: "Solo socios" },
    getCourseEnrolledCount: c => c.enrolledIds.length,
    isAdminSession: () => !member, isAdminView: () => !member, courseDuplicationPending: scenario === "admin-busy",
    isMemberPreviewSession: () => scenario === "preview",
    isCourseOpenForEnrollment: () => !["scheduled", "closed"].includes(scenario),
    getCourseEnrollmentCall: () => ({
      scheduledMode: scenario === "scheduled", closedMode: scenario === "closed", waitlistMode: scenario === "full",
      ctaLabel: scenario === "full" ? "Unirme a lista de espera" : "Inscribirme ahora", statusLabel: "Estado real"
    })
  };
  const html = vm.runInNewContext(`${source("renderCompactCourseCard")}\nrenderCompactCourseCard(course, role);`, ctx);
  assert.equal((html.match(/class="primary-button"/g) || []).length, 1, "Exactly one primary action per card");
  if (member) assert.doesNotMatch(html, /data-action="duplicate-course"/);
  else assert.match(html, /data-action="duplicate-course"/);
  if (scenario === "admin-busy") assert.match(html, /data-action="duplicate-course"[^>]+disabled/);
  if (scenario === "mine") assert.match(html, /data-action="open-course-workbench-tab"[^>]+data-mode="learner"/);
  if (scenario === "waiting") assert.match(html, /data-action="select-course"[^>]+data-mode="status"/);
  if (scenario === "history") assert.match(html, /data-action="set-campus-section-mode"[^>]+data-mode="diplomas"/);
  if (["scheduled", "closed", "preview", "admin"].includes(scenario)) assert.doesNotMatch(html, /data-action="prepare-course-enrollment"/);
  if (scenario === "scheduled") assert.match(html, /Ver apertura/);
  if (scenario === "full") assert.match(html, /Unirme a lista de espera/);
  if (scenario === "paid") assert.match(html, /25\s*€/);
  if (scenario === "available") assert.match(html, /Gratuito para socios/);
}
const filterStart = app.indexOf('  if (action === "set-course-catalog-filter") {');
const filterEnd = app.indexOf('\n  if (action ===', filterStart + 1);
const filterContext = { action: "set-course-catalog-filter", actionTarget: { dataset: { filter: "mine" } }, courseCatalogFilter: "all", render() {} };
vm.runInNewContext(`(() => {${app.slice(filterStart, filterEnd)}})();`, filterContext);
assert.equal(filterContext.courseCatalogFilter, "mine");
for (const mode of ["courses", "operations", "groups", "diplomas"]) {
  const profile = vm.runInNewContext(`${source("getChromeProfile")}\ngetChromeProfile();`, {
    state: { activeView: "campus" }, campusSectionMode: mode, session: { role: "admin" },
    isAdminView: () => true, isMemberPreviewSession: () => false
  });
  assert.equal(profile.hideSidePanel, ["courses", "groups"].includes(mode), "Course navigation hides the duplicate summary without removing diploma previews elsewhere");
}
console.log("Focused course catalogue, role-specific filters, single cards and enrollment actions passed.");

const nextStepCases = [
  ["survey", { attendance: 50, evaluation: "Pendiente", feedbackSubmitted: false }, /Responde la encuesta/, /Ir a valoración/],
  ["waiting", { attendance: 50, evaluation: "Pendiente", feedbackSubmitted: true }, /No tienes ninguna tarea pendiente/, /Lo gestiona el instructor/],
  ["issued", { attendance: 100, evaluation: "Apto", hasDiploma: true }, /Diploma disponible/, /Descargar diploma \(PDF\)/],
  ["future", { attendance: 0, evaluation: "Pendiente", feedbackSubmitted: false }, /Consulta el material/, /registrará la asistencia después/],
  ["external-id", { hasDocumentId: false, attendance: 100, evaluation: "Apto" }, /Falta registrar tu DNI o NIE/, /Contacta con la organización/],
  ["member-id", { hasDocumentId: false, attendance: 100, evaluation: "Apto" }, /Falta registrar tu DNI o NIE/, /Solicitar cambio en mi ficha/],
  ["attendance-unset", { attendance: 0, evaluation: "Apto" }, /No tienes ninguna tarea pendiente/, /aún no ha registrado la asistencia/],
  ["attendance-zero", { attendance: 0, evaluation: "Apto" }, /No tienes ninguna tarea pendiente/, /Asistencia registrada: 0 %/]
];
for (const [label, fixture, headline, evidence] of nextStepCases) {
  const html = vm.runInNewContext(`${source("renderLearnerProgressGuard")}\nrenderLearnerProgressGuard(course, "member");`, {
    course: { id: "course-qa", status: label === "future" ? "Inscripcion abierta" : "Cierre pendiente",
      endDate: label === "future" ? "2027-01-30" : "2027-01-10", feedbackEnabled: true, feedbackRequiredForDiploma: true,
      attendance: ["attendance-unset", "future"].includes(label) ? {} : { member: fixture.attendance } },
    getLearnerCourseJourney: () => ({ enrolled: true, waiting: false, hasDiploma: false,
      contentReady: true, feedbackSubmitted: true, hasDocumentId: true, ...fixture }),
    getCourseFinalTestStatus: () => ({ exists: false }), getTodayDateInput: () => "2027-01-15",
    getCurrentAssociate: () => label === "member-id" ? { id: "associate-qa" } : null, escapeHtml
  });
  assert.match(html, /Qué te toca ahora/);
  assert.match(html, headline);
  assert.match(html, evidence);
  assert.doesNotMatch(html, /Curso al dia|No podras avanzar/);
  if (label === "survey") assert.match(html, /Lo gestiona el instructor/);
  if (label === "issued") assert.match(html, /\/api\/diplomas\/course-qa\/member\.pdf/);
  if (label === "future") assert.doesNotMatch(html, /Ir a valoración/);
  if (label === "external-id") assert.doesNotMatch(html, /data-view="join"|Solicitar cambio en mi ficha/);
  if (label === "member-id") assert.match(html, /data-anchor="joinSectionProfileEditor"/);
  if (label === "attendance-unset") assert.doesNotMatch(html, /Asistencia registrada/);
}
console.log("Learner next step and material accessibility checks passed.");

function renderMemberCertificates(course, journey, { preview = false } = {}) {
  return vm.runInNewContext(
    `${source("enrollmentCertificateDownloadUrl")}\n${source("renderMemberDiplomas")}\nrenderMemberDiplomas(member);`,
    {
      member: { id: "member-qa", name: "Socio QA" },
      state: { courses: [course] },
      escapeHtml,
      isMemberPreviewSession: () => preview,
      getCourseEnrollmentSubmission: () => null,
      getLearnerCourseJourney: () => journey,
      getLearnerPendingDiplomaReasons: () => journey.hasDiploma ? [] : [
        { label: "Asistencia", ok: false }, { label: "Evaluacion", ok: false }
      ],
      renderInstructorCertificates: () => ""
    }
  );
}
const pendingCertificateCourse = {
  id: "course-qa", title: "Jornada QA", enrolledIds: ["member-qa"], waitingIds: [],
  diplomaReady: [], enrollmentCertificateAvailable: true
};
const pendingCertificateJourney = {
  attendance: 0, evaluation: "Pendiente", enrolled: true, waiting: false, hasDiploma: false
};
let certificatesHtml = renderMemberCertificates(pendingCertificateCourse, pendingCertificateJourney);
assert.match(certificatesHtml, /Mis certificados/);
assert.match(certificatesHtml, /Certificados de inscripción/);
assert.match(certificatesHtml, /Diplomas y acreditaciones de formación realizada/);
assert.match(certificatesHtml, /No acredita asistencia/);
assert.match(certificatesHtml, /Descargar certificado de inscripción/);
assert.match(certificatesHtml, /\/api\/member\/courses\/course-qa\/enrollment-certificate\.pdf\?download=1/);
assert.match(certificatesHtml, /Pendiente: Asistencia, Evaluacion/);
assert.doesNotMatch(certificatesHtml, /Descargar PDF/);
assert.doesNotMatch(renderMemberCertificates(pendingCertificateCourse, pendingCertificateJourney, { preview: true }),
  /Descargar certificado de inscripción/);

const issuedCertificateCourse = {
  ...pendingCertificateCourse, diplomaReady: ["member-qa"], enrollmentCertificateAvailable: false
};
const issuedCertificateJourney = {
  attendance: 100, evaluation: "Apto", enrolled: true, waiting: false, hasDiploma: true
};
certificatesHtml = renderMemberCertificates(issuedCertificateCourse, issuedCertificateJourney);
assert.match(certificatesHtml, /Diploma disponible/);
assert.match(certificatesHtml, /100% asistencia/);
assert.match(certificatesHtml, /\/api\/diplomas\/course-qa\/member-qa\.pdf/);
assert.match(certificatesHtml, /Descargar PDF acumulado/);
assert.doesNotMatch(certificatesHtml, /Descargar certificado de inscripción/);
console.log("Member certificates separate enrollment certificates from completed-training diplomas.");
