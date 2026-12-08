import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");
const bundledDefaultStatePath = path.join(repoRoot, "data", "default-state.json");
const nodeModulesCandidates = [
  path.join(repoRoot, "node_modules"),
  path.join(path.dirname(repoRoot), "Isocrona Zero", "node_modules")
];
const nodeModulesPath = nodeModulesCandidates.find((candidate) => existsSync(candidate)) || "";
const tempRoot = mkdtempSync(path.join(os.tmpdir(), "iz-state-transport-check-"));
const tempDataDir = path.join(tempRoot, "data");
const tempDefaultStatePath = path.join(tempRoot, "default-state.json");
const serverOut = [];
const serverErr = [];
const externalPassword = randomUUID();

async function getAvailablePort() {
  return await new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.unref();
    probe.on("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const address = probe.address();
      const port = typeof address === "object" && address ? address.port : 0;
      probe.close((error) => {
        if (error) {
          reject(error);
          return;
        }
        resolve(port);
      });
    });
  });
}

function buildSeedState() {
  const seed = JSON.parse(readFileSync(bundledDefaultStatePath, "utf8"));
  const currentYear = String(new Date().getFullYear());
  seed.accounts = (seed.accounts || []).map((account) => {
    if (account.id === "account-2") {
      return { ...account, associateId: "associate-1" };
    }
    if (account.id === "account-3") {
      return { ...account, associateId: "associate-2" };
    }
    return account;
  });
  seed.members = (seed.members || []).map((member) => {
    if (member.id === "member-1") {
      return { ...member, associateId: "associate-1" };
    }
    if (member.id === "member-2") {
      return { ...member, associateId: "associate-2" };
    }
    return member;
  });
  seed.associates = (seed.associates || []).map((associate) => ({
    ...associate,
    annualAmount: 0,
    yearlyFees: {
      ...(associate.yearlyFees || {}),
      [currentYear]: 0
    }
  }));
  seed.accounts.push({ id: "external-campus", role: "member", name: "External QA", email: "external@example.test", password: externalPassword, memberId: "external-member", associateId: "" });
  seed.members.push({ id: "external-member", name: "External QA", email: "external@example.test", role: "Alumno", associateId: "" });
  seed.campusGroups = [{ id: "internal-group", title: "Grupo interno QA", modules: [] }];
  seed.settings.smtp = {};
  seed.settings.associates.whatsappChannelInviteUrl = "https://chat.whatsapp.com/PrivateQAInvite";
  seed.settings.automation.autoRunOnSave = false;
  seed.settings.automation.autoAdvanceCourseStatus = false;
  for (const [id, status, enrollmentOpensAt] of [
    ["member-only-course", "Inscripcion abierta", ""],
    ["full-course", "Inscripcion abierta", ""],
    ["closed-course", "Cerrado", ""],
    ["future-course", "Inscripcion abierta", "2099-01-01T00:00:00.000Z"]
  ]) {
    seed.courses.push({ ...seed.courses[0], id, accessScope: "members", audience: "Socios", status, enrollmentOpensAt,
      startDate: "2099-02-01", endDate: "2099-02-02", capacity: id === "full-course" ? 1 : 2, enrollmentFee: 0,
      enrolledIds: ["member-1"], waitingIds: [], diplomaReady: [], enrollmentSubmissions: [] });
  }
  for (const [id, startDate, enrollmentClosesAt] of [
    ["past-open-course", "2000-01-01", ""],
    ["expired-explicit-course", "2099-02-01", "2000-01-01T00:00:00Z"],
    ["invalid-legacy-close", "2000-01-01", "2099-01-01T00:00:00Z"]
  ]) {
    seed.courses.push({ ...seed.courses[0], id, status: "Inscripcion abierta", accessScope: "public",
      startDate, endDate: startDate, enrollmentOpensAt: "", enrollmentClosesAt, capacity: 10,
      enrolledIds: ["member-1"], waitingIds: [], diplomaReady: [], enrollmentFee: 25,
      enrollmentSubmissions: [{ id: `proof-${id}`, memberId: "member-1", status: "pending-proof", amount: 25 }] });
  }
  seed.testZoneQuestions = [
    {
      id: "tz-question-1",
      prompt: "Pregunta sensible",
      options: ["A", "B", "C"],
      correctIndex: 1,
      explanation: "La respuesta correcta no debe viajar al socio",
      part: "comun",
      category: "seguridad",
      difficulty: "media",
      createdBy: "Admin",
      createdAt: "2026-01-01T00:00:00.000Z"
    }
  ];
  seed.testZoneResults = [
    {
      id: "tz-result-own",
      userId: "account-2",
      memberId: "member-1",
      questionIds: ["tz-question-1"],
      correctCount: 0,
      wrongCount: 1,
      total: 1,
      percentage: 0,
      createdAt: "2026-01-02T00:00:00.000Z"
    },
    {
      id: "tz-result-other",
      userId: "account-3",
      memberId: "member-2",
      questionIds: ["tz-question-1"],
      correctCount: 1,
      wrongCount: 0,
      total: 1,
      percentage: 100,
      createdAt: "2026-01-03T00:00:00.000Z"
    },
    {
      id: "tz-result-guest",
      guestName: "Invitado",
      questionIds: ["tz-question-1"],
      correctCount: 1,
      wrongCount: 0,
      total: 1,
      percentage: 100,
      createdAt: "2026-01-04T00:00:00.000Z"
    }
  ];
  seed.testZoneReviewMarks = [
    {
      id: "tz-review-own",
      userId: "account-2",
      memberId: "member-1",
      questionId: "tz-question-1",
      status: "reviewed"
    },
    {
      id: "tz-review-other",
      userId: "account-3",
      memberId: "member-2",
      questionId: "tz-question-1",
      status: "reviewed"
    }
  ];
  seed.testZoneLiveSessions = [
    {
      id: "tz-live-session-1",
      code: "LIVE1",
      title: "Sesion visible solo admin",
      questionIds: ["tz-question-1"],
      attempts: [{ participantName: "Participante", score: 1 }],
      active: true
    }
  ];
  return seed;
}

