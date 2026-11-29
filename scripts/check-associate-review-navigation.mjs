import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import feePolicy from "../public/membership-fee-policy.js";

const app = readFileSync(new URL("../public/app.js", import.meta.url), "utf8").replace(/\r\n/g, "\n");

function extractAction(action, nextAction) {
  const start = app.indexOf(`  if (action === "${action}") {`);
  const end = app.indexOf(`  if (action === "${nextAction}"`, start);
  assert.ok(start >= 0 && end > start, `Handler ${action} must exist`);
  return app.slice(start, end);
}

const handlers = [
  extractAction("select-associate-application", "select-next-associate-application"),
  extractAction("select-associate-payment-submission", "select-associate-profile-request"),
  extractAction("select-associate-profile-request", "select-associate")
].join("\n");
const focusStart = app.indexOf("function focusAssociatesSidePanel() {");
const focusEnd = app.indexOf("\nfunction focusAssociatesWorkbench()", focusStart);
assert.ok(focusStart >= 0 && focusEnd > focusStart, "Associate side-panel focus helper must exist");

function runHandler(action, dataset, activeView = "associates") {
  const events = [];
  const context = {
    action,
    actionTarget: { dataset },
    state: { activeView },
    associatesSectionMode: "directory",
    render: () => events.push("render"),
    requestAnimationFrame: (callback) => {
      events.push("animation-frame");
      callback();
    },
    findAssociatePaymentSubmission: () => ({ associateId: "associate-payment" }),
    findAssociateProfileRequest: () => ({ associateId: "associate-profile" }),
    sidePanel: {
      querySelector: () => ({
        scrollIntoView: (options) => events.push(["scrollIntoView", options]),
        focus: (options) => events.push(["focus", options])
      }),
      scrollTo: (options) => events.push(["scrollTo", options]),
      scrollIntoView: (options) => events.push(["scrollIntoView", options])
    }
  };

  vm.runInNewContext(`${app.slice(focusStart, focusEnd)}\n(function () {\n${handlers}\n})();`, context);
  return { context, events };
}

const cases = [
  ["select-associate-application", { applicationId: "application-qa" }, "selectedAssociateApplicationId", "application-qa", undefined, "applications"],
  ["select-associate-payment-submission", { submissionId: "submission-qa" }, "selectedAssociatePaymentSubmissionId", "submission-qa", "associate-payment", "fees"],
  ["select-associate-profile-request", { requestId: "request-qa" }, "selectedAssociateProfileRequestId", "request-qa", "associate-profile", "profiles"]
];

for (const activeView of ["overview", "associates", "reports"]) {
  const { context } = runHandler("select-associate-application", { applicationId: "application-qa" }, activeView);
  assert.equal(context.state.activeView, "associates", "Opening an application must navigate to its detail from any dashboard");
  assert.equal(context.state.selectedAssociateApplicationId, "application-qa");
}

for (const [action, dataset, selectedKey, selectedValue, associateId, mode] of cases) {
  const { context, events } = runHandler(action, dataset);
  assert.equal(context.state[selectedKey], selectedValue);
  assert.equal(context.state.selectedAssociateId, associateId);
  assert.equal(context.associatesSectionMode, mode);
  assert.equal(events[0], "render", "The selected detail must render before moving focus");
  assert.equal(events[1], "animation-frame", "Focus must wait for the selected detail to render");
  assert.equal(events[2][0], "scrollTo");
  assert.equal(events[2][1].top, 0, "Mobile review must start at the top of the side panel");
  assert.equal(events[2][1].behavior, "smooth");
  assert.equal(events[3][0], "scrollIntoView");
  assert.equal(events[3][1].behavior, "smooth");
  assert.equal(events[3][1].block, "nearest", "Desktop review must avoid an unnecessary page jump");
  assert.equal(events[3][1].inline, "nearest");
  assert.equal(events[4][0], "focus");
  assert.equal(events[4][1].preventScroll, true, "Keyboard focus must not undo the smooth scroll");
  assert.equal(events.length, 5, "Exactly one focus/scroll sequence per click");
}

const sideStart = app.indexOf("function renderAssociatesSide() {");
const sideEnd = app.indexOf("\nfunction renderLegacyPaymentProofs", sideStart);
assert.ok(sideStart >= 0 && sideEnd > sideStart, "Associate side-panel renderer must exist");

