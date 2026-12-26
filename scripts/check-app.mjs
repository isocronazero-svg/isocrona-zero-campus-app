import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";

const syntaxFiles = [
  "public/membership-fee-policy.js",
  "server/fixture-account-policy.js",
  "server/course-permissions.js",
  "server/course-teaching.js",
  "server/mail-delivery.js",
  "server/onboarding-state.js",
  "public/enrollment-time.js",
  "server/instructor-certificate.js",
  "server/certificate-template-image.js",
  "server/live-test-library.js", "public/assets/js/app/modules/tests/liveTestLibrary.js",
  "server/diploma-layout.js",
  "server/activity-certificate.js",
  "server/journey-participation.js",
  "server/course-reservations.js",
  "server/notices.js", "public/aviso.js", "public/assets/js/app/ui/notices.js",
  "public/assets/js/app/modules/tests/publicLiveHost.js",
  "server/question-contributions.js", "server/question-maintenance.js", "public/assets/js/app/modules/tests/questionMaintenance.js",
  "public/assets/js/app/views/testsView.js", "public/assets/js/app/ui/testNavigation.js",
  "public/assets/js/app/views/testView.js", "public/assets/js/app/modules/tests/practiceTiming.js",
  "public/assets/js/app/modules/tests/testService.js",
  "server/banners.js", "public/assets/js/app/ui/banners.js", "public/assets/js/app/ui/mobile-navigation.js",
  "server/course-shared-tests.js", "server/question-bank-import.js",
  "public/course-test.js", "public/question-bank.js", "public/assets/js/app/modules/tests/topicPicker.js",
  "public/assets/js/app/campus/sharedTests.js",
  "public/assets/js/app/campus/instructorPicker.js",
  "public/app.js",
  "public/public-live-test.js",
  "server.js",
  "server/http.js",
  "server/public-live-flow.js",
  "server/auth.js",
  "server/router-utils.js",
  "server/state-transport.js",
  "storage.js"
];
const conflictCheckedFiles = [
  "server/onboarding-state.js",
  "public/enrollment-time.js",
  "server/instructor-certificate.js",
  "server/certificate-template-image.js",
  "server/live-test-library.js", "public/assets/js/app/modules/tests/liveTestLibrary.js",
  "server/diploma-layout.js",
  "server/activity-certificate.js",
  "server/course-reservations.js",
  "public/app.js",
  "server.js",
  "server/http.js",
  "server/auth.js",
  "server/router-utils.js",
  "server/state-transport.js",
  "storage.js",
  "package.json",
  "README.md"
];
const conflictMarkerPattern = /^(<<<<<<<|=======|>>>>>>>)(.*)$/m;
const extraCheckScripts = [
  "scripts/check-membership-effective-year.mjs",
  "scripts/check-journey-participation.mjs",
  "scripts/check-course-reservations.mjs",
  "scripts/check-mail-delivery.mjs",
  "scripts/check-enrollment-time.mjs",
  "scripts/check-live-test-library.mjs",
  "scripts/check-backup-recovery.mjs",
  "scripts/check-diploma-layout.mjs",
  "scripts/check-activity-certificate.mjs",
  "scripts/check-instructor-live.mjs",
  "scripts/check-portal-feedback.mjs",
  "scripts/check-notice-attachments.mjs",
  "scripts/check-public-live-host-ui.mjs",
  "scripts/check-public-live-flow.mjs",
  "scripts/check-question-contributions.mjs",
  "scripts/check-contributions-ui.mjs",
  "scripts/check-public-live-lobby-ui.mjs",
  "scripts/check-question-maintenance-ui.mjs",
  "scripts/check-practice-timer.mjs",
  "scripts/check-learning-mode.mjs",
  "scripts/check-campus-groups.mjs",
  "scripts/check-banners.mjs",
  "scripts/check-navigation.mjs",
  "scripts/check-member-rendering.mjs",
  "scripts/check-admin-settings.mjs",
  "scripts/check-associate-payments.mjs",
  "scripts/check-associate-update.mjs",
  "scripts/check-associate-onboarding.mjs",
  "scripts/check-associate-review-navigation.mjs",
  "scripts/check-associate-workbook-import.mjs",
  "scripts/check-course-academic.mjs",
  "scripts/check-course-journey.mjs",
  "scripts/check-topic-picker.mjs",
  "scripts/check-auth-utils.mjs",
  "scripts/check-remember-me.mjs",
  "scripts/check-production-demo-admin-guard.mjs",
  "scripts/check-fixture-account-policy.mjs",
  "scripts/check-production-storage-guard.mjs",
  "scripts/check-railway-runtime.mjs",
  "scripts/check-router-utils.mjs",
  "scripts/check-state-transport.mjs",
  "scripts/check-security-hardening.mjs",
  "scripts/check-rate-limits.mjs",
  "scripts/check-payload-limits.mjs",
  "scripts/check-public-verify-xss.mjs",
  "scripts/check-issued-diplomas.mjs",
  "scripts/check-railway-ivaspe-workflow.mjs",
  "scripts/check-live-tests.mjs",
  "scripts/check-member-notifications.mjs",
  "scripts/check-test-zone.mjs",
  "scripts/check-test-zone-ivaspe-csv-files.mjs",
  "scripts/check-test-zone-duplicate-bank.mjs",
  "scripts/check-test-zone-ivaspe-dry-run.mjs",
  "scripts/check-test-zone-normalizer.mjs",
  "scripts/check-instructor-certificates.mjs",
  "scripts/check-instructor-eligibility.mjs",
  "scripts/check-instructor-picker.mjs",
  "scripts/check-form-save-recovery.mjs",
  "scripts/check-intensive-days.mjs",
  "scripts/check-v14-mobile-navigation.mjs"
];
const associateActionContracts = [
  "approve-associate",
  "approve-associate-payment",
  "approve-associate-profile-request",
  "create-associate-campus-access",
  "mark-associate-paid",
  "mark-associate-reviewed",
  "notify-associate-application",
  "notify-associate-payment",
  "notify-associate-profile-request",
  "preview-associate-workbook-import",
  "reject-associate",
  "reject-associate-payment",
  "reject-associate-profile-request",
  "request-associate-info",
  "nav-section",
  "select-associate",
  "select-associate-application",
  "select-associate-payment-submission",
  "select-associate-profile-request",
  "set-associate-section-mode",
  "settle-all-visible-associate-fees",
  "toggle-associate-application-selection",
  "toggle-associate-payment-selection",
  "toggle-associate-profile-request-selection"
];
const publicAppSnippets = [
  'return renderMemberOverview();',
  'const ASSOCIATE_ADMIN_ONLY_ACTIONS = new Set([',
  'Estas en modo socio/alumno. Vuelve a administracion para abrir esa zona.',
  'label: "Mi aula"',
  'label: "Mis diplomas"',
  'id="associateSectionToday"',
  "Hoy en socios",
  "Pendiente de revisar",
  'data-section-id="associateSectionNotifications"',
  "Crear aviso a socios",
  'loginStatus = "Acceso correcto.";\n    syncStatus = "Datos cargados";'
];