function startServer(port, baseUrl) {
  mkdirSync(tempDataDir, { recursive: true });
  writeFileSync(tempDefaultStatePath, JSON.stringify(buildSeedState(), null, 2));

  const child = spawn(process.execPath, ["server.js"], {
    cwd: repoRoot,
    env: {
      ...process.env,
      ...(nodeModulesPath ? { NODE_PATH: nodeModulesPath } : {}),
      PORT: String(port),
      IZ_BASE_URL: baseUrl,
      IZ_DATA_DIR: tempDataDir,
      IZ_DEFAULT_STATE_PATH: tempDefaultStatePath,
      AUTOMATION_INTERVAL_MS: "3600000",
      IZ_RECOVERY_ADMIN_PASSWORD: ""
    },
    stdio: ["ignore", "pipe", "pipe"]
  });
  child.stdout.on("data", (chunk) => serverOut.push(String(chunk)));
  child.stderr.on("data", (chunk) => serverErr.push(String(chunk)));
  return child;
}

async function stopServer(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) {
    return;
  }
  await new Promise((resolve) => {
    const timeout = setTimeout(resolve, 1000);
    timeout.unref();
    child.once("exit", () => {
      clearTimeout(timeout);
      resolve();
    });
    child.kill();
  });
}

async function waitForServer(baseUrl, attempts = 40) {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      const response = await fetch(new URL("/healthz", baseUrl));
      if (response.ok) {
        return;
      }
    } catch (error) {
    }
    await delay(250);
  }
  throw new Error(`Servidor no disponible.\nSTDOUT:\n${serverOut.join("")}\nSTDERR:\n${serverErr.join("")}`);
}

function createClient(label, baseUrl) {
  const cookies = new Map();
  return {
    async request(method, requestPath, body, options = {}) {
      const headers = { Accept: "application/json", ...(options.headers || {}) };
      const cookieHeader = Array.from(cookies.entries())
        .map(([name, value]) => `${name}=${value}`)
        .join("; ");
      if (cookieHeader) {
        headers.Cookie = cookieHeader;
      }

      let payload;
      if (body !== undefined) {
        headers["Content-Type"] = "application/json";
        payload = JSON.stringify(body);
      }

      const response = await fetch(new URL(requestPath, baseUrl), {
        method,
        headers,
        body: payload
      });
      const setCookie = response.headers.get("set-cookie");
      if (setCookie) {
        const cookiePair = setCookie.split(";")[0];
        const separator = cookiePair.indexOf("=");
        if (separator > 0) {
          cookies.set(cookiePair.slice(0, separator), cookiePair.slice(separator + 1));
        }
      }

      const text = await response.text();
      const contentType = response.headers.get("content-type") || "";
      const parsedBody = contentType.includes("application/json") && text ? JSON.parse(text) : text;
      if (!response.ok && options.allowFailure !== true) {
        throw new Error(`${label} ${method} ${requestPath} -> ${response.status}: ${parsedBody?.error || text}`);
      }
      return { status: response.status, body: parsedBody };
    }
  };
}