function renderSelectedApplication(application, mode = "applications") {
  const associate = { id: "associate-old", firstName: "Otro socio", associateNumber: 8 };
  const payment = { id: "payment-old", associateId: associate.id, status: "Pendiente de revision" };
  const profile = { id: "profile-old", associateId: associate.id, status: "Pendiente de revision" };
  const context = {
    associatesSectionMode: mode,
    effectiveMembershipFeeYear: feePolicy.effectiveMembershipFeeYear,
    state: {
      selectedAssociateApplicationId: application.id,
      selectedAssociatePaymentSubmissionId: payment.id,
      selectedAssociateProfileRequestId: profile.id,
      selectedAssociateId: associate.id,
      associateApplications: [application],
      associatePaymentSubmissions: [payment],
      associateProfileRequests: [profile],
      associates: [associate]
    },
    isAdminView: () => true,
    findAssociateApplication: (id) => id === application.id ? application : null,
    findAssociatePaymentSubmission: () => payment,
    findAssociateProfileRequest: () => profile,
    findAssociate: () => associate,
    getAssociateFullName: () => "Otro socio",
    findAccountByAssociate: () => null,
    findMember: () => null,
    getAssociatePayments: () => [],
    getAssociateApplicationReadiness: () => ({ ready: true, blockers: [], flags: {} }),
    getNextPendingAssociateApplication: () => null,
    isAssociateApplicationPending: () => true,
    getAssociateQuotaGap: () => 0,
    getAssociateApplicantName: () => "Solicitud QA",
    escapeHtml: (value) => String(value),
    formatCurrency: (value) => String(value),
    ASSOCIATE_SECTION_LINKS: [],
    renderProfileReviewInlineEditor: () => "",
    renderAssociateProfileRequestComparison: () => "",
    encodeURIComponent
  };
  return vm.runInNewContext(`(${app.slice(sideStart, sideEnd)})(state.associateApplications[0])`, context);
}

const withProofs = renderSelectedApplication({
  id: "application-qa",
  status: "Pendiente de revision",
  email: "qa@example.test",
  paymentProof: "folder/proof one.pdf",
  paymentProof2: "proof-two.pdf"
});
assert.match(withProofs, />Abrir justificante<\/a>/);
assert.match(withProofs, />Abrir justificante 2<\/a>/);
assert.match(withProofs, /href="\/api\/associates\/files\/folder%2Fproof%20one\.pdf"/);
assert.match(withProofs, /href="\/api\/associates\/files\/proof-two\.pdf"/);
assert.match(withProofs, /data-associate-review-detail tabindex="-1"/);
assert.match(withProofs, /Solicitud activa: Solicitud QA/);
assert.doesNotMatch(withProofs, /Ficha activa: Otro socio|data-action="approve-associate-payment"|data-action="approve-associate-profile-request"/);
assert.match(withProofs, /data-action="reject-associate"/);
assert.match(withProofs, /data-action="request-associate-info"/);
assert.doesNotMatch(withProofs, /data-action="reopen-associate-application"/);

const pendingDocumentation = renderSelectedApplication({
  id: "application-pending-documentation",
  status: "Pendiente de documentacion",
  email: "qa@example.test"
});
assert.match(pendingDocumentation, /data-action="reopen-associate-application"/);
assert.doesNotMatch(pendingDocumentation, /data-action="request-associate-info"/);
assert.match(pendingDocumentation, /data-action="reject-associate"/);

for (const status of ["Aprobada", "Rechazada"]) {
  const resolved = renderSelectedApplication({ id: "resolved-application", status });
  assert.doesNotMatch(resolved, /data-action="(?:request-associate-info|reopen-associate-application|reject-associate)"/);
}

