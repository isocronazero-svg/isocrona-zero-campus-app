import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import http from "node:http";
import vm from "node:vm";

const { createOnboardingStateAccess } = createRequire(import.meta.url)("../server/onboarding-state.js");
{
  let libraryState = { campusGroups: [{ id: "group", contentRevision: 0, modules: [] }] };
  const libraryAccess = createOnboardingStateAccess({ readState: () => structuredClone(libraryState),
    writeState: next => { libraryState = structuredClone(next); } });
  const oldWriter = libraryAccess.readState();
  const upload = libraryAccess.readState();
  upload.campusGroups[0].contentRevision = 1;
  upload.campusGroups[0].modules = [{ id: "module", documents: [{ id: "new", attachment: { contentBase64: "UUE=" } }] }];
  libraryAccess.writeState(upload);
  libraryAccess.writeState(oldWriter);
  assert.equal(libraryState.campusGroups[0].contentRevision, 1);
  assert.equal(libraryState.campusGroups[0].modules[0].documents[0].attachment.contentBase64, "UUE=",
    "An older asynchronous writer cannot discard a group contribution");
}
let stored = { courses: [{ id: "qa", attendance: { pupil: 100 }, evaluations: { pupil: "Apto" }, diplomaReady: [] }] };
const access = createOnboardingStateAccess({ readState: () => structuredClone(stored), writeState: state => { stored = structuredClone(state); } });
const staleAutomation = access.readState();
const corrected = access.readState();
corrected.courses[0].attendance.pupil = 0;
corrected.courses[0].evaluations.pupil = "No apto";
access.writeState(corrected);
staleAutomation.courses[0].diplomaReady = ["pupil", "unchanged-pupil"];
access.writeState(staleAutomation);
assert.equal(stored.courses[0].evaluations.pupil, "No apto");
assert.deepEqual(stored.courses[0].diplomaReady, ["unchanged-pupil"], "Reject stale grades without losing unrelated valid issuance");
const beforeClosure = access.readState();
const closure = access.readState();
closure.courses[0].attendance.pupil = 100;
closure.courses[0].evaluations.pupil = "Apto";
closure.courses[0].diplomaReady = ["unchanged-pupil", "pupil"];
access.writeState(closure);
access.writeState(beforeClosure);
assert.deepEqual(stored.courses[0].diplomaReady, ["unchanged-pupil", "pupil"], "A stale writer cannot lose a confirmed closure");
const reconstructedBaseline = access.readState();
const reconstructed = structuredClone(reconstructedBaseline);
access.reconcileState(reconstructed, reconstructedBaseline);
const laterCorrection = access.readState();
laterCorrection.courses[0].attendance.pupil = 0;
laterCorrection.courses[0].evaluations.pupil = "No apto";
access.writeState(laterCorrection);
access.writeState(reconstructed);
assert.equal(stored.courses[0].evaluations.pupil, "No apto", "Reconstructed payload stays protected across later automation awaits");
assert.ok(stored.courses[0].diplomaReady.includes("pupil"), "Previously issued diplomas remain valid");

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");
const serverSource = readFileSync(path.join(repoRoot, "server.js"), "utf8");
const classifyDiploma = vm.runInNewContext("(" + serverSource.slice(serverSource.indexOf("function isCourseDiplomaEmail("), serverSource.indexOf("function hasSuccessfulSmtpDelivery(")) + ")");
assert.equal(classifyDiploma({ kind: "course_diploma" }), true);
assert.equal(classifyDiploma({ courseId: "qa", memberId: "pupil", subject: "Diploma emitido - QA" }), true);
assert.equal(classifyDiploma({ courseId: "qa", memberId: "pupil", subject: "Valoracion final pendiente - QA" }), false);
assert.equal(classifyDiploma({ kind: "course_feedback_reminder", courseId: "qa", memberId: "pupil" }), false);
const appSource = readFileSync(path.join(repoRoot, "public/app.js"), "utf8");
const academicActionSource = appSource.slice(appSource.indexOf("function getAcademicAdvancedChanges("), appSource.indexOf("function renderOperations("));
for (const fails of [false, true]) {
  let requests = 0;
  const academic = { attendance: { pupil: 75 }, evaluations: { pupil: "Apto" }, diplomaReady: [] };
  const courseRef = { id: "qa", attendance: { pupil: 75 }, resources: ["preserved"] };
  const context = vm.createContext({
    state: { courses: [courseRef], activityLog: [] }, session: { role: "admin", accountId: "admin" },
    academicBusy: false, academicNeedsRefresh: new Set(),
    academicRoster: { accountId: "admin", course: { id: "qa" }, teaching: { version: "retained", resources: [] } }, syncStatus: "",
    canManageCourseAcademic: () => true, render() {}, showToast() {},
    fetch: async (url, options) => {
      requests++;
      assert.equal(url, "/api/courses/qa/members/pupil/academic?view=roster");
      assert.deepEqual(JSON.parse(options.body), { evaluation: "Apto" });
      if (fails) throw new Error("Conexión perdida tras la solicitud");
      return { ok: true };
    },
    readJsonResponse: async () => ({ ok: true, course: { id: "qa" }, academic, students: [],
      activity: { id: "confirmed-academic" } }),
    refreshState: async () => { throw new Error("A scoped save must not reload the whole state"); }
  });
  vm.runInContext(academicActionSource, context);
  assert.equal(await context.invokeCourseAcademicAction("qa", "pupil", { evaluation: "Apto" }), !fails);
  assert.equal(context.academicBusy, false);
  assert.equal(context.academicRoster.teaching.version, "retained");
  assert.equal(context.state.courses[0].attendance.pupil, 75);
  assert.deepEqual(context.state.courses[0].resources, ["preserved"]);
  assert.equal(context.academicNeedsRefresh.has("qa"), fails);
  if (fails) {
    await context.invokeCourseAcademicAction("qa", "pupil", { evaluation: "Apto" });
    assert.equal(requests, 1, "An uncertain result is not resubmitted before a scoped reload");
  } else {
    assert.equal(context.state.courses[0].evaluations.pupil, "Apto");
    assert.equal(context.state.activityLog[0].id, "confirmed-academic");
    assert.equal(requests, 1, "An academic save makes one request");
  }
}
const bundledDefaultStatePath = path.join(repoRoot, "data", "default-state.json");
const nodeModulesCandidates = [
  path.join(repoRoot, "node_modules"),
  path.join(path.dirname(repoRoot), "Isocrona Zero", "node_modules")
];
const nodeModulesPath = nodeModulesCandidates.find((candidate) => existsSync(candidate)) || "";
const tempRoot = mkdtempSync(path.join(os.tmpdir(), "iz-course-academic-check-"));
const tempDataDir = path.join(tempRoot, "data");
const tempDefaultStatePath = path.join(tempRoot, "default-state.json");
const serverOut = [];
const serverErr = [];
const passwords = {
  admin: `Admin-${randomUUID()}`,
  member: `Member-${randomUUID()}`
};