async function login(client, email, password) {
  const response = await client.request("POST", "/api/login", { email, password });
  assert.equal(response.body?.ok, true, `Login esperado para ${email}`);
}

async function main() {
  const port = await getAvailablePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const server = startServer(port, baseUrl);
  try {
    await waitForServer(baseUrl);

    const adminClient = createClient("admin", baseUrl);
    const memberClient = createClient("member", baseUrl);

    await login(adminClient, "admin@isocronazero.org", "campus123");
    await login(memberClient, "lucia@isocronazero.org", "bomberos123");

    const memberState = (await memberClient.request("GET", "/api/state")).body;
    assert.equal(memberState.settings.associates.whatsappChannelInviteUrl, "https://chat.whatsapp.com/PrivateQAInvite");
    assert.equal(memberState.testZoneQuestions?.length, 1, "El socio debe recibir preguntas publicas");
    assert.equal("correctIndex" in memberState.testZoneQuestions[0], false, "El socio no debe recibir correctIndex");
    assert.equal("correctAnswer" in memberState.testZoneQuestions[0], false, "El socio no debe recibir correctAnswer");
    assert.equal("explanation" in memberState.testZoneQuestions[0], false, "El socio no debe recibir explicacion");
    assert.deepEqual(
      (memberState.testZoneResults || []).map((result) => result.id),
      ["tz-result-own"],
      "El socio solo debe recibir sus resultados"
    );
    assert.deepEqual(
      (memberState.testZoneReviewMarks || []).map((mark) => mark.id),
      ["tz-review-own"],
      "El socio solo debe recibir sus marcas de repaso"
    );
    assert.deepEqual(memberState.testZoneLiveSessions, [], "El socio no debe recibir sesiones live completas");

    const adminState = (await adminClient.request("GET", "/api/state")).body;
    assert.equal(adminState.testZoneQuestions?.[0]?.correctIndex, 1, "Admin debe mantener correctIndex");
    assert.equal(
      adminState.testZoneQuestions?.[0]?.explanation,
      "La respuesta correcta no debe viajar al socio",
      "Admin debe mantener explicacion"
    );
    assert.equal(adminState.testZoneResults?.length, 3, "Admin debe mantener todos los resultados Test Zone");
    assert.equal(adminState.testZoneReviewMarks?.length, 2, "Admin debe mantener todas las marcas");
    assert.equal(adminState.testZoneLiveSessions?.length, 1, "Admin debe mantener sesiones live completas");
    assert.equal(adminState.testZoneLiveSessions?.[0]?.code, "LIVE1", "Admin debe mantener detalle de sesion live");

    const profile = (await adminClient.request("POST", "/api/account/member-profile")).body;
    const ownState = (await adminClient.request("GET", "/api/state?mode=self")).body;
    assert.ok(ownState.courses.some((course) => course.id === "member-only-course"), "Own admin learner can browse member courses without creating a paid membership");
    assert.ok(ownState.campusGroups.length > 0, "Own admin learner can browse internal groups");
    assert.deepEqual(ownState.members.map((member) => member.id), [profile.memberId]);
    assert.deepEqual(ownState.courses.find((course) => course.id === "member-only-course").enrolledIds, []);
    assert.equal("correctIndex" in ownState.testZoneQuestions[0], false);
    assert.deepEqual(ownState.testZoneLiveSessions, []);
    await adminClient.request("POST", "/api/member/courses/member-only-course/enroll", { memberId: "external-member" });
    const afterEnrollment = (await adminClient.request("GET", "/api/state")).body;
    assert.deepEqual(afterEnrollment.courses.find((course) => course.id === "member-only-course").enrolledIds, ["member-1", profile.memberId]);
    assert.equal(afterEnrollment.associates.length, adminState.associates.length, "Enrollment must not create a paid membership");
    await adminClient.request("POST", "/api/member/courses/full-course/enroll", {});
    const capacityState = (await adminClient.request("GET", "/api/state")).body;
    const fullCourse = capacityState.courses.find(course => course.id === "full-course");
    assert.deepEqual(fullCourse.enrolledIds, ["member-1"], "Admin learner cannot bypass capacity");
    assert.deepEqual(fullCourse.waitingIds, [profile.memberId]);
    for (const id of ["closed-course", "future-course"]) {
      assert.equal((await adminClient.request("POST", `/api/member/courses/${id}/enroll`, {}, { allowFailure: true })).status, 403);
    }
    for (const id of ["past-open-course", "expired-explicit-course", "invalid-legacy-close"]) {
      const denied = await adminClient.request("POST", `/api/member/courses/${id}/enroll`, {}, { allowFailure: true });
      assert.equal(denied.status, 403);
      assert.match(denied.body.error, /cerrada/);
      assert.doesNotMatch(denied.body.error, /abrira/);
      const paymentProof = { name: "qa-proof.pdf", type: "application/pdf", contentBase64: Buffer.from("synthetic proof").toString("base64") };
      await memberClient.request("POST", `/api/member/courses/${id}/enrollment-proof`, { paymentProof });
      const stored = (await adminClient.request("GET", "/api/state")).body.courses.find(c => c.id === id);
      assert.deepEqual(stored.enrolledIds, ["member-1"]);
      assert.deepEqual(stored.waitingIds, []);
      assert.equal(stored.enrollmentSubmissions.length, 1);
      assert.equal(stored.enrollmentSubmissions[0].paymentProof.contentBase64, paymentProof.contentBase64);
    }
    const catalog = (await adminClient.request("GET", "/api/public-campus/courses")).body.courses;
    const publicCatalog = await fetch(new URL("/api/public-campus/courses", baseUrl));
    assert.equal(publicCatalog.status, 200);
    assert.deepEqual((await publicCatalog.json()).courses, catalog);
    assert.ok(!catalog.some(course => course.id === "member-only-course"));
    const publicCourse = catalog.find(course => course.id === "past-open-course");
    assert.equal(publicCourse.enrolledCount, 1);
    assert.equal(publicCourse.waitingCount, 0);
    assert.equal(publicCourse.seatsAvailable, 9);
    assert.ok(!Object.hasOwn(publicCourse, "enrollmentSubmissions"));
    for (const id of ["past-open-course", "expired-explicit-course", "invalid-legacy-close"]) {
      assert.equal(catalog.find(c => c.id === id).enrollmentWindowOpen, false);
      assert.equal(catalog.find(c => c.id === id).enrollmentWindowState, "closed");
    }
    const coursePayload = { id: "course-window-qa", title: "Window QA", type: "Practica", hours: 4, capacity: 10,
      startDate: "2099-02-01", endDate: "2099-02-01", enrollmentOpensAt: "2099-01-01T09:00",
      enrollmentClosesAt: "2099-01-31T20:00" };
    const coursePath = "/api/courses/course-window-qa";
    assert.equal((await adminClient.request("POST", "/api/courses", { ...coursePayload, enrollmentClosesAt: "2099-02-01T00:00" }, { allowFailure: true })).status, 400);
    await adminClient.request("POST", "/api/courses", coursePayload);
    let storedWindow = (await adminClient.request("GET", "/api/state")).body.courses.find(c => c.id === coursePayload.id);
    assert.equal(storedWindow.enrollmentClosesAt, "2099-01-31T19:00:00.000Z");
    for (const changes of [
      { enrollmentClosesAt: "2099-02-01T00:00" }, { enrollmentClosesAt: "2099-02-01T10:00" },
      { enrollmentClosesAt: "2099-01-01T09:00" }, { enrollmentClosesAt: "bad" },
      { enrollmentOpensAt: "2099-01-31T21:00" }, { startDate: "2099-01-31" },
      { enrollmentClosesAt: "", enrollmentOpensAt: "2099-02-01T00:00" }
    ]) {
      assert.equal((await adminClient.request("PATCH", coursePath, changes, { allowFailure: true })).status, 400);
      const after = (await adminClient.request("GET", "/api/state")).body.courses.find(c => c.id === coursePayload.id);
      assert.equal(after.enrollmentClosesAt, storedWindow.enrollmentClosesAt, "Rejected temporal patch must not persist");
    }
    await adminClient.request("PATCH", coursePath, { title: "Title only" });
    assert.equal((await adminClient.request("GET", "/api/state")).body.courses.find(c => c.id === coursePayload.id).enrollmentClosesAt, storedWindow.enrollmentClosesAt);
    const badState = (await adminClient.request("GET", "/api/state")).body;
    badState.courses.find(c => c.id === coursePayload.id).enrollmentOpensAt = "2099-02-01T00:00";
    assert.equal((await adminClient.request("POST", "/api/state", badState, { allowFailure: true })).status, 400);
    const staleState = (await adminClient.request("GET", "/api/state")).body;
    await adminClient.request("PATCH", coursePath, { enrollmentClosesAt: "2099-01-30T20:00" });
    await adminClient.request("POST", "/api/state", staleState);
    assert.equal((await adminClient.request("GET", "/api/state")).body.courses.find(c => c.id === coursePayload.id).enrollmentClosesAt,
      "2099-01-30T19:00:00.000Z", "Old global save must preserve the updated deadline");
    await adminClient.request("PATCH", coursePath, { enrollmentClosesAt: "" });
    storedWindow = (await adminClient.request("GET", "/api/state")).body.courses.find(c => c.id === coursePayload.id);
    assert.equal(storedWindow.enrollmentClosesAt, "", "Clearing explicit close restores fallback without persisting it");
    await adminClient.request("POST", "/api/state", staleState);
    assert.equal((await adminClient.request("GET", "/api/state")).body.courses.find(c => c.id === coursePayload.id).enrollmentClosesAt,
      "", "Old global save must not resurrect a cleared deadline");
    const external = createClient("external", baseUrl);
    await login(external, "external@example.test", externalPassword);
    const externalState = (await external.request("GET", "/api/state")).body;
    assert.equal(externalState.settings.associates.whatsappChannelInviteUrl, "", "External accounts must not receive the private invitation");
    assert.ok(!externalState.courses.some((course) => course.id === "member-only-course"));
    assert.deepEqual(externalState.campusGroups, []);
    assert.equal((await external.request("POST", "/api/member/courses/member-only-course/enroll", {}, { allowFailure: true })).status, 403);
    const preview = (await adminClient.request("GET", "/api/state?mode=preview&memberId=external-member")).body;
    assert.deepEqual(preview.campusGroups, [], "Preview must not inherit the admin's own learning privileges");
    assert.ok(!preview.courses.some((course) => course.id === "member-only-course"));
    const linkedAdminState = (await adminClient.request("GET", "/api/state")).body;
    const adminAccount = linkedAdminState.accounts.find(item => item.role === "admin");
    adminAccount.associateId = "admin-membership";
    linkedAdminState.associates.push({ id: "admin-membership", linkedAccountId: adminAccount.id,
      email: adminAccount.email, firstName: "Admin", lastName: "QA", status: "Activa", annualAmount: 0 });
    linkedAdminState.campusGroups.push({ id: "admin-only-group", title: "Solo admin QA", allowedAccountIds: [adminAccount.id], modules: [] });
    await adminClient.request("POST", "/api/state", linkedAdminState);
    const scopedPreview = (await adminClient.request("GET", "/api/state?mode=preview&memberId=external-member")).body;
    assert.equal(scopedPreview.settings.associates.whatsappChannelInviteUrl, "", "External preview must not inherit the private invitation");
    assert.deepEqual(scopedPreview.associates, [], "Preview cannot inherit the admin membership");
    assert.deepEqual(scopedPreview.campusGroups, [], "Admin grants must not pass to external preview");
    assert.ok(!scopedPreview.courses.some(course => course.id === "member-only-course"));
    const memberPreview = (await adminClient.request("GET", "/api/state?mode=preview&memberId=member-1")).body;
    assert.ok(!memberPreview.campusGroups.some(group => group.id === "admin-only-group"), "Preview must respect explicit group grants");
    assert.deepEqual(memberPreview.associates.map(item => item.id), ["associate-1"]);
    const adminWorkingState = (await adminClient.request("GET", "/api/state")).body;
    adminWorkingState.selectedAssociateId = "associate-1";
    adminWorkingState.selectedMemberId = "member-1";
    adminWorkingState.selectedCourseId = "member-only-course";
    adminWorkingState.activeView = "associates";
    await adminClient.request("POST", "/api/state", adminWorkingState);
    const isolated = (await adminClient.request("GET", "/api/state")).body;
    assert.equal(isolated.selectedMemberId, adminAccount.memberId);
    assert.equal(isolated.selectedAssociateId, "admin-membership");
    assert.equal(isolated.selectedCourseId, null);
    assert.equal(isolated.activeView, "overview");

  } finally {
    await stopServer(server);
    rmSync(tempRoot, { recursive: true, force: true });
  }
}

main()
  .then(() => {
    console.log("State transport scoping check passed.");
  })
  .catch((error) => {
    console.error(error);
    console.error(`STDOUT:\n${serverOut.join("")}`);
    console.error(`STDERR:\n${serverErr.join("")}`);
    rmSync(tempRoot, { recursive: true, force: true });
    process.exit(1);
  });