const withoutProofs = renderSelectedApplication({
  id: "application-without-proofs",
  status: "Pendiente de revision",
  email: "qa@example.test"
});
assert.doesNotMatch(withoutProofs, /Abrir justificante/);
assert.doesNotMatch(withoutProofs, /\/api\/associates\/files\//);

for (const [mode, action] of [["fees", "approve-associate-payment"], ["profiles", "approve-associate-profile-request"]]) {
  const html = renderSelectedApplication({ id: "stale-application", paymentProof: "stale.pdf" }, mode);
  assert.match(html, new RegExp(`data-action="${action}"`));
  assert.doesNotMatch(html, /data-action="approve-associate"|stale\.pdf|Solicitud activa/);
}
// Rendering the applications list previously threw before the focus callback could run.
assert.doesNotMatch(app, /blockedFilteredApplications/);
const blockedCount = app.match(/\$\{(selectableApplications\.filter\(\(item\) => !getAssociateApplicationReadiness\(item\)\.ready\)\.length)\}/)?.[1];
assert.ok(blockedCount);
assert.equal(vm.runInNewContext(blockedCount, {
  selectableApplications: [{ ready: true }, { ready: false }],
  getAssociateApplicationReadiness: item => item
}), 1);
const readyCount = app.match(/\$\{(selectableApplications\.filter\(\(item\) => getAssociateApplicationReadiness\(item\)\.ready\)\.length)\}/)?.[1];
assert.ok(readyCount, "Ready count must exclude blocked applications");
for (const readiness of [[], [true], [false], [true, false]]) {
  const context = { selectableApplications: readiness.map(ready => ({ ready })), getAssociateApplicationReadiness: item => item };
  const ready = vm.runInNewContext(readyCount, context);
  const blocked = vm.runInNewContext(blockedCount, context);
  assert.equal(ready, readiness.filter(Boolean).length);
  assert.equal(ready + blocked, readiness.length, "Pending categories must not overlap");
}

// Empty fields must not appear green while they still block approval.
const validationStart = app.indexOf("function getAssociateApplicationReviewIssues(application) {");
const validationEnd = app.indexOf("\nfunction isAssociateApplicationPending", validationStart);
const validationContext = {
  state: { associates: [], associateApplications: [] },
  escapeHtml: value => String(value).replaceAll("<", "&lt;")
};
vm.createContext(validationContext);
vm.runInContext(app.slice(validationStart, validationEnd), validationContext);
const completeApplication = {
  id: "application-required-fields", firstName: "Synthetic", lastName: "QA", email: "qa@example.test",
  phone: "600000000", dni: "QA20261016", service: "Synthetic", paymentProof: "synthetic.pdf"
};
assert.equal(validationContext.getAssociateApplicationReadiness(completeApplication).ready, true);
for (const [field, label] of [["dni", "Sin DNI/NIE"], ["email", "Sin email"], ["phone", "Sin telefono"]]) {
  const incomplete = { ...completeApplication, [field]: "" };
  assert.equal(validationContext.getAssociateApplicationReadiness(incomplete).ready, false);
  assert.match(validationContext.renderAssociateApplicationValidationChips(incomplete), new RegExp(`validation-chip warning">${label}`));
}
const previewStart = app.indexOf("  const renderApplicationPreview = (item) => {");
const previewEnd = app.indexOf("\n  const renderProfileRequestPreview", previewStart);
Object.assign(validationContext, {
  getAssociateApplicantName: item => item.firstName,
  formatDateTime: value => String(value || ""),
  application: { ...completeApplication, dni: "" }
});
const preview = vm.runInContext(`(() => { ${app.slice(previewStart, previewEnd)}; return renderApplicationPreview(application); })()`, validationContext);
assert.match(preview, /Falta DNI\/NIE/);
assert.match(preview, /data-action="approve-associate"[^>]*disabled/);
assert.match(preview, /data-action="select-associate-application"/);
assert.doesNotMatch(preview, /DNI OK/);
const join = readFileSync(new URL("../public/join.html", import.meta.url), "utf8");
assert.match(join, /id="joinDni"[^>]*required/);

const tracking = readFileSync(new URL("../public/application.js", import.meta.url), "utf8").replace(/\r\n/g, "\n");
const trackingRenderStart = tracking.indexOf("function renderApplication() {");
const trackingRenderEnd = tracking.indexOf("\nfunction getApplicantName", trackingRenderStart);
for (const [status, needsDni, visible] of [
  ["Pendiente de revision", true, true], ["Pendiente de documentacion", true, true],
  ["Pendiente de revision", false, false], ["Aprobada", true, false], ["Rechazada", true, false]
]) {
  const detail = { innerHTML: "" };
  vm.runInNewContext(`${tracking.slice(trackingRenderStart, trackingRenderEnd)}; renderApplication();`, {
    currentApplication: { ...completeApplication, status, needsDni }, applicationDetail: detail,
    getApplicationStatusLabel: value => value, getApplicationNextStep: () => "Revision",
    getApplicantName: () => "Synthetic QA", formatDateTime: () => "", escapeHtml: value => String(value || "")
  });
  assert.equal(detail.innerHTML.includes('id="applicationDniForm"'), visible);
}
const completionStart = tracking.indexOf('  if (event.target.id === "applicationDniForm") {');
const completionEnd = tracking.indexOf('  if (event.target.id !== "applicationReplyForm")', completionStart);
let releaseCompletion;
const completionContext = {
  event: { target: { id: "applicationDniForm" }, preventDefault() {} },
  currentApplication: { id: "first" }, currentToken: "first-token", applicationStatus: {},
  document: { getElementById: () => ({ value: "QA20261016" }) },
  fetch: () => new Promise(resolve => { releaseCompletion = resolve; }),
  renderApplication: () => assert.fail("Una respuesta antigua no debe reemplazar otra solicitud"), encodeURIComponent
};
vm.createContext(completionContext);
const pendingCompletion = vm.runInContext(`(async () => { ${tracking.slice(completionStart, completionEnd)} })()`, completionContext);
completionContext.currentToken = "second-token";
completionContext.currentApplication = { id: "second" };
releaseCompletion({ ok: true, json: async () => ({ ok: true, application: { id: "first" } }) });
await pendingCompletion;
assert.equal(completionContext.currentApplication.id, "second");

for (const [status, paymentProof, visible] of [
  ["Pendiente de documentacion", "", true], ["Pendiente de documentacion", "existing.pdf", false],
  ["Pendiente de revision", "", false], ["Aprobada", "", false], ["Rechazada", "", false]
]) {
  const detail = { innerHTML: "" };
  vm.runInNewContext(`${tracking.slice(trackingRenderStart, trackingRenderEnd)}; renderApplication();`, {
    currentApplication: { ...completeApplication, status, paymentProof }, applicationDetail: detail,
    getApplicationStatusLabel: value => value, getApplicationNextStep: () => "Revision",
    getApplicantName: () => "Synthetic QA", formatDateTime: () => "", escapeHtml: value => String(value || "")
  });
  assert.equal(detail.innerHTML.includes('id="applicationReplyPaymentProof"'), visible);
}

const replyStart = tracking.indexOf('  if (event.target.id !== "applicationReplyForm")');
const replyEnd = tracking.indexOf('\n});\n\nasync function bootstrap', replyStart);
assert.ok(replyStart >= 0 && replyEnd > replyStart);
const fileInputStart = tracking.indexOf("async function readFileInput(input) {");
const fileInputEnd = tracking.indexOf("\nfunction readFileAsBase64", fileInputStart);
assert.equal(await vm.runInNewContext(`${tracking.slice(fileInputStart, fileInputEnd)}; readFileInput(null);`), null, "El formulario con justificante previo funciona sin el campo opcional");
function createReplyContext(overrides = {}) {
  return {
    event: { target: { id: "applicationReplyForm" }, preventDefault() {} },
    currentApplication: { id: "first" }, currentToken: "first-token", applicationStatus: {},
    document: { getElementById: id => ({ id, value: "Captured note" }) },
    readFileInput: async input => input.id === "applicationReplyPaymentProof" ? { name: "synthetic.pdf" } : null,
    renderApplication() {}, encodeURIComponent, ...overrides
  };
}
function submitReply(context) {
  vm.createContext(context);
  return vm.runInContext(`(async () => { ${tracking.slice(replyStart, replyEnd)} })()`, context);
}
let sentReply;
const successfulReply = createReplyContext({ fetch: async (url, options) => {
  sentReply = { url, body: JSON.parse(options.body) };
  return { ok: true, json: async () => ({ application: { id: "first", paymentProof: "stored.pdf" } }) };
} });
await submitReply(successfulReply);
assert.equal(sentReply.url, "/api/associates/applications/public/first-token/reply");
assert.deepEqual(sentReply.body.paymentProofFile, { name: "synthetic.pdf" });
assert.equal(sentReply.body.note, "Captured note");
assert.equal(successfulReply.currentApplication.paymentProof, "stored.pdf");

let releaseFiles;
const fileRead = new Promise(resolve => { releaseFiles = resolve; });
const switchingWhileReading = createReplyContext({
  readFileInput: () => fileRead,
  fetch: () => assert.fail("Los archivos de una solicitud no se envian a otra al cambiar de token")
});
const pendingFiles = submitReply(switchingWhileReading);
switchingWhileReading.currentToken = "second-token";
switchingWhileReading.currentApplication = { id: "second" };
releaseFiles(null);
await pendingFiles;
assert.equal(switchingWhileReading.currentApplication.id, "second");

let releaseReply;
const switchingWhileSending = createReplyContext({
  fetch: () => new Promise(resolve => { releaseReply = resolve; }),
  renderApplication: () => assert.fail("Una respuesta antigua no reemplaza la solicitud actual")
});
const pendingReply = submitReply(switchingWhileSending);
while (!releaseReply) await Promise.resolve();
switchingWhileSending.currentToken = "second-token";
switchingWhileSending.currentApplication = { id: "second" };
releaseReply({ ok: true, json: async () => ({ application: { id: "first" } }) });
await pendingReply;
assert.equal(switchingWhileSending.currentApplication.id, "second");
const unreadableFile = createReplyContext({
  readFileInput: async () => { throw new Error("No se pudo leer el archivo"); },
  fetch: () => assert.fail("Un error de lectura no envia una solicitud incompleta")
});
await submitReply(unreadableFile);
assert.equal(unreadableFile.applicationStatus.textContent, "No se pudo leer el archivo");

console.log("Associate review navigation check passed.");