function buildSeedState() {
  const seed = JSON.parse(readFileSync(bundledDefaultStatePath, "utf8"));
  seed.accounts = (seed.accounts || []).map((account) => ({
    ...account,
    password: account.id === "account-1" ? passwords.admin : passwords.member,
    passwordHash: ""
  }));
  seed.settings.automation.autoRunOnSave = false;

  seed.members = (seed.members || []).map((member) =>
    ["member-1", "member-2", "member-3"].includes(member.id)
      ? { ...member, dni: member.dni || "12345678A" }
      : member
  );

  const course = seed.courses.find((item) => item.id === "course-1");
  course.title = "Curso academico protegido";
  course.enrolledIds = ["member-1", "member-2", "member-4"];
  course.waitingIds = ["member-3"];
  course.attendance = { "member-1": 100, "member-2": 50, "member-4": 0 };
  course.evaluations = { "member-1": "Apto", "member-2": "Pendiente", "member-4": "Pendiente" };
  course.diplomaReady = ["member-1"];
  course.feedbackEnabled = false;
  course.feedbackRequiredForDiploma = false;
  course.modules = [
    {
      id: "module-published",
      title: "Modulo publicado",
      lessons: [
        {
          id: "lesson-published",
          title: "Leccion publicada",
          publicationStatus: "published",
          blocks: [
            { id: "block-required", title: "Bloque obligatorio", required: true },
            { id: "block-optional", title: "Bloque opcional", required: false }
          ]
        },
        {
          id: "lesson-draft",
          title: "Leccion borrador",
          publicationStatus: "draft",
          blocks: [{ id: "block-draft", title: "Bloque borrador", required: true }]
        }
      ]
    }
  ];
  course.contentProgress = {
    "member-2": {
      lessonIds: [],
      blockIds: [],
      quizAnswers: { "block-required": { 0: "Respuesta conservada" } },
      updatedAt: ""
    }
  };

  const untouchedCourse = seed.courses.find((item) => item.id === "course-2");
  untouchedCourse.summary = "course-two-must-stay-untouched";
  untouchedCourse.enrolledIds = ["member-3"];
  untouchedCourse.waitingIds = [];
  untouchedCourse.attendance = { "member-3": 100 };
  untouchedCourse.evaluations = { "member-3": "Apto" };
  untouchedCourse.modules = [];
  untouchedCourse.contentProgress = {};
  untouchedCourse.feedbackEnabled = false;
  untouchedCourse.feedbackRequiredForDiploma = false;
  untouchedCourse.diplomaReady = [];
  seed.testZoneQuestions = [
    { id: "shared-q1", prompt: "Pregunta común uno", options: ["A", "B", "C", "D"], correctIndex: 1, explanation: "Explicación uno", category: "Incendios", difficulty: "facil" },
    { id: "shared-q2", prompt: "Pregunta común dos", options: ["A", "B", "C", "D"], correctIndex: 2, explanation: "Explicación dos", category: "Rescate", difficulty: "media" },
    { id: "shared-inactive", prompt: "Retirada", options: ["A", "B"], correctIndex: 0, active: false }
  ];
  seed.testZoneResults = [];
  const associate = seed.associates[0];
  associate.annualAmount = 0;
  seed.members.find((item) => item.id === "member-1").associateId = associate.id;
  seed.courses.push({ ...untouchedCourse, id: "course-optional", title: "Practico sin contenido online", courseClass: "practico",
    sessions: [{ id: "session-practical", title: "Practica presencial", duration: 3 }], modules: [], resources: [],
    enrolledIds: ["member-1"], attendance: {}, evaluations: {}, diplomaReady: [] });
  const legacy = { ...untouchedCourse, id: "course-legacy-sessions", sessions: [{ title: "Sesion antigua", duration: 1 }] };
  delete legacy.modules;
  seed.courses.push(legacy);
  for (const id of ["assigned", "unassigned", "assigned-member"]) {
    seed.associates.push({ ...seed.associates[0], id: "associate-" + id, firstName: id, lastName: "Instructor QA",
      email: id + "@example.test", instructorEnabled: false, linkedMemberId: "member-" + id, annualAmount: 0 });
    seed.members.push({ ...seed.members[0], id: "member-" + id, name: id + " Instructor QA", email: id + "@example.test", associateId: "associate-" + id });
    seed.accounts.push({ id: "account-" + id, name: id + " Instructor QA", email: id + "@example.test",
      role: id === "assigned-member" ? "member" : "instructor", memberId: "member-" + id, associateId: "associate-" + id, password: passwords.member, passwordHash: "", status: "Activo" });
  }
  seed.courses.push({ ...untouchedCourse, id: "course-attendance", title: "Jornada QA presencial", modules: [], resources: [],
    instructorAssociateIds: ["associate-assigned", "associate-assigned-member"], enrolledIds: ["member-1", "member-2"], waitingIds: ["member-3"],
    attendance: {}, evaluations: {}, diplomaReady: [], contentProgress: {} });
  seed.campusGroups = [
    { id: "teacher-group", title: "Grupo docente QA", allowedAssociateIds: ["associate-assigned-member"],
      modules: [{ id: "qa-module", title: "Documentos", documents: [], practiceSheets: [], videos: [], links: [] }] },
    { id: "foreign-group", title: "Grupo ajeno QA", allowedAssociateIds: ["associate-unassigned"],
      modules: [{ id: "qa-module", title: "Documentos", documents: [], practiceSheets: [], videos: [], links: [] }] }
  ];
  return seed;
}

async function getAvailablePort() {
  return await new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.unref();
    probe.on("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const address = probe.address();
      const port = typeof address === "object" && address ? address.port : 0;
      probe.close((error) => (error ? reject(error) : resolve(port)));
    });
  });
}