let failed = false;

for (const file of syntaxFiles) {
  const result = spawnSync(process.execPath, ["--check", file], {
    stdio: "inherit"
  });

  if (result.status !== 0) {
    failed = true;
  }
}

for (const file of conflictCheckedFiles) {
  const content = readFileSync(file, "utf8");
  if (conflictMarkerPattern.test(content)) {
    console.error(`Conflict marker found in ${file}`);
    failed = true;
  }
}

const publicAppContent = readFileSync("public/app.js", "utf8").replace(/\r\n/g, "\n");
const associateDirectoryStart = publicAppContent.indexOf('id="associateSectionAssociates"');
const associateDirectoryEnd = publicAppContent.indexOf("function renderAssociatesSide()", associateDirectoryStart);
const associateDirectoryContent =
  associateDirectoryStart >= 0 && associateDirectoryEnd > associateDirectoryStart
    ? publicAppContent.slice(associateDirectoryStart, associateDirectoryEnd)
    : "";

if (!associateDirectoryContent || associateDirectoryContent.includes('class="inline-table-actions"')) {
  console.error("Associate directory must keep row actions in the Acciones column only");
  failed = true;
}

for (const snippet of publicAppSnippets) {
  if (!publicAppContent.includes(snippet)) {
    console.error(`Missing frontend guard snippet: ${snippet}`);
    failed = true;
  }
}

for (const action of associateActionContracts) {
  const hasRenderedAction = publicAppContent.includes(`data-action="${action}"`);
  const hasHandler =
    publicAppContent.includes(`action === "${action}"`) ||
    publicAppContent.includes(`dataset.action === "${action}"`);
  if (hasRenderedAction && !hasHandler) {
    console.error(`Associate action without handler: ${action}`);
    failed = true;
  }
}

for (const script of extraCheckScripts) {
  const result = spawnSync(process.execPath, [script], {
    stdio: "inherit"
  });

  if (result.status !== 0) {
    failed = true;
  }
}

if (failed) {
  process.exit(1);
}

console.log("Full app safety check passed.");