function startServer(port, baseUrl) {
  const child = spawn(process.execPath, ["server.js"], {
    cwd: repoRoot,
    env: {
      ...process.env,
      ...Object.fromEntries(Object.keys(process.env).filter(key => key.startsWith("SMTP_")).map(key => [key, ""])),
      ...(nodeModulesPath ? { NODE_PATH: nodeModulesPath } : {}),
      NODE_ENV: "test",
      HOST: "127.0.0.1",
      DATABASE_URL: "",
      IZ_BOOTSTRAP_ADMIN_EMAIL: "",
      IZ_BOOTSTRAP_ADMIN_PASSWORD: "",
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
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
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

async function waitForServer(baseUrl) {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    try {
      const response = await fetch(new URL("/healthz", baseUrl));
      if (response.ok) return;
    } catch {}
    await delay(250);
  }
  throw new Error(`Servidor no disponible.\nSTDOUT:\n${serverOut.join("")}\nSTDERR:\n${serverErr.join("")}`);
}

function createClient(baseUrl) {
  const cookies = new Map();
  return {
    async slowStateSave(body, whileReading) {
      const serialized = JSON.stringify(body);
      const req = http.request(new URL("/api/state", baseUrl), { method: "POST", headers: {
        "Content-Type": "application/json", "Content-Length": Buffer.byteLength(serialized),
        Cookie: Array.from(cookies.entries()).map(([name, value]) => `${name}=${value}`).join("; ")
      } });
      const response = new Promise((resolve, reject) => {
        req.on("error", reject);
        req.on("response", res => {
          let text = "";
          res.on("data", chunk => { text += chunk; });
          res.on("end", () => resolve({ status: res.statusCode, body: JSON.parse(text) }));
          res.on("error", reject);
        });
      });
      req.write(serialized.slice(0, 1));
      await delay(150);
      try { await whileReading(); } finally { req.end(serialized.slice(1)); }
      return response;
    },
    async request(method, requestPath, body, allowFailure = false, raw = false) {
      const headers = { Accept: "application/json" };
      const cookieHeader = Array.from(cookies.entries()).map(([name, value]) => `${name}=${value}`).join("; ");
      if (cookieHeader) headers.Cookie = cookieHeader;
      let requestBody;
      if (body !== undefined) {
        headers["Content-Type"] = "application/json";
        requestBody = JSON.stringify(body);
      }
      const response = await fetch(new URL(requestPath, baseUrl), { method, headers, body: requestBody });
      const setCookie = response.headers.get("set-cookie");
      if (setCookie) {
        const [cookiePair] = setCookie.split(";");
        const separator = cookiePair.indexOf("=");
        cookies.set(cookiePair.slice(0, separator), cookiePair.slice(separator + 1));
      }
      const text = await response.text();
      const parsedBody = raw ? text : text ? JSON.parse(text) : null;
      if (!response.ok && !allowFailure) {
        throw new Error(`${method} ${requestPath} -> ${response.status}: ${parsedBody?.error || text}`);
      }
      return { status: response.status, body: parsedBody };
    }
  };
}

async function login(client, email, password) {
  const response = await client.request("POST", "/api/login", { email, password });
  assert.equal(response.body?.ok, true);
}

function findCourse(state, courseId) {
  return (state.courses || []).find((course) => course.id === courseId);
}

async function checkInstructorAcademic(admin, member, anonymous, baseUrl) {
  const memberTeacher = createClient(baseUrl);
  await login(memberTeacher, "assigned-member@example.test", passwords.member);
  assert.equal((await memberTeacher.request("GET", "/api/courses/course-attendance/academic")).status, 200,
    "Assignment grants academic access without changing the member role");
  assert.equal((await memberTeacher.request("GET", "/api/courses/course-2/academic", undefined, true)).status, 403);
  assert.equal((await memberTeacher.request("PATCH", "/api/courses/course-attendance", { title: "forbidden" }, true)).status, 403);
  const teachingPath = "/api/courses/course-attendance/teaching";
  const initialTeaching = (await memberTeacher.request("GET", teachingPath)).body;
  for (const client of [member, anonymous]) {
    assert.equal((await client.request("GET", teachingPath, undefined, true)).status, client === member ? 403 : 401);
  }
  assert.equal((await memberTeacher.request("GET", "/api/courses/course-2/teaching", undefined, true)).status, 403);
  const oversizedAttachment = { name: "oversize.txt", contentBase64: Buffer.alloc(25_000_001, 65).toString("base64") };
  const oversizedCourse = await memberTeacher.request("PATCH", teachingPath, {
    action: "resource", version: initialTeaching.version, title: "Demasiado grande", attachment: oversizedAttachment
  }, true);
  assert.equal(oversizedCourse.status, 400);
  assert.match(oversizedCourse.body.error, /25 MB/);
  const oversizedContribution = await memberTeacher.request("POST", "/api/campus-groups/teacher-group/documents", {
    moduleId: "qa-module", title: "Demasiado grande", attachment: oversizedAttachment
  }, true);
  assert.equal(oversizedContribution.status, 400);
  assert.match(oversizedContribution.body.error, /25 MB/);
  const uploaded = (await memberTeacher.request("PATCH", teachingPath, { action: "resource", version: initialTeaching.version,
    title: "Documento ficticio", attachment: { name: "qa.txt", contentBase64: Buffer.from("Synthetic teaching file").toString("base64") } })).body;
  assert.equal(uploaded.resources.length, initialTeaching.resources.length + 1);
  assert.ok(!JSON.stringify(uploaded).includes("contentBase64"));
  assert.equal((await memberTeacher.request("PATCH", teachingPath, { action: "resource", version: initialTeaching.version, title: "stale" }, true)).status, 409);
  const published = (await memberTeacher.request("PATCH", teachingPath, { action: "test", version: uploaded.version,
    questionIds: ["shared-q1"], published: true })).body;
  assert.equal(published.published, true);
  const uploadedId = uploaded.resources.at(-1).id;
  const edited = (await memberTeacher.request("PATCH", teachingPath, { action: "resource", version: published.version,
    id: uploadedId, title: "Documento editado", description: "QA" })).body;
  assert.equal(edited.resources.at(-1).label, "Documento editado");
  const secondUpload = (await memberTeacher.request("PATCH", teachingPath, { action: "resource", version: edited.version,
    title: "Segundo documento", attachment: { name: "qa2.txt", contentBase64: Buffer.from("Second file").toString("base64") } })).body;
  assert.equal(secondUpload.resources.length, uploaded.resources.length + 1);
  const stateAfterUpload = (await admin.request("GET", "/api/state")).body;
  assert.equal(findCourse(stateAfterUpload, "course-attendance").resources.find(item => item.id === uploadedId).attachment, undefined);
  assert.equal((await memberTeacher.request("GET", `${teachingPath}/resources/${uploadedId}`, undefined, false, true)).body, "Synthetic teaching file");
  assert.ok(!JSON.stringify((await memberTeacher.request("GET", "/api/state")).body).includes(Buffer.from("Synthetic teaching file").toString("base64")));
  const slowTeachingSave = await admin.slowStateSave(stateAfterUpload, async () => {
    await memberTeacher.request("PATCH", teachingPath, { action: "resource", version: secondUpload.version,
      id: uploadedId, title: "Concurrent teacher edit" });
  });
  assert.equal(slowTeachingSave.status, 200);
  assert.equal((await memberTeacher.request("GET", teachingPath)).body.resources.find(item => item.id === uploadedId).label,
    "Concurrent teacher edit", "A stale administrative state save must preserve the teacher's edit");
  assert.equal((await memberTeacher.request("GET", `${teachingPath}/resources/${uploadedId}`, undefined, false, true)).body, "Synthetic teaching file");
  const contribution = { moduleId: "qa-module", title: "Aportacion QA", attachment: {
    name: "group.txt", contentBase64: Buffer.from("Group synthetic file").toString("base64") } };
  assert.equal((await memberTeacher.request("POST", "/api/campus-groups/teacher-group/documents", contribution)).status, 201);
  const wrongFormat = { ...contribution, attachment: { ...contribution.attachment, name: "qa.svg" } };
  assert.match((await memberTeacher.request("POST", "/api/campus-groups/teacher-group/documents", wrongFormat, true)).body.error, /Formato no permitido/);
  const badBase64 = { ...contribution, attachment: { ...contribution.attachment, contentBase64: "a===" } };
  assert.equal((await memberTeacher.request("POST", "/api/campus-groups/teacher-group/documents", badBase64, true)).status, 400);

  assert.equal((await memberTeacher.request("POST", "/api/campus-groups/foreign-group/documents", contribution, true)).status, 403);
  assert.equal((await member.request("POST", "/api/campus-groups/teacher-group/documents", contribution, true)).status, 403);
  const firstEditor = findCourse((await admin.request("GET", "/api/state")).body, "course-attendance");
  const removed = await admin.request("PATCH", "/api/courses/course-attendance", {
    resources: firstEditor.resources.filter(item => item.id !== uploadedId), teachingRevision: firstEditor.teachingRevision
  });
  assert.equal(removed.body.course.teachingRevision, firstEditor.teachingRevision + 1);
  assert.equal((await admin.request("PATCH", "/api/courses/course-attendance", {
    resources: firstEditor.resources, teachingRevision: firstEditor.teachingRevision
  }, true)).status, 409, "A second admin editor cannot resurrect a deleted document");
  assert.equal((await memberTeacher.request("GET", `${teachingPath}/resources/${uploadedId}`, undefined, true)).status, 404);
  const firstWholeEditor = (await admin.request("GET", "/api/state")).body;
  const staleWholeEditor = structuredClone(firstWholeEditor);
  findCourse(firstWholeEditor, "course-attendance").sharedTestPublished = false;
  await admin.request("POST", "/api/state", firstWholeEditor);
  await admin.request("POST", "/api/state", staleWholeEditor);
  const preservedWholeEdit = findCourse((await admin.request("GET", "/api/state")).body, "course-attendance");
  assert.equal(preservedWholeEdit.sharedTestPublished, false);
  assert.ok(preservedWholeEdit.teachingRevision > removed.body.course.teachingRevision);
  const internalId = secondUpload.resources.at(-1).id;
  assert.equal((await member.request("GET", `${teachingPath}/resources/${internalId}`, undefined, false, true)).body, "Second file");
  await admin.request("PATCH", "/api/courses/course-attendance", {
    teachingRevision: preservedWholeEdit.teachingRevision,
    resources: preservedWholeEdit.resources.map(resource => resource.id === internalId ? { ...resource, visibility: "interno" } : resource)
  });
  assert.equal((await member.request("GET", `${teachingPath}/resources/${internalId}`, undefined, true)).status, 404,
    "An enrolled learner cannot download internal teaching documents");
  assert.ok(!findCourse((await member.request("GET", "/api/state")).body, "course-attendance").resources.some(resource => resource.id === internalId));
  assert.equal((await memberTeacher.request("GET", `${teachingPath}/resources/${internalId}`, undefined, false, true)).body, "Second file");
  await admin.request("PATCH", "/api/courses/course-attendance", { instructorAssociateIds: ["associate-assigned"] });
  assert.equal((await memberTeacher.request("GET", teachingPath, undefined, true)).status, 403, "Revocation applies in the same session");
  assert.equal((await memberTeacher.request("GET", "/api/courses/course-attendance/academic", undefined, true)).status, 403);
  assert.equal((await memberTeacher.request("POST", "/api/campus-groups/teacher-group/documents", contribution, true)).status, 403);
  const assigned = createClient(baseUrl), unassigned = createClient(baseUrl);
  await login(assigned, "assigned@example.test", passwords.member);
  await login(unassigned, "unassigned@example.test", passwords.member);
  const path = "/api/courses/course-attendance";
  const operations = [["GET","/academic"],["PATCH","/academic"],["PATCH","/members/member-1/academic"],
    ["POST","/members/member-1/close"],["POST","/close"]];
  const changes = { attendance: 100, evaluation: "Apto" };
  for (const [method,suffix] of operations) {
    const body = method === "PATCH" ? changes : undefined;
    assert.equal((await anonymous.request(method,path+suffix,body,true)).status,401);
    for (const client of [unassigned,member]) assert.equal((await client.request(method,path+suffix,body,true)).status,403);
    assert.equal((await assigned.request(method,"/api/courses/course-2"+suffix,body,true)).status,403);
  }
  const before = (await admin.request("GET","/api/state")).body;
  const roster = (await assigned.request("GET",path+"/academic")).body;
  assert.deepEqual(roster.students.map(s=>s.id),["member-1","member-2"]);
  assert.equal(roster.waitingCount,1);
  for(const student of roster.students) assert.deepEqual(Object.keys(student).sort(),
    ["id","name","associateNumber","attendance","evaluation","diplomaReady","blockers"].sort());
  assert.deepEqual(Object.keys(roster.course).sort(),["id","title"]);
  for(const [method,suffix] of [["PATCH","/academic"],["POST","/close"]]) {
    assert.equal((await assigned.request(method,path+"/members/member-3"+suffix,changes,true)).status,400);
    assert.equal((await assigned.request(method,path+"/members/member-4"+suffix,changes,true)).status,400);
  }
  // No privilege widening through general editing, admin diplomas or state.
  assert.equal((await assigned.request("PATCH",path,{title:"tampered"},true)).status,403);
  assert.equal((await assigned.request("POST",path+"/diplomas/generate",undefined,true)).status,403);
  assert.equal((await assigned.request("PATCH","/api/associates/associate-assigned",{firstName:"tampered"},true)).status,403);
  const scoped = (await assigned.request("GET","/api/state")).body;
  assert.ok(scoped.members.every(m=>m.id==="member-assigned"));
  scoped.settings.associationName = "tampered";
  scoped.courses.find(c=>c.id==="course-attendance").attendance = {"member-1":100};
  await assigned.request("POST","/api/state",scoped);
  const protectedState = (await admin.request("GET","/api/state")).body;
  const otherCourse = structuredClone(findCourse(protectedState,"course-2"));
  assert.equal(protectedState.settings.associationName,before.settings.associationName);
  assert.equal(findCourse(protectedState,"course-attendance").attendance["member-1"],undefined);

  const slowSave = await admin.slowStateSave(protectedState, async () => {
    await assigned.request("PATCH",path+"/members/member-1/academic",changes);
    await assigned.request("POST",path+"/members/member-1/close");
  });
  assert.equal(slowSave.status, 200);
  const afterSlowSave = findCourse((await admin.request("GET","/api/state")).body,"course-attendance");
  assert.equal(afterSlowSave.attendance["member-1"], 100, "Slow reconstructed state must preserve a concurrent instructor correction");
  assert.equal(afterSlowSave.evaluations["member-1"], "Apto");
  assert.ok(afterSlowSave.diplomaReady.includes("member-1"), "Slow state save must preserve concurrent closure");

  // Concurrent academic requests read latest state after IO; neither student's change is lost.
  await Promise.all([
    assigned.request("PATCH",path+"/members/member-1/academic",changes),
    assigned.request("PATCH",path+"/members/member-2/academic",{attendance:0,evaluation:"No apto"})
  ]);
  const marked = (await assigned.request("GET",path+"/academic")).body.students;
  assert.equal(marked[0].attendance,100); assert.equal(marked[0].evaluation,"Apto");
  assert.equal(marked[1].attendance,0); assert.equal(marked[1].evaluation,"No apto");
  assert.equal((await assigned.request("POST",path+"/members/member-2/close",undefined,true)).status,400);
  await assigned.request("POST",path+"/members/member-1/close");
  const firstClosed = (await admin.request("GET","/api/state")).body;
  await Promise.all([assigned.request("POST",path+"/members/member-1/close"),assigned.request("POST",path+"/members/member-1/close")]);
  await assigned.request("PATCH",path+"/members/member-1/academic",changes);
  await assigned.request("PATCH",path+"/members/member-2/academic",{attendance:0,evaluation:"No apto"});
  const repeated = (await admin.request("GET","/api/state")).body;
  assert.deepEqual(repeated.emailOutbox,firstClosed.emailOutbox);
  assert.deepEqual(repeated.activityLog,firstClosed.activityLog);
  assert.deepEqual(findCourse(repeated,"course-attendance").diplomaReady,["member-1"]);
  const closed = await assigned.request("POST",path+"/close");
  assert.ok(closed.body.blocked.some(b=>b.memberId==="member-2"));
  assert.equal(closed.body.students[1].evaluation,"No apto");
  assert.equal(closed.body.students[1].diplomaReady,false);
  // Bulk and historical instructor assignment work without instructorEnabled.
  await assigned.request("PATCH",path+"/academic",changes);
  await assigned.request("POST",path+"/close");
  const all = (await admin.request("GET","/api/state")).body;
  assert.deepEqual(findCourse(all,"course-attendance").diplomaReady,["member-1","member-2"]);
  assert.equal(findCourse(all,"course-attendance").attendance["member-3"],undefined);
  assert.equal(findCourse(all,"course-attendance").evaluations["member-3"],undefined);
  assert.deepEqual(findCourse(all,"course-2"),otherCourse);
  assert.deepEqual(all.emailOutbox,before.emailOutbox);
  // Issued diplomas are not revoked by a later correction.
  await admin.request("PATCH",path+"/members/member-1/academic",{attendance:0,evaluation:"No apto"});
  assert.equal((await admin.request("POST",path+"/members/member-1/close",undefined,true)).status,400);
  assert.ok(findCourse((await admin.request("GET","/api/state")).body,"course-attendance").diplomaReady.includes("member-1"));

  // Run the scoped UI action against the server, then save local state without any global refresh.
  const browserState = (await admin.request("GET", "/api/state")).body;
  const oldLogIds = new Set(browserState.activityLog.map(item => item.id));
  let mutations = 0;
  const browser = vm.createContext({
    state: browserState, session: { role: "admin", accountId: "account-1" }, academicBusy: false,
    academicNeedsRefresh: new Set(), academicRoster: null, syncStatus: "", canManageCourseAcademic: () => true,
    render() {}, showToast() {}, applySessionToState() {},
    fetch: async (url, options) => {
      mutations++;
      const result = await admin.request(options.method, url, JSON.parse(options.body));
      return { ok: true, payload: result.body };
    },
    readJsonResponse: async response => response.payload,
    refreshState: async () => { throw new Error("The confirmed save must not refresh global state"); }
  });
  vm.runInContext(academicActionSource, browser);
  await browser.invokeCourseAcademicAction("course-attendance", "member-1", { attendance: 75, evaluation: "Pendiente" });
  const confirmed = (await admin.request("GET", "/api/state")).body;
  const newEntries = confirmed.activityLog.filter(item => !oldLogIds.has(item.id));
  assert.equal(newEntries.length, 1);
  await admin.request("POST", "/api/state", browser.state);
  await admin.request("POST", "/api/state", browser.state);
  const saved = (await admin.request("GET", "/api/state")).body;
  assert.equal(saved.activityLog.filter(item => item.id === newEntries[0].id).length, 1, "Confirmed academic activity survives later state saves exactly once");
  assert.equal(findCourse(saved, "course-attendance").attendance["member-1"], 75);
  assert.equal(mutations, 1);

  // The admin opened an ordinary form first. A different authenticated session saves grades
  // before the admin sends the old full snapshot, not merely while its HTTP body is in flight.
  const staleAdminForm = (await admin.request("GET", "/api/state")).body;
  assert.equal(findCourse(staleAdminForm, "course-attendance").attendance["member-1"], 75);
  const instructorCorrection = await assigned.request("PATCH", path + "/members/member-1/academic", { attendance: 87, evaluation: "Apto" });
  assert.equal(instructorCorrection.body.students.find(student => student.id === "member-1").attendance, 87);
  staleAdminForm.members.find(item => item.id === "member-1").role = "Formación QA actualizada";
  await admin.request("POST", "/api/state", staleAdminForm);
  const afterUnrelatedSave = (await admin.request("GET", "/api/state")).body;
  assert.equal(afterUnrelatedSave.members.find(item => item.id === "member-1").role, "Formación QA actualizada");
  const protectedCourse = findCourse(afterUnrelatedSave, "course-attendance");
  assert.equal(protectedCourse.attendance["member-1"], 87, "An old admin form cannot overwrite confirmed attendance");
  assert.equal(protectedCourse.evaluations["member-1"], "Apto", "An old admin form cannot overwrite confirmed evaluation");
  assert.ok(protectedCourse.diplomaReady.includes("member-1"), "A previously issued diploma remains valid");
}


async function checkLegacyAcademicImportCompatibility(admin) {
  const snapshot = (await admin.request("GET", "/api/state")).body;
  snapshot.settings.automation = { autoRunOnSave: false, autoSendDiplomas: false,
    autoSendFeedbackReminders: false, autoGenerateDiplomas: false };
  const id = "course-legacy-import-qa";
  const memberToDelete = "member-legacy-deletion-qa";
  snapshot.members.push({ id: memberToDelete, name: "Persona sintética que se elimina", email: "legacy-delete@example.test" });
  snapshot.courses.push({
    id, title: "Curso antiguo QA", courseClass: "practico", type: "Prácticas", status: "Cierre pendiente",
    startDate: "2020-03-01", endDate: "2020-03-01", hours: 6, capacity: 10,
    enrolledIds: ["member-1", memberToDelete], waitingIds: [], attendance: { "member-1": 80, [memberToDelete]: 58 },
    evaluations: { "member-1": "Apto", [memberToDelete]: "No apto" }, diplomaReady: []
  });
  const created = (await admin.request("POST", "/api/state", snapshot)).body.state;
  assert.equal(findCourse(created, id).attendance["member-1"], 80, "Imports of entirely new courses keep their initial records");

  const csv = [
    "title;courseClass;type;status;startDate;endDate;hours;capacity;summary",
    "Curso antiguo QA;practico;Prácticas;Cierre pendiente;2020-03-01;2020-03-01;7;10;Ficha importada por CSV"
  ].join("\n");
  const imported = await admin.request("POST", "/api/import/csv", { kind: "courses", csv });
  assert.equal(imported.body.result.updated, 1, "The manager may still import a course update");
  const deleteForm = (await admin.request("GET", "/api/state")).body;
  assert.equal(findCourse(deleteForm, id).summary, "Ficha importada por CSV");
  assert.equal(findCourse(deleteForm, id).attendance["member-1"], 80);
  assert.equal(findCourse(deleteForm, id).evaluations[memberToDelete], "No apto");

  deleteForm.members = deleteForm.members.filter(member => member.id !== memberToDelete);
  const deletingCourse = findCourse(deleteForm, id);
  deletingCourse.enrolledIds = deletingCourse.enrolledIds.filter(memberId => memberId !== memberToDelete);
  delete deletingCourse.attendance[memberToDelete];
  delete deletingCourse.evaluations[memberToDelete];
  const deleted = (await admin.request("POST", "/api/state", deleteForm)).body.state;
  const afterDeletion = findCourse(deleted, id);
  assert.equal(afterDeletion.attendance[memberToDelete], undefined, "Deliberately removing a person's record cleans up their grade");
  assert.equal(afterDeletion.evaluations[memberToDelete], undefined);
  assert.equal(afterDeletion.attendance["member-1"], 80);

  const backup = (await admin.request("GET", "/api/storage/export-state")).body;
  findCourse(backup, id).attendance["member-1"] = 91;
  const restored = await admin.request("POST", "/api/storage/import-state", { snapshotFile: {
    name: "academic-restore-qa.json", type: "application/json",
    contentBase64: Buffer.from(JSON.stringify(backup)).toString("base64")
  } });
  assert.equal(restored.status, 200);
  const afterRestore = (await admin.request("GET", "/api/state")).body;
  assert.equal(findCourse(afterRestore, id).attendance["member-1"], 91, "The authorized backup restore can replace grades");
}

async function checkAcademicDeliveryRace(admin, baseUrl) {
  let release, reachedData, reachedMessage, messages = 0, holdAcknowledgement = false, pauseNegotiation = true;
  let dataReceived = new Promise(resolve => { reachedData = resolve; });
  const messageReceived = new Promise(resolve => { reachedMessage = resolve; });
  const smtp = net.createServer(socket => {
    socket.setEncoding("utf8"); socket.write("220 localhost QA\r\n");
    let buffer = "", data = false;
    socket.on("data", chunk => {
      buffer += chunk;
      while (buffer.includes("\r\n")) {
        const end = buffer.indexOf("\r\n"), line = buffer.slice(0, end); buffer = buffer.slice(end + 2);
        if (data) {
          if (line === ".") {
            data = false; messages++;
            if (holdAcknowledgement) { release = () => socket.write("250 queued\r\n"); reachedMessage(); }
            else socket.write("250 queued\r\n");
          }
          continue;
        }
        if (line.startsWith("EHLO")) socket.write("250 localhost\r\n");
        else if (line === "DATA") {
          data = true;
          if (pauseNegotiation) { release = () => socket.write("354 send data\r\n"); reachedData(); }
          else socket.write("354 send data\r\n");
        }
        else if (line === "QUIT") socket.end("221 bye\r\n");
        else socket.write("250 OK\r\n");
      }
    });
  });
  await new Promise(resolve => smtp.listen(0, "127.0.0.1", resolve));
  let pending;
  try {
    const state = (await admin.request("GET", "/api/state")).body;
    const course = findCourse(state, "course-attendance");
    state.courses = [course]; state.emailOutbox = [];
    Object.assign(course, { id: "course-delivery-race", status: "Cerrado", startDate: "2020-01-01", endDate: "2020-01-02", enrolledIds: ["member-1"],
      waitingIds: [], attendance: { "member-1": 100 }, evaluations: { "member-1": "Apto" }, diplomaReady: [] });
    state.settings.smtp = { host: "127.0.0.1", port: smtp.address().port, secure: false, startTls: false,
      username: "", password: "", fromEmail: "qa@example.test" };
    state.settings.automation = { autoRunOnSave: false, autoGenerateDiplomas: true, autoSendDiplomas: true,
      autoPromoteWaitlist: false, autoAdvanceCourseStatus: false, autoSendFeeReminders: false, autoSendFeedbackReminders: false };
    state.settings.agent = { ...(state.settings.agent || {}), enabled: false };
    await admin.request("POST", "/api/state", state);
    pending = admin.request("POST", "/api/automation/run", {});
    await Promise.race([dataReceived, delay(10000, undefined, { ref: false }).then(() => { throw new Error("Local SMTP not reached"); })]);
    const endpoint = "/api/courses/" + course.id + "/members/member-1/academic";
    const correction = await admin.request("PATCH", endpoint, { attendance: 0, evaluation: "No apto" }, true);
    assert.equal(correction.status, 200, "Academic correction remains available during SMTP negotiation");
    release(); release = null; await pending; pending = null;
    const final = (await admin.request("GET", "/api/state")).body;
    assert.equal(findCourse(final, course.id).evaluations["member-1"], "No apto");
    assert.ok(!findCourse(final, course.id).diplomaReady.includes("member-1"), "Ineligible participant has no newly issued diploma");
    assert.equal(messages, 0, "No message bytes are delivered after the concurrent correction");
    assert.equal(final.emailOutbox.filter(item => item.courseId === course.id && item.status === "sent").length, 0);
    assert.match(final.emailOutbox.find(item => item.courseId === course.id).deliveryError, /ya no cumple/);

    // Once bytes have been transmitted while eligible, a later correction cannot revoke that issuance.
    await admin.request("PATCH", endpoint, { attendance: 100, evaluation: "Apto" });
    dataReceived = new Promise(resolve => { reachedData = resolve; });
    holdAcknowledgement = true;
    pending = admin.request("POST", "/api/automation/run", {});
    await Promise.race([dataReceived, delay(10000, undefined, { ref: false }).then(() => { throw new Error("Second SMTP negotiation not reached"); })]);
    release(); release = null;
    await Promise.race([messageReceived, delay(10000, undefined, { ref: false }).then(() => { throw new Error("Eligible message not received"); })]);
    await admin.request("PATCH", endpoint, { attendance: 0, evaluation: "No apto" });
    release(); release = null; await pending; pending = null;
    await admin.request("POST", "/api/automation/run", {});
    const issued = (await admin.request("GET", "/api/state")).body;
    assert.equal(findCourse(issued, course.id).evaluations["member-1"], "No apto");
    assert.ok(findCourse(issued, course.id).diplomaReady.includes("member-1"));
    assert.equal(messages, 1, "Repeated automation must not resend the issued diploma");
    assert.equal(issued.emailOutbox.filter(item => item.courseId === course.id && item.status === "sent").length, 1);

    // Feedback requests are not diploma deliveries: their missing feedback must not block the reminder itself.
    pauseNegotiation = false; holdAcknowledgement = false;
    const feedbackCourse = { ...findCourse(issued, course.id), id: "course-feedback-manual", diplomaReady: [],
      attendance: { "member-1": 100 }, evaluations: { "member-1": "Apto" },
      feedbackEnabled: true, feedbackRequiredForDiploma: true, feedbackResponses: [], feedbackReminderLog: {} };
    issued.courses = [feedbackCourse]; issued.emailOutbox = [];
    await admin.request("POST", "/api/state", issued);
    const reminder = await admin.request("POST", "/api/courses/" + feedbackCourse.id + "/members/member-1/request-feedback-reminder", {});
    assert.equal(reminder.body.status, "sent");
    assert.equal(messages, 2);
    let feedbackState = (await admin.request("GET", "/api/state")).body;
    assert.ok(feedbackState.emailOutbox.every(item => !item.diplomaCommittedAt));
    feedbackState.courses = [{ ...feedbackCourse, id: "course-feedback-auto", feedbackReminderLog: {} }];
    feedbackState.emailOutbox = [];
    feedbackState.settings.automation.autoSendFeedbackReminders = true;
    await admin.request("POST", "/api/state", feedbackState);
    await admin.request("POST", "/api/automation/run", {});
    feedbackState = (await admin.request("GET", "/api/state")).body;
    assert.equal(messages, 3);
    assert.equal(feedbackState.emailOutbox.filter(item => item.status === "sent").length, 1);
    assert.ok(feedbackState.emailOutbox.every(item => !item.diplomaCommittedAt));
  } finally {
    release?.();
    if (pending) await pending;
    await new Promise(resolve => smtp.close(resolve));
  }
}

async function main() {
  mkdirSync(tempDataDir, { recursive: true });
  writeFileSync(tempDefaultStatePath, JSON.stringify(buildSeedState(), null, 2));
  const port = await getAvailablePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  let server = startServer(port, baseUrl);

  try {
    await waitForServer(baseUrl);
    const anonymous = createClient(baseUrl);
    const member = createClient(baseUrl);
    const admin = createClient(baseUrl);
    const memberEndpoint = "/api/courses/course-1/members/member-1/academic";
    const closeMemberEndpoint = "/api/courses/course-1/members/member-2/close";
    const generateMemberDiplomaEndpoint = "/api/courses/course-2/members/member-3/diploma";
    const generateCourseDiplomasEndpoint = "/api/courses/course-1/diplomas/generate";
    const createCourseEndpoint = "/api/courses";
    const updateCourseEndpoint = "/api/courses/course-2";

    const anonymousUpdate = await anonymous.request("PATCH", memberEndpoint, { attendance: 75 }, true);
    assert.equal(anonymousUpdate.status, 401, "Un visitante no puede modificar asistencia");
    const anonymousClose = await anonymous.request("POST", closeMemberEndpoint, undefined, true);
    assert.equal(anonymousClose.status, 401, "Un visitante no puede cerrar el expediente academico");
    const anonymousDiploma = await anonymous.request("POST", generateMemberDiplomaEndpoint, undefined, true);
    assert.equal(anonymousDiploma.status, 401, "Un visitante no puede emitir diplomas");
    const anonymousCourseDiplomas = await anonymous.request("POST", generateCourseDiplomasEndpoint, undefined, true);
    assert.equal(anonymousCourseDiplomas.status, 401, "Un visitante no puede recalcular diplomas");
    const anonymousCourseCreate = await anonymous.request("POST", createCourseEndpoint, { title: "No" }, true);
    assert.equal(anonymousCourseCreate.status, 401, "Un visitante no puede crear cursos");
    const anonymousCourseUpdate = await anonymous.request("PATCH", updateCourseEndpoint, { title: "No" }, true);
    assert.equal(anonymousCourseUpdate.status, 401, "Un visitante no puede editar cursos");

    await login(member, "lucia@isocronazero.org", passwords.member);
    const memberUpdate = await member.request("PATCH", memberEndpoint, { attendance: 75 }, true);
    assert.equal(memberUpdate.status, 403, "Un socio no puede modificar el seguimiento academico");
    const memberClose = await member.request("POST", closeMemberEndpoint, undefined, true);
    assert.equal(memberClose.status, 403, "Un socio no puede cerrar el expediente academico");
    const memberDiploma = await member.request("POST", generateMemberDiplomaEndpoint, undefined, true);
    assert.equal(memberDiploma.status, 403, "Un socio no puede emitir diplomas");
    const memberCourseDiplomas = await member.request("POST", generateCourseDiplomasEndpoint, undefined, true);
    assert.equal(memberCourseDiplomas.status, 403, "Un socio no puede recalcular diplomas");
    const memberCourseCreate = await member.request("POST", createCourseEndpoint, { title: "No" }, true);
    assert.equal(memberCourseCreate.status, 403, "Un socio no puede crear cursos");
    const memberCourseUpdate = await member.request("PATCH", updateCourseEndpoint, { title: "No" }, true);
    assert.equal(memberCourseUpdate.status, 403, "Un socio no puede editar cursos");

    await login(admin, "admin@isocronazero.org", passwords.admin);
    await checkInstructorAcademic(admin, member, anonymous, baseUrl);
    const optionalPath = "/api/courses/course-optional";
    const initialState = (await admin.request("GET", "/api/state")).body;
    assert.deepEqual(findCourse(initialState, "course-optional").modules, []);
    assert.ok(findCourse(initialState, "course-legacy-sessions").modules.length > 0, "Legacy sessions without a modules field still migrate");
    const withDocument = await admin.request("PATCH", optionalPath, {
      resources: [{ id: "doc", label: "Guia practica", url: "https://example.test/guide.pdf", visibleToMembers: true }],
      sharedTestQuestionIds: ["shared-q1"], sharedTestPublished: true
    });
    assert.deepEqual(withDocument.body.course.modules, []);
    assert.equal(withDocument.body.course.resources.length, 1);
    assert.equal((await member.request("GET", optionalPath + "/shared-test")).status, 200, "Test works without modules");
    await admin.request("PATCH", optionalPath, { modules: initialState.courses.find(c => c.id === "course-1").modules });
    const withoutExtras = await admin.request("PATCH", optionalPath, {
      modules: [], resources: [], sharedTestQuestionIds: [], sharedTestPublished: false
    });
    assert.deepEqual(withoutExtras.body.course.modules, []);
    assert.deepEqual(withoutExtras.body.course.resources, []);
    assert.ok(withoutExtras.body.course.sessions.length, "Sessions must not recreate deleted modules");
    assert.equal((await member.request("GET", optionalPath + "/shared-test", undefined, true)).status, 403);
    const noAutomaticDiploma = await admin.request("POST", optionalPath + "/members/member-1/diploma", undefined, true);
    assert.equal(noAutomaticDiploma.status, 400, "Optional content must not bypass attendance and evaluation");
    await admin.request("PATCH", optionalPath + "/members/member-1/academic", { attendance: 100, evaluation: "Apto" });
    const practicalClosed = await admin.request("POST", optionalPath + "/members/member-1/close");
    assert.ok(practicalClosed.body.course.diplomaReady.includes("member-1"), "Manual closure works without modules, documents or tests");
    const sharedEndpoint = "/api/courses/course-1/shared-test";
    assert.equal((await anonymous.request("GET", sharedEndpoint, undefined, true)).status, 401);
    assert.equal((await member.request("GET", sharedEndpoint, undefined, true)).status, 403);
    const linked = await admin.request("PATCH", "/api/courses/course-1", {
      sharedTestQuestionIds: ["shared-q1", "shared-q2", "shared-q1"], sharedTestPublished: false
    });
    assert.deepEqual(linked.body.course.sharedTestQuestionIds, ["shared-q1", "shared-q2"]);
    for (const ids of [["missing"], ["shared-inactive"], "bad", Array(201).fill("shared-q1")]) {
      assert.equal((await admin.request("PATCH", "/api/courses/course-1", { sharedTestQuestionIds: ids }, true)).status, 400);
    }
    const previewTest = (await admin.request("GET", sharedEndpoint)).body;
    const previewResult = await admin.request("POST", sharedEndpoint + "/results", {
      attemptId: randomUUID(), version: previewTest.version, questionIds: ["shared-q1", "shared-q2"], answers: [1, 2]
    });
    assert.equal(previewResult.body.preview, true);
    assert.equal((await admin.request("GET", "/api/state")).body.testZoneResults.length, 0);
    await admin.request("PATCH", "/api/courses/course-1", { sharedTestPublished: true });
    assert.equal((await member.request("GET", "/api/courses/course-2/shared-test", undefined, true)).status, 403);
    const sharedTest = (await member.request("GET", sharedEndpoint)).body;
    assert.equal(sharedTest.preview, false);
    assert.deepEqual(sharedTest.questions.map((q) => q.id), ["shared-q1", "shared-q2"]);
    assert.equal(JSON.stringify(sharedTest).includes("correctIndex"), false);
    assert.equal(JSON.stringify(sharedTest).includes("Explicación uno"), false);
    const attempt = { attemptId: randomUUID(), version: sharedTest.version, questionIds: ["shared-q1", "shared-q2"], answers: [1, 0], score: 999 };
    assert.equal((await member.request("POST", sharedEndpoint + "/results", { ...attempt, questionIds: ["shared-q1"], answers: [1] }, true)).status, 400);
    const result = await member.request("POST", sharedEndpoint + "/results", attempt);
    assert.equal(result.body.result.percentage, 50);
    assert.equal(result.body.result.courseId, "course-1");
    const retry = await member.request("POST", sharedEndpoint + "/results", attempt);
    assert.equal(retry.body.result.id, result.body.result.id);
    assert.equal((await member.request("POST", sharedEndpoint + "/results", { ...attempt, answers: [1, 2] }, true)).status, 409);
    let sharedState = (await admin.request("GET", "/api/state")).body;
    assert.equal(sharedState.testZoneResults.length, 1);
    assert.equal(sharedState.testZoneQuestions.length, 3, "Enlazar preguntas no duplica el banco");
    assert.equal(findCourse(sharedState, "course-1").evaluations["member-1"], "Apto", "La práctica no sustituye la evaluación académica");
    const live = await admin.request("POST", "/api/test-zone/live-sessions", { courseId: "course-1" });
    assert.equal(live.body.session.questionCount, 2);
    await admin.request("POST", `/api/test-zone/live-sessions/${live.body.session.id}/start`, {});
    const liveJoin = await anonymous.request("POST", "/api/test-zone/live/join", { code: live.body.session.code, guestName: "Participante temporal" });
    assert.deepEqual(liveJoin.body.liveSession.questions.map((q) => q.id), ["shared-q1"]);
    assert.equal(liveJoin.body.liveSession.currentQuestionIndex, 0);
    assert.equal(JSON.stringify(liveJoin.body).includes("correctIndex"), false);
    await admin.request("POST", `/api/test-zone/live-sessions/${live.body.session.id}/reveal`, {});
    await admin.request("POST", `/api/test-zone/live-sessions/${live.body.session.id}/next`, {});
    const secondLiveJoin = await anonymous.request("POST", "/api/test-zone/live/join", { code: live.body.session.code, guestName: "Participante temporal" });
    assert.deepEqual(secondLiveJoin.body.liveSession.questions.map((q) => q.id), ["shared-q2"]);
    assert.equal(secondLiveJoin.body.liveSession.currentQuestionIndex, 1);
    await admin.request("POST", `/api/test-zone/live-sessions/${live.body.session.id}/close`, {});
    await admin.request("PATCH", "/api/courses/course-1", { sharedTestQuestionIds: ["shared-q2"] });
    assert.equal((await member.request("POST", sharedEndpoint + "/results", { ...attempt, attemptId: randomUUID() }, true)).status, 409);
    await admin.request("PATCH", "/api/courses/course-1", { sharedTestQuestionIds: ["shared-q1", "shared-q2"] });

    const invalidCourse = await admin.request("POST", createCourseEndpoint, { title: "Curso incompleto" }, true);
    assert.equal(invalidCourse.status, 400, "No debe crear cursos sin los campos obligatorios");

    const createdCourse = await admin.request("POST", createCourseEndpoint, {
      course: {
        id: "course-managed",
        title: "Curso creado por endpoint",
        courseClass: "practico",
        type: "Practica operativa",
        status: "Planificacion",
        startDate: "2026-10-01",
        endDate: "2026-10-02",
        hours: 8,
        capacity: 12,
        modules: [{ id: "managed-module", title: "Modulo inicial", lessons: [] }],
        enrolledIds: ["member-4"],
        diplomaReady: ["member-4"],
        attendance: { "member-4": 100 }
      }
    });
    assert.equal(createdCourse.status, 201);
    assert.equal(createdCourse.body?.course?.id, "course-managed");
    assert.equal(createdCourse.body?.course?.courseClass, "practico");
    assert.deepEqual(createdCourse.body?.course?.enrolledIds, []);
    assert.deepEqual(createdCourse.body?.course?.diplomaReady, []);
    assert.deepEqual(createdCourse.body?.course?.attendance, {});

    for (const [index, title] of [
      "Accidentes de tráfico", "Rescate vertical", "RIT", "Incendios Estructurales",
      "Riesgos Tecnológicos", "Rescate en ríos", "GOM"
    ].entries()) {
      const id = `course-intensive-${index + 1}`;
      const hours = index === 0 ? 0.5 : 6.5;
      const createdIntensive = await admin.request("POST", createCourseEndpoint, {
        course: {
          id, title, courseClass: "practico", type: "Jornada intensiva", status: "Planificacion",
          startDate: "2026-11-15", endDate: "2026-11-15", hours, capacity: 16,
          modality: "Presencial", diplomaTemplate: "Aprovechamiento", accessScope: "members"
        }
      });
      assert.equal(createdIntensive.status, 201, `Debe crear la jornada ${title}`);
      assert.equal(createdIntensive.body.course.startDate, createdIntensive.body.course.endDate);
      const reloaded = (await admin.request("GET", "/api/state")).body.courses.find((course) => course.id === id);
      assert.equal(reloaded?.title, title, `Debe persistir la jornada ${title}`);
      assert.equal(reloaded?.hours, hours);
      const edited = await admin.request("PATCH", `/api/courses/${id}`, { title });
      assert.equal(edited.body.course.title, title, `Debe poder editar la jornada ${title}`);
      assert.equal(edited.body.course.hours, hours, "Editar otro campo no redondea horas");
    }

    assert.equal((await admin.request("POST", createCourseEndpoint, { course: {
      title: "Jornada con plazas fraccionarias", type: "Jornada intensiva", startDate: "2026-11-15",
      endDate: "2026-11-15", hours: 6, capacity: 2.5
    } }, true)).status, 400);
    assert.equal((await admin.request("POST", createCourseEndpoint, { course: {
      title: "Jornada con fechas incoherentes", type: "Jornada intensiva", startDate: "2026-11-16",
      endDate: "2026-11-15", hours: 6, capacity: 10
    } }, true)).status, 400);

    const updatedCourse = await admin.request("PATCH", updateCourseEndpoint, {
      id: "course-hijack",
      title: "Curso editado por endpoint",
      capacity: 9,
      enrolledIds: ["member-4"],
      diplomaReady: ["member-4"],
      attendance: { "member-4": 100 }
    });
    assert.equal(updatedCourse.status, 200);
    assert.equal(updatedCourse.body?.course?.id, "course-2");
    assert.equal(updatedCourse.body?.course?.title, "Curso editado por endpoint");
    assert.equal(updatedCourse.body?.course?.capacity, 9);
    assert.deepEqual(updatedCourse.body?.course?.enrolledIds, ["member-3"]);
    assert.deepEqual(updatedCourse.body?.course?.diplomaReady, []);
    assert.equal(updatedCourse.body?.course?.attendance?.["member-3"], 100);
    assert.equal(updatedCourse.body?.course?.summary, "course-two-must-stay-untouched");

    const blockedDiploma = await admin.request(
      "POST",
      "/api/courses/course-1/members/member-4/diploma",
      undefined,
      true
    );
    assert.equal(blockedDiploma.status, 400);
    assert.ok(blockedDiploma.body?.blockers?.includes("DNI/NIE"), "No debe emitir un diploma sin DNI/NIE");

    const generatedMemberDiploma = await admin.request("POST", generateMemberDiplomaEndpoint);
    assert.equal(generatedMemberDiploma.status, 200);
    assert.equal(generatedMemberDiploma.body?.generated, true);
    assert.ok(generatedMemberDiploma.body?.course?.diplomaReady?.includes("member-3"));

    const invalidAttendance = await admin.request("PATCH", memberEndpoint, { attendance: 101 }, true);
    assert.equal(invalidAttendance.status, 400, "No debe aceptar asistencia superior al 100%");

    const emptyAttendance = await admin.request("PATCH", memberEndpoint, { attendance: "" }, true);
    assert.equal(emptyAttendance.status, 400, "No debe convertir una asistencia vacia en 0%");

    const invalidEvaluation = await admin.request("PATCH", memberEndpoint, { evaluation: "Sobresaliente" }, true);
    assert.equal(invalidEvaluation.status, 400, "No debe aceptar estados de evaluacion desconocidos");

    const emptyUpdate = await admin.request("PATCH", memberEndpoint, { title: "Curso alterado" }, true);
    assert.equal(emptyUpdate.status, 400, "Debe exigir al menos un campo academico");

    const waitingMemberUpdate = await admin.request(
      "PATCH",
      "/api/courses/course-1/members/member-3/academic",
      { attendance: 100 },
      true
    );
    assert.equal(waitingMemberUpdate.status, 400, "No debe modificar a quien solo esta en espera");

    const missingCourse = await admin.request(
      "PATCH",
      "/api/courses/no-existe/members/member-1/academic",
      { attendance: 100 },
      true
    );
    assert.equal(missingCourse.status, 404);

    const degraded = await admin.request("PATCH", memberEndpoint, {
      attendance: 0,
      evaluation: "No apto",
      title: "Curso alterado"
    });
    assert.equal(degraded.status, 200);
    assert.equal(degraded.body?.course?.attendance?.["member-1"], 0);
    assert.equal(degraded.body?.course?.evaluations?.["member-1"], "No apto");
    assert.equal(degraded.body?.course?.title, "Curso academico protegido");
    assert.ok(
      degraded.body?.course?.diplomaReady?.includes("member-1"),
      "Degradar requisitos no debe retirar un diploma ya emitido"
    );

    const attendanceOnly = await admin.request(
      "PATCH",
      "/api/courses/course-1/members/member-2/academic",
      { attendance: 82.5 }
    );
    assert.equal(attendanceOnly.body?.course?.attendance?.["member-2"], 82.5);
    assert.equal(attendanceOnly.body?.course?.evaluations?.["member-2"], "Pendiente");

    const evaluationOnly = await admin.request(
      "PATCH",
      "/api/courses/course-1/members/member-2/academic",
      { evaluation: "Apto" }
    );
    assert.equal(evaluationOnly.body?.course?.attendance?.["member-2"], 82.5);
    assert.equal(evaluationOnly.body?.course?.evaluations?.["member-2"], "Apto");

    const bulkUpdate = await admin.request("PATCH", "/api/courses/course-1/academic", {
      attendance: 100,
      evaluation: "Apto"
    });
    assert.deepEqual(bulkUpdate.body?.updatedMemberIds, ["member-1", "member-2", "member-4"]);
    assert.equal(bulkUpdate.body?.course?.attendance?.["member-1"], 100);
    assert.equal(bulkUpdate.body?.course?.attendance?.["member-2"], 100);
    assert.equal(bulkUpdate.body?.course?.attendance?.["member-3"], undefined);
    assert.equal(bulkUpdate.body?.course?.evaluations?.["member-3"], undefined);
    assert.ok(bulkUpdate.body?.course?.diplomaReady?.includes("member-1"));

    const waitingMemberClose = await admin.request(
      "POST",
      "/api/courses/course-1/members/member-3/close",
      undefined,
      true
    );
    assert.equal(waitingMemberClose.status, 400, "No debe cerrar a quien solo esta en espera");

    const pendingContent = await admin.request("POST", closeMemberEndpoint, undefined, true);
    assert.equal(pendingContent.status, 400);
    assert.ok(pendingContent.body.blockers.includes("contenido"));
    let contentState = (await admin.request("GET", "/api/state")).body;
    assert.deepEqual(findCourse(contentState, "course-1").contentProgress["member-2"].blockIds, []);
    // Simulate content already completed through the existing learner flow, not through /close.
    findCourse(contentState, "course-1").contentProgress["member-2"].lessonIds = ["lesson-published"];
    findCourse(contentState, "course-1").contentProgress["member-2"].blockIds = ["block-required", "block-optional"];
    await admin.request("POST", "/api/state", contentState);
    const closeMember = await admin.request("POST", closeMemberEndpoint);
    assert.equal(closeMember.status, 200);
    assert.deepEqual(closeMember.body?.blockers, []);
    assert.equal(closeMember.body?.course?.attendance?.["member-2"], 100);
    assert.equal(closeMember.body?.course?.evaluations?.["member-2"], "Apto");
    assert.ok(closeMember.body?.course?.contentProgress?.["member-2"]?.lessonIds?.includes("lesson-published"));
    assert.ok(!closeMember.body?.course?.contentProgress?.["member-2"]?.lessonIds?.includes("lesson-draft"));
    assert.ok(closeMember.body?.course?.contentProgress?.["member-2"]?.blockIds?.includes("block-required"));
    assert.ok(closeMember.body?.course?.contentProgress?.["member-2"]?.blockIds?.includes("block-optional"));
    assert.ok(!closeMember.body?.course?.contentProgress?.["member-2"]?.blockIds?.includes("block-draft"));
    assert.equal(
      closeMember.body?.course?.contentProgress?.["member-2"]?.quizAnswers?.["block-required"]?.["0"],
      "Respuesta conservada"
    );
    assert.ok(closeMember.body?.course?.diplomaReady?.includes("member-2"));

    const closeCourse = await admin.request("POST", "/api/courses/course-1/close");
    assert.equal(closeCourse.status, 200);
    assert.deepEqual(closeCourse.body?.updatedMemberIds, ["member-1", "member-2", "member-4"]);
    assert.equal(closeCourse.body?.course?.attendance?.["member-3"], undefined);
    assert.equal(closeCourse.body?.course?.contentProgress?.["member-3"], undefined);
    assert.ok(
      closeCourse.body?.blocked?.some(
        (entry) => entry.memberId === "member-4" && entry.blockers.includes("DNI/NIE")
      ),
      "El cierre no debe saltarse el requisito de DNI/NIE"
    );
    assert.ok(closeCourse.body?.course?.diplomaReady?.includes("member-1"));
    assert.ok(closeCourse.body?.course?.diplomaReady?.includes("member-2"));
    assert.ok(!closeCourse.body?.course?.diplomaReady?.includes("member-4"));

    const generatedCourseDiplomas = await admin.request("POST", generateCourseDiplomasEndpoint);
    assert.equal(generatedCourseDiplomas.status, 200);
    assert.ok(generatedCourseDiplomas.body?.course?.diplomaReady?.includes("member-1"));
    assert.ok(generatedCourseDiplomas.body?.course?.diplomaReady?.includes("member-2"));
    assert.ok(!generatedCourseDiplomas.body?.course?.diplomaReady?.includes("member-4"));

    let state = (await admin.request("GET", "/api/state")).body;
    assert.equal(findCourse(state, "course-1").title, "Curso academico protegido");
    assert.equal(findCourse(state, "course-2").summary, "course-two-must-stay-untouched");
    assert.equal(findCourse(state, "course-2").title, "Curso editado por endpoint");
    assert.ok(findCourse(state, "course-2").diplomaReady.includes("member-3"));
    assert.equal(findCourse(state, "course-managed").title, "Curso creado por endpoint");

    await stopServer(server);
    server = startServer(port, baseUrl);
    await waitForServer(baseUrl);

    const restartedAdmin = createClient(baseUrl);
    await login(restartedAdmin, "admin@isocronazero.org", passwords.admin);
    state = (await restartedAdmin.request("GET", "/api/state")).body;
    const persistedCourse = findCourse(state, "course-1");
    const persistedOptional = findCourse(state, "course-optional");
    assert.deepEqual(persistedOptional.modules, []);
    assert.deepEqual(persistedOptional.resources, []);
    assert.equal(persistedOptional.sharedTestPublished, false);
    assert.ok(persistedOptional.diplomaReady.includes("member-1"));
    assert.deepEqual(persistedCourse.sharedTestQuestionIds, ["shared-q1", "shared-q2"]);
    assert.equal(persistedCourse.sharedTestPublished, true);
    assert.equal(state.testZoneQuestions.length, 3);
    assert.equal(state.testZoneResults.filter((item) => item.courseId === "course-1").length, 1);
    assert.equal(persistedCourse.attendance["member-1"], 100);
    assert.equal(persistedCourse.attendance["member-2"], 100);
    assert.equal(persistedCourse.evaluations["member-1"], "Apto");
    assert.equal(persistedCourse.evaluations["member-2"], "Apto");
    assert.ok(persistedCourse.diplomaReady.includes("member-1"));
    assert.ok(persistedCourse.diplomaReady.includes("member-2"));
    assert.ok(persistedCourse.contentProgress["member-2"].blockIds.includes("block-required"));
    assert.equal(findCourse(state, "course-2").summary, "course-two-must-stay-untouched");
    assert.equal(findCourse(state, "course-2").title, "Curso editado por endpoint");
    assert.ok(findCourse(state, "course-2").diplomaReady.includes("member-3"));
    assert.equal(findCourse(state, "course-managed").title, "Curso creado por endpoint");
    await checkAcademicDeliveryRace(restartedAdmin, baseUrl);
    await checkLegacyAcademicImportCompatibility(restartedAdmin);
  } finally {
    await stopServer(server);
    rmSync(tempRoot, { recursive: true, force: true });
  }
}

main()
  .then(() => console.log("Course academic endpoint check passed."))
  .catch((error) => {
    console.error(error);
    console.error(`STDOUT:\n${serverOut.join("")}\nSTDERR:\n${serverErr.join("")}`);
    rmSync(tempRoot, { recursive: true, force: true });
    process.exit(1);
  });
