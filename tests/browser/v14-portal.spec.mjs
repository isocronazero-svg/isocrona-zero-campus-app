import { test, expect, devices, webkit } from "@playwright/test";
import { spawn, spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

test.skip(process.env.IZ_V14_ACCEPTANCE !== "1", "V1.4 acceptance runs in its dedicated workflow");

const root = fileURLToPath(new URL("../../", import.meta.url));
const email = (id) => `v14-${id}@example.test`;
const noticeTitle = "Cambio de horario de la jornada QA";

function dayFromNow(days) {
  return new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
}

async function createCampus({ teacher = false, applications = false, attachments = false, adminPasswordChange = false, reviewDiplomas = false, pricingExamples = false, speedFixture = false, duplicationFixture = false, externalMissingDni = false, externalAttendance = 50 } = {}) {
  const portProbe = createServer().listen(0, "127.0.0.1");
  await once(portProbe, "listening");
  const port = portProbe.address().port;
  await new Promise((resolve) => portProbe.close(resolve));
  const baseURL = `http://127.0.0.1:${port}`;
  const folder = await mkdtemp(join(tmpdir(), "iz-v14-"));
  const seedPath = join(folder, "seed.json");
  const seed = JSON.parse(await readFile(join(root, "data/qa-private-seed.json"), "utf8"));
  const password = `Synthetic-V14-${randomUUID()}`;
  const year = new Date().getUTCFullYear();
  if (applications) seed.associateApplications = ["approve", "reject", "direct"].map((id, index) => ({
    id: `application-${id}`, firstName: `Solicitud ${id}`, lastName: "QA",
    email: `application-${id}@example.test`, phone: "600000000", dni: ["00000001R", "00000002W", "00000003A"][index],
    service: "Synthetic QA", paymentProof: "synthetic.pdf", status: "Pendiente de revision",
    createdAt: new Date().toISOString()
  }));
  const users = {
    member: { name: "Socio QA V14", associateId: "associate-member" },
    limited: { name: "Cuota pendiente QA", associateId: "associate-limited" },
    external: { name: "Participante QA" },
    admin: { name: "Administración QA", role: "admin" }
  };
  if (pricingExamples) users["legacy-linked"] = { name: "Vínculo histórico QA" };
  seed.accounts = Object.entries(users).map(([id, user]) => ({
    ...user, id: `account-${id}`, email: email(id), password, memberId: id,
    role: user.role || "member", mustChangePassword: id === "admin" && adminPasswordChange
  }));
  seed.members = seed.accounts.map(({ memberId, name, email, associateId }) => ({
    id: memberId, name, email, associateId,
    dni: externalMissingDni && memberId === "external" ? "" : "00000000T", certifications: []
  }));
  seed.associates = ["member", "limited"].map((id) => ({
    id: `associate-${id}`, firstName: users[id].name, lastName: "Sintético",
    email: email(id), status: "Activo", linkedMemberId: id, linkedAccountId: `account-${id}`,
    annualAmount: 50, campusAccessStatus: "active",
    yearlyFees: id === "member" ? { [year - 1]: 50, [year]: 50, [year + 1]: 50 } : {}
  }));
  seed.memberNotifications = [
    { id: "notice-qa-important", title: noticeTitle, body: "La práctica comienza a las 09:30.",
      targetType: "member", memberId: "member", priority: "important", createdAt: dayFromNow(0) }
  ];
  seed.courses = [
    { id: "public-qa", title: "Jornada pública QA", courseClass: "practico", accessScope: "public",
      status: "Inscripcion abierta", startDate: dayFromNow(10), endDate: dayFromNow(10),
      capacity: 10, hours: 8, enrollmentFee: 30, memberEnrollmentFee: 30, nonMemberEnrollmentFee: 60 },
    { id: "member-qa", title: "Jornada para socios QA", courseClass: "practico", accessScope: "members",
      status: "Inscripcion abierta", startDate: dayFromNow(15), endDate: dayFromNow(15),
      capacity: 8, hours: 8, enrollmentFee: 0 },
    { id: "history-qa", title: "Práctica realizada QA", courseClass: "practico", status: "Cerrado",
      startDate: dayFromNow(-15), endDate: dayFromNow(-15), hours: 8,
      capacity: 8, enrolledIds: ["member"], attendance: {}, evaluations: {}, feedbackEnabled: false, teachingRevision: 3,
      enrollmentSubmissions: [{ id: "history-enrollment", memberId: "member", status: "confirmed",
        amount: 0, paymentStatus: "not-required", participantType: "member" }] }
  ];
  if (duplicationFixture) {
    Object.assign(seed.courses[2], {
      type: "Rescate", accessScope: "public", attendance: { member: 100 }, evaluations: { member: "Apto" },
      summary: "Programa: https://example.test/guia-en-texto",
      certificateContents: ["Contenido original"], diplomaReady: ["member"], mailsSent: ["member"],
      resources: [
        { id: "original-doc", label: "Guía interna", visibility: "interno",
          url: "/api/courses/history-qa/teaching/resources/original-doc",
          attachment: { name: "original.txt", size: 2, contentBase64: "UUE=" } },
        { id: "external-link", label: "Archivo ajeno", visibility: "alumnado", url: "https://example.test/privado" }
      ]
    });
  }
  if (speedFixture) {
    seed.courses[2].attendance.member = 75;
    seed.courses[2].enrolledIds.push("external");
    seed.courses[2].attendance.external = 50;
    seed.courses[2].evaluations.external = "Pendiente";
    seed.activityLog = Array.from({ length: 250 }, (_, index) => ({
      id: `speed-activity-${index}`, type: "admin", actor: "Administración QA",
      at: new Date().toISOString(), message: "Actividad sintética de una sesión anterior " + index
    }));
    seed.members.push(...Array.from({ length: 200 }, (_, index) => ({
      id: `speed-member-${index}`, name: `Participante histórico ${index}`, email: email(`speed-${index}`),
      certifications: [], renewalsDue: 0
    })));
  }
  if (pricingExamples) {
    seed.associates.push({
      id: "associate-legacy-linked", firstName: "Vínculo histórico", lastName: "QA",
      email: email("legacy-linked"), status: "Activo", linkedAccountId: "account-legacy-linked",
      annualAmount: 50, campusAccessStatus: "active", yearlyFees: { [year - 1]: 50, [year]: 50, [year + 1]: 50 }
    });
    const base = { courseClass: "practico", type: "Jornada QA", accessScope: "public", status: "Inscripcion abierta",
      startDate: dayFromNow(25), endDate: dayFromNow(25), capacity: 6, hours: 4 };
    seed.courses.push(
      { ...base, id: "price-missing-qa", title: "Tarifa sin configurar QA" },
      { ...base, id: "price-free-qa", title: "Gratis para socios QA", memberEnrollmentFee: 0, nonMemberEnrollmentFee: 130, enrollmentFee: 130 },
      { ...base, id: "price-equal-qa", title: "Tarifas iguales QA", memberEnrollmentFee: 45, nonMemberEnrollmentFee: 45, enrollmentFee: 45 },
      { ...base, id: "price-empty-qa", title: "Tarifa histórica vacía QA", memberEnrollmentFee: null, nonMemberEnrollmentFee: "", enrollmentFee: 130 });
  }
  if (reviewDiplomas) {
    Object.assign(seed.settings.automation, { autoRunOnSave: false, autoGenerateDiplomas: true, autoSendDiplomas: false });
    Object.assign(seed.courses[2], {
      title: "Encuesta de detectores QA", status: "Cierre pendiente", accessScope: "public",
      enrolledIds: ["member", "external"], feedbackEnabled: true, feedbackRequiredForDiploma: true,
      attendance: { member: 100, ...(externalAttendance == null ? {} : { external: externalAttendance }) },
      evaluations: { member: "Apto", external: "Apto" },
      enrollmentSubmissions: ["member", "external"].map(memberId => ({
        id: `review-enrollment-${memberId}`, memberId, status: "confirmed",
        amount: 0, paymentStatus: "not-required", participantType: memberId === "member" ? "member" : "external"
      }))
    });
    for (const [id, title] of [["prior-qa", "Valoración anterior QA"], ["unrelated-qa", "Otra jornada QA"]]) {
      seed.courses.push({
        ...seed.courses[2], id, title,
        feedbackResponses: [{
          id: `feedback-${id}`, memberId: "member", submittedAt: `${dayFromNow(-2)}T09:00:00Z`,
          activityScore: 5, contentsScore: 5, organizationScore: 5, teacherClarityScore: 5,
          teacherUsefulnessScore: 5, teacherSupportScore: 5, recommendationScore: 5, comment: "", teacherComment: ""
        }]
      });
    }
  }
  if (teacher) {
    seed.courses[0].instructorAssociateIds = ["associate-member"];
    seed.courses[0].enrolledIds = ["external"];
    seed.testZoneQuestions = [{ id: "teaching-q", prompt: "Pregunta docente ficticia", options: ["A", "B"], correctIndex: 0, active: true, published: true }];
    seed.testZoneResults = [
      { id: "teaching-result", courseId: "public-qa", memberId: "external", accountId: "account-external", score: 1, total: 1 },
      { id: "foreign-result", courseId: "member-qa", memberId: "external", accountId: "account-external", score: 0, total: 1 }
    ];
  }
  if (attachments) seed.campusGroups = [{
    id: "attachments-qa", title: "Adjuntos QA", allowedMemberIds: ["member"],
    modules: [{ id: "module-qa", title: "Subgrupo QA", documents: [], practiceSheets: [
      { id: "practice-qa", title: "Práctica sintética" }
    ], videos: [], links: [] }]
  }];
  await writeFile(seedPath, JSON.stringify(seed));
  const inherited = Object.fromEntries(["PATH", "HOME", "TMPDIR", "SYSTEMROOT"]
    .filter((key) => process.env[key]).map((key) => [key, process.env[key]]));
  const child = spawn(process.execPath, ["server-entry.js"], {
    cwd: root,
    stdio: ["ignore", "pipe", "pipe"],
    env: { ...inherited, NODE_ENV: "test", TZ: "Europe/Madrid", HOST: "127.0.0.1", PORT: String(port),
      IZ_BASE_URL: baseURL, IZ_DATA_DIR: join(folder, "data"), IZ_DEFAULT_STATE_PATH: seedPath,
      IZ_QA_ISOLATED: "true", IZ_EMAIL_ENABLED: "false", DATABASE_URL: "", AUTOMATION_INTERVAL_MS: "86400000" }
  });
  const exited = once(child, "exit");
  let logs = "";
  let offlineProxy;
  child.stdout.on("data", (chunk) => { logs += chunk; });
  child.stderr.on("data", (chunk) => { logs += chunk; });
  async function close() {
    if (child.exitCode === null && child.signalCode === null) child.kill("SIGTERM");
    await exited;
    if (offlineProxy) await new Promise(resolve => offlineProxy.close(resolve));
    await rm(folder, { force: true, recursive: true });
  }
  try {
    await expect.poll(async () => {
      try { return (await fetch(`${baseURL}/healthz`)).status; } catch { return 0; }
    }, { timeout: 15_000 }).toBe(200);
    if (attachments) {
      // Keep large upload bodies off the Playwright interception channel while isolating external traffic.
      offlineProxy = createServer(socket => socket.destroy()).listen(0, "127.0.0.1");
      await once(offlineProxy, "listening");
    }
  } catch (cause) {
    await close();
    throw new Error(`El servidor QA no arrancó: ${logs}`, { cause });
  }
  const proxy = offlineProxy && {
    server: `http://127.0.0.1:${offlineProxy.address().port}`,
    bypass: `127.0.0.1:${port}`
  };
  return { baseURL, password, close, proxy, pid: child.pid, traceAttachments: attachments };
}

async function openAs(browser, campus, user, options = {}) {
  const context = await browser.newContext({ ...options, proxy: campus.proxy, reducedMotion: "reduce", serviceWorkers: "block" });
  if (!campus.proxy) {
    await context.route("**/*", (route) => new URL(route.request().url()).origin === campus.baseURL
      ? route.continue() : route.abort());
  }
  const page = await context.newPage();
  const browserErrors = [];
  page.on("pageerror", (error) => browserErrors.push(error.message));
  if (process.env.IZ_ATTACHMENT_TRACE === "1" || (Boolean(process.env.CI) && campus.traceAttachments)) {
    const started = performance.now();
    const trace = (event, request) => {
      const url = new URL(request.url());
      if (url.origin === campus.baseURL && url.pathname.startsWith("/api/")) {
        console.log(`[attachment trace ${user} +${Math.round(performance.now() - started)}ms pid=${campus.pid}] ${event} ${request.method()} ${url.pathname}`);
      }
    };
    page.on("request", request => trace("request", request));
    page.on("response", response => trace(String(response.status()), response.request()));
    page.on("requestfinished", request => trace("finished", request));
    page.on("requestfailed", request => trace(request.failure()?.errorText || "failed", request));
  }

  await page.goto(campus.baseURL);
  await page.locator("#loginEmail").fill(email(user));
  await page.locator("#loginPassword").fill(campus.password);
  await page.locator('#loginForm button[type="submit"]').click();
  await expect(page.locator("#loginScreen")).toBeHidden();
  const panel = page.locator("#mainPanel");
  await expect.poll(async () => (await panel.innerText().catch(() => "")).trim().length, { timeout: 10_000 }).toBeGreaterThan(0);
  console.log(`[V1.4 QA ${user}] panel=${JSON.stringify((await panel.innerText()).slice(0, 1100))} errors=${JSON.stringify(browserErrors)}`);
  return page;
}

const profiles = [
  { name: "Escritorio", browserName: "chromium", options: { viewport: { width: 1440, height: 1000 } } },
  { name: "Android emulado", browserName: "chromium", options: devices["Pixel 7"] },
  { name: "iPhone emulado", browserName: "webkit", options: devices["iPhone 13"] }
];

for (const { name, options } of profiles.slice(0, 2)) {
  test(`Tarifas de alta y pago aplicable en ${name}`, async ({ browser }) => {
    test.setTimeout(60_000);
    const campus = await createCampus({ pricingExamples: true });
    const admin = await openAs(browser, campus, "admin", options);
    let publicContext;
    let member;
    let external;
    let linked;
    try {
      if (options.isMobile) await admin.getByRole("button", { name: "Abrir menú principal" }).click();
      await admin.locator("#nav").getByRole("button", { name: "Campus", exact: true }).click();
      const drawer = admin.getByRole("dialog", { name: "Menú principal", exact: true });
      if (await drawer.isVisible()) await drawer.getByRole("button", { name: "Cerrar menú principal" }).click();
      const panel = admin.locator("#mainPanel");
      await panel.locator('[data-course-card-id="public-qa"]').getByRole("button", { name: "Gestionar curso" }).click();
      await expect(panel.locator("#editCourseMemberEnrollmentFee")).toHaveValue("30");
      await panel.getByRole("button", { name: "Crear curso", exact: true }).click();
      const form = panel.locator("#courseForm");
      await expect(form.locator("#courseType")).toBeVisible();
      const nameQa = "Riesgos Tecnológicos precios QA";
      await form.locator("#courseTitle").fill(nameQa);
      await form.locator("#courseType").fill("Riesgos tecnológicos");
      await form.locator("#courseStart").fill(dayFromNow(21));
      await form.locator("#courseEnd").fill(dayFromNow(23));
      await form.locator("#courseHours").fill("24");
      await form.locator("#courseCapacity").fill("16");
      await form.locator("#courseMemberEnrollmentFee").fill("80");
      await form.locator("#courseNonMemberEnrollmentFee").fill("130");
      await form.locator("#courseAccessScope").selectOption("public");
      const createdPromise = admin.waitForResponse(response => response.url().endsWith("/api/courses") && response.request().method() === "POST");
      await form.locator('button[type="submit"]').click();
      const response = await createdPromise;
      expect(response.status()).toBe(201);
      expect(response.request().postDataJSON().course).toMatchObject({ memberEnrollmentFee: 80, nonMemberEnrollmentFee: 130 });
      const { course } = await response.json();
      expect(course).toMatchObject({ memberEnrollmentFee: 80, nonMemberEnrollmentFee: 130, enrollmentFee: 130 });
      await expect(panel.locator("#editCourseMemberEnrollmentFee")).toHaveValue("80");
      await expect(panel.locator("#editCourseNonMemberEnrollmentFee")).toHaveValue("130");

      // Only a QA fixture is changed: expose the course in the synthetic catalogue.
      const published = await admin.request.patch(`${campus.baseURL}/api/courses/${course.id}`, { data: { status: "Inscripcion abierta" } });
      expect(published.ok()).toBeTruthy();
      await admin.reload();
      if (options.isMobile) await admin.getByRole("button", { name: "Abrir menú principal" }).click();
      await admin.locator("#nav").getByRole("button", { name: "Campus", exact: true }).click();
      if (await drawer.isVisible()) await drawer.getByRole("button", { name: "Cerrar menú principal" }).click();
      const adminCard = panel.locator(`[data-course-card-id="${course.id}"]`);
      await expect(adminCard).toContainText(/Precio socios:\s*80\s*€/);
      await adminCard.getByRole("button", { name: "Gestionar curso" }).click();
      await expect(panel.locator("#editCourseMemberEnrollmentFee")).toHaveValue("80");
      await expect(panel.locator("#editCourseNonMemberEnrollmentFee")).toHaveValue("130");

      publicContext = await browser.newContext({ ...options, serviceWorkers: "block" });
      await publicContext.route("**/*", route => new URL(route.request().url()).origin === campus.baseURL ? route.continue() : route.abort());
      const publicPage = await publicContext.newPage();
      await publicPage.goto(campus.baseURL);
      const publicCard = publicPage.locator(".login-public-course-card").filter({ hasText: nameQa });
      await expect(publicCard).toContainText(/Precio socios:\s*80\s*€/);
      await expect(publicCard).not.toContainText(/130\s*€/);
      const publicCards = publicPage.locator(".login-public-course-card");
      const renamed = await admin.request.patch(`${campus.baseURL}/api/courses/price-missing-qa`, {
        data: { title: "Tarifa sin configurar tras editar título QA" }
      });
      expect(renamed.ok()).toBeTruthy();
      await publicPage.reload();
      await expect(publicCards.filter({ hasText: "Tarifa sin configurar tras editar título QA" })).toContainText("Precio socios: por confirmar");
      await expect(publicCards.filter({ hasText: "Tarifa histórica vacía QA" })).toContainText("Precio socios: por confirmar");
      await expect(publicCards.filter({ hasText: "Gratis para socios QA" })).toContainText("Gratuito para socios");
      await expect(publicCards.filter({ hasText: "Tarifas iguales QA" })).toContainText(/Precio socios:\s*45\s*€/);

      for (const [user, expected] of [["member", 80], ["external", 130], ["legacy-linked", 130]]) {
        const page = await openAs(browser, campus, user, options);
        if (user === "member") member = page;
        else if (user === "external") external = page;
        else linked = page;
        const learner = page.locator("#mainPanel");
        await learner.locator('button[data-action="open-member-campus-mode"][data-mode="courses"]').click();
        const card = learner.locator(`[data-course-card-id="${course.id}"]`);
        await expect(card).toContainText(/Precio socios:\s*80\s*€/);
        await expect(card).not.toContainText(/130\s*€/);
        await card.getByRole("button", { name: "Ver detalles" }).click();
        await expect(learner).toContainText(/Precio socios:\s*80\s*€/);
        await expect(learner).toContainText(/Precio no socios:\s*130\s*€/);
        await learner.getByRole("button", { name: "Inscribirme ahora" }).click();
        await expect(learner.locator("[data-enrollment-applicable-price]")).toHaveText(new RegExp(`Tu precio: ${expected}\\s*€`));
        const enrollment = page.waitForResponse(item =>
          item.url().endsWith(`/courses/${course.id}/enroll`) && item.request().method() === "POST");
        await learner.locator("#courseEnrollmentForm").getByRole("button", { name: "Confirmar inscripcion" }).click();
        expect((await enrollment).status()).toBe(200);
        const accountState = await (await page.request.get(`${campus.baseURL}/api/state`)).json();
        const submitted = accountState.courses.find(item => item.id === course.id).enrollmentSubmissions;
        expect(submitted).toHaveLength(1);
        expect(submitted[0]).toMatchObject({ amount: expected });
        expect(accountState.courses.find(item => item.id === course.id).applicableEnrollmentFee).toBe(expected);
      }

      for (const page of [member, linked]) {
        const learner = page.locator("#mainPanel");
        // Reload from home: scoped catalogue restrictions for external accounts that already enrolled
        // are unrelated; this linked historical account has an active association entitlement.
        if (options.isMobile) await page.getByRole("button", { name: "Abrir menú principal" }).click();
        await page.locator("#nav").getByRole("button", { name: "Campus", exact: true }).click();
        const drawer = page.getByRole("dialog", { name: "Menú principal", exact: true });
        if (await drawer.isVisible()) await drawer.getByRole("button", { name: "Cerrar menú principal" }).click();
        const emptyCard = learner.locator('[data-course-card-id="price-empty-qa"]');
        await expect(emptyCard).toContainText("Por confirmar");
        await emptyCard.getByRole("button", { name: "Inscribirme ahora" }).click();
        await expect(learner.locator("[data-enrollment-applicable-price]")).toHaveText("Tu precio: Sin coste");
        const response = page.waitForResponse(item =>
          item.url().endsWith("/courses/price-empty-qa/enroll") && item.request().method() === "POST");
        await learner.locator("#courseEnrollmentForm").getByRole("button", { name: "Confirmar inscripcion" }).click();
        expect((await (await response).json()).message).toBe("Inscripcion confirmada");
        const saved = await (await page.request.get(`${campus.baseURL}/api/state`)).json();
        expect(saved.courses.find(item => item.id === "price-empty-qa").enrollmentSubmissions[0])
          .toMatchObject({ amount: 0, status: "confirmed" });
      }

      // Even if an earlier form sends the general amount, use the actual free
      // member tariff for both the persisted result and the confirmation message.
      const freeEnrollment = await member.request.post(`${campus.baseURL}/api/member/courses/price-free-qa/enroll`, {
        data: { amount: 130 }
      });
      expect(freeEnrollment.status()).toBe(200);
      expect(await freeEnrollment.json()).toMatchObject({ message: "Inscripcion confirmada" });
      const freeState = await (await member.request.get(`${campus.baseURL}/api/state`)).json();
      expect(freeState.courses.find(item => item.id === "price-free-qa").enrollmentSubmissions[0])
        .toMatchObject({ amount: 0, status: "confirmed" });
    } finally {
      await publicContext?.close();
      await member?.context().close();
      await external?.context().close();
      await linked?.context().close();
      await admin.context().close();
      await campus.close();
    }
  });
}

test("administración carga el estado después del cambio obligatorio de contraseña", async ({ browser }) => {
  const campus = await createCampus({ adminPasswordChange: true });
  const context = await browser.newContext({ serviceWorkers: "block" });
  try {
    await context.route("**/*", route => new URL(route.request().url()).origin === campus.baseURL
      ? route.continue() : route.abort());
    const page = await context.newPage();
    const adminReads = [];
    page.on("request", request => {
      const path = new URL(request.url()).pathname;
      if (path === "/api/state" || path === "/api/storage") adminReads.push(path);
    });
    await page.goto(campus.baseURL);
    await page.locator("#loginEmail").fill(email("admin"));
    await page.locator("#loginPassword").fill(campus.password);
    const loggedIn = page.waitForResponse(response => response.url().endsWith("/api/login"));
    await page.locator('#loginForm button[type="submit"]').click();
    const login = await loggedIn;
    expect(login.status()).toBe(200);
    const pending = await login.json();
    expect(pending.session.mustChangePassword).toBe(true);
    expect(pending.state).toBeUndefined();
    expect(pending.storage).toBeUndefined();
    await expect(page.locator("#passwordScreen")).toBeVisible();
    // The guest bootstrap reads /api/state before submitting the login.
    expect(adminReads).toEqual(["/api/state"]);
    adminReads.length = 0;
    await page.reload();
    await expect(page.locator("#passwordScreen")).toBeVisible();
    expect(adminReads).toEqual([]);
    for (const path of ["/api/state", "/api/storage", "/api/storage/export-state"]) {
      const denied = await page.request.get(campus.baseURL + path);
      expect(denied.status()).toBe(403);
      expect(await denied.json()).toMatchObject({ ok: false });
    }

    const newPassword = `Synthetic-Updated-${randomUUID()}`;
    await page.locator("#currentPassword").fill(campus.password);
    await page.locator("#newPassword").fill(newPassword);
    await page.locator("#confirmPassword").fill(newPassword);
    const changed = page.waitForResponse(response => response.url().endsWith("/api/account/change-password"));
    const loaded = page.waitForResponse(response => response.url().endsWith("/api/state"));
    await page.locator('#changePasswordForm button[type="submit"]').click();
    expect((await changed).status()).toBe(200);
    expect((await loaded).status()).toBe(200);
    await expect(page.locator("#passwordScreen")).toBeHidden();
    await expect(page.locator("#mainPanel")).toContainText("Bandeja operativa");

    const normalLogin = await page.request.post(campus.baseURL + "/api/login", {
      data: { email: email("admin"), password: newPassword, includeAdminState: true }
    });
    expect(normalLogin.status()).toBe(200);
    expect(normalLogin.headers()["cache-control"]).toBe("private, no-store");
    expect(await normalLogin.json()).toMatchObject({
      session: { role: "admin", mustChangePassword: false },
      state: { role: "admin" },
      storage: { updatedAt: expect.any(String) }
    });
  } finally {
    try { await context.close(); } finally { await campus.close(); }
  }
});

for (const { name, options } of profiles.slice(0, 2)) {
  test(`límite de adjuntos del Campus (${name})`, async ({ browser }, testInfo) => {
    const campus = await createCampus({ teacher: true, attachments: true });
    const pages = [];
    try {
      const teacher = await openAs(browser, campus, "member", options);
      pages.push(teacher);
      teacher.setDefaultTimeout(15_000);
      const openGroups = async (page) => {
        if (options.isMobile) await page.getByRole("button", { name: "Abrir menú principal" }).click();
        const nav = page.locator("#nav");
        const groups = nav.locator('[data-section-id="campusSectionGroups"]');
        if (!(await groups.isVisible())) {
          await nav.locator('[data-action="toggle-nav-group"][data-view="campus"]').click();
        }
        await groups.click();
        const sidebar = page.locator('#sidebar[aria-modal="true"]');
        if (options.isMobile && await sidebar.count()) {
          await sidebar.getByRole("button", { name: "Cerrar menú principal" }).click();
        }
        await page.locator('[data-action="select-campus-group"][data-group-id="attachments-qa"]').click();
      };
      await teacher.locator('#mainPanel button[data-action="open-member-campus-mode"][data-mode="courses"]').click();
      await teacher.locator('[data-action="open-course-academic"][data-course-id="public-qa"]').click();
      const teaching = teacher.locator("#courseTeachingContent");
      await expect(teaching).toBeVisible();
      const verifyDownload = async (page, link, bytes) => {
        const [download] = await Promise.all([page.waitForEvent("download"), link.click()]);
        const received = await readFile(await download.path());
        expect(received.length).toBe(bytes.length);
        expect(createHash("sha256").update(received).digest("hex"))
          .toBe(createHash("sha256").update(bytes).digest("hex"));
      };
      const cases = [];
      for (const size of [25_000_001, 24_999_999, 25_000_000]) {
        const filename = `qa-${size}.txt`;
        const path = testInfo.outputPath(filename);
        const bytes = Buffer.alloc(size, 65);
        await writeFile(path, bytes);
        cases.push({ size, path, filename });
        await teaching.locator("#teachingNewTitle").fill(filename);
        await teaching.locator("#teachingNewFile").setInputFiles(path);
        if (size > 25_000_000) {
          await teaching.getByRole("button", { name: "Subir documento", exact: true }).click();
          await expect(teacher.locator(".toast.error")).toHaveText(/25 MB/);
          continue;
        }
        const saved = teacher.waitForResponse(response => response.url().endsWith("/public-qa/teaching") && response.request().method() === "PATCH");
        await teaching.getByRole("button", { name: "Subir documento", exact: true }).click();
        expect((await saved).status()).toBe(200);
        const resource = teaching.locator("[data-teaching-resource]").filter({ has: teacher.locator(`[data-teaching-title][value="${filename}"]`) });
        await verifyDownload(teacher, resource.getByRole("link", { name: "Descargar documento" }), bytes);
      }
      await openGroups(teacher);
      const contribution = teacher.locator("[data-instructor-group-upload]");
      await expect(contribution).toBeVisible();
      for (const { size, path, filename } of cases) {
        await contribution.locator('input[type="text"]').fill(filename);
        await contribution.locator('input[type="file"]').setInputFiles(path);
        if (size > 25_000_000) {
          await contribution.getByRole("button", { name: "Subir documento al subgrupo" }).click();
          await expect(teacher.locator(".toast.error")).toHaveText(/25 MB/);
          continue;
        }
        const saved = teacher.waitForResponse(response => response.url().endsWith("/attachments-qa/documents") && response.request().method() === "POST");
        await contribution.getByRole("button", { name: "Subir documento al subgrupo" }).click();
        expect((await saved).status()).toBe(201);
        const row = teacher.locator("#campusSectionGroups article").filter({ hasText: filename });
        await verifyDownload(teacher, row.getByRole("link", { name: "Descargar", exact: true }), await readFile(path));
      }
      const admin = await openAs(browser, campus, "admin", options);
      pages.push(admin);
      admin.setDefaultTimeout(15_000);
      await openGroups(admin);
      await admin.locator('[data-action="set-campus-group-content-mode"][data-mode="practiceSheets"]').click();
      const practice = admin.locator('[data-campus-group-file-input][data-entry-id="practice-qa"]');
      const practiceRow = admin.locator('article[data-entry-id="practice-qa"]');
      for (const { size, path, filename } of cases) {
        if (size > 25_000_000) {
          await practice.setInputFiles(path);
          await expect(admin.locator(".toast.error")).toHaveText(/25 MB/);
          continue;
        }
        const started = performance.now();
        const saved = admin.waitForResponse(response => response.url().endsWith("/attachments-qa") && response.request().method() === "PUT");
        await practice.setInputFiles(path);
        expect((await saved).status()).toBe(200);
        const responseMs = Math.round(performance.now() - started);
        await expect(practiceRow).toContainText(filename);
        if (process.env.IZ_ATTACHMENT_TRACE === "1" || process.env.CI) {
          console.log(`[attachment save ${name}] ${size} bytes, response ${responseMs} ms, rendered ${Math.round(performance.now() - started)} ms`);
        }
        await verifyDownload(admin, practiceRow.getByRole("link", { name: "Descargar", exact: true }), await readFile(path));
      }
    } finally {
      await Promise.all(pages.map(page => page.context().close()));
      await campus.close();
      await Promise.all([24_999_999, 25_000_000, 25_000_001].map(size => rm(testInfo.outputPath(`qa-${size}.txt`), { force: true })));
    }
  });
}

for (const { name, options } of profiles.slice(0, 2)) {
  test(`módulos del diploma desde una sola pantalla (${name})`, async ({ browser }) => {
    const campus = await createCampus();
    let page;
    try {
      page = await openAs(browser, campus, "admin", options);
      page.setDefaultTimeout(10_000);
      const openEditor = async () => {
        if (options.isMobile) await page.getByRole("button", { name: "Abrir menú principal" }).click();
        await page.locator("#nav").getByRole("button", { name: "Campus", exact: true }).click();
        const sidebar = page.locator('#sidebar[aria-modal="true"]');
        if (options.isMobile && await sidebar.count()) {
          await sidebar.getByRole("button", { name: "Cerrar menú principal" }).click();
        }
        await page.getByRole("article").filter({ has: page.getByRole("heading", { name: "Práctica realizada QA", exact: true }) })
          .getByRole("button", { name: "Gestionar curso" }).click();
        await page.getByRole("button", { name: "Diploma", exact: true }).click();
      };
      await openEditor();
      const editor = page.getByLabel("Módulos que aparecerán en el diploma");
      const modules = [
        "Conocimiento y manejo de los detectores de gases y sus funciones.",
        "Funcionamiento de los sensores y sus diferentes tecnologías.",
        "Técnicas de medición de gases durante las intervenciones.",
        "Interpretación de los valores de medición para la toma de decisiones operativas."
      ];
      await editor.fill(modules.map((line, index) => `${index + 1}º ${line}`).join("\n"));
      await page.getByRole("button", { name: "Vista previa", exact: true }).click();
      const preview = page.frameLocator('iframe[title="Vista previa del diploma"]');
      await expect(preview.locator('[aria-label="Anverso"]')).toContainText("Práctica realizada QA");
      const reverse = preview.locator('[aria-label="Reverso"]');
      await expect(reverse).toContainText("decisiones");
      const reverseText = (await reverse.innerText()).replace(/\s+/g, " ");
      let endOfPreviousModule = 0;
      for (const module of modules) {
        const index = reverseText.indexOf(module, endOfPreviousModule);
        expect(index).toBeGreaterThanOrEqual(endOfPreviousModule);
        endOfPreviousModule = index + module.length;
      }
      await page.getByRole("button", { name: "Cerrar", exact: true }).click();
      const saved = page.waitForResponse(response => response.url().endsWith("/api/courses/history-qa/certificate-settings"));
      await page.getByRole("button", { name: "Guardar contenidos" }).click();
      expect((await saved).status()).toBe(200);
      await expect(editor).toHaveValue(modules.join("\n"));
      await page.reload();
      await openEditor();
      await expect(editor).toHaveValue(modules.join("\n"));
    } finally {
      try { await page?.context().close(); } finally { await campus.close(); }
    }
  });
}

for (const { name, browserName, options } of profiles) {
  test(`solicitudes desde portada: abrir, aprobar y rechazar (${name})`, async ({ browser }) => {
    const campus = await createCampus({ applications: true });
    let page, webkitBrowser;
    try {
      if (browserName === "webkit") webkitBrowser = await webkit.launch();
      page = await openAs(webkitBrowser || browser, campus, "admin", options);
      const errors = [];
      page.on("pageerror", error => errors.push(error.message));
      async function expectReviewSettled(pending) {
        const response = await pending;
        expect(response.status()).toBe(200);
        const result = await response.json();
        expect(result.ok).toBe(true);
        // The click handler still reloads application state and storage after the POST.
        // Wait for its completion before the next action, page reload or teardown.
        await expect(page.locator("#syncStatus")).toHaveText(result.message);
      }
      await page.locator('[data-action="select-associate-application"][data-application-id="application-approve"]').click();
      await expect(page.locator('[data-associate-review-detail]')).toContainText("Solicitud approve");
      const approved = page.waitForResponse(r => r.url().endsWith("/application-approve/approve"));
      await expect(page.locator('[data-associate-review-detail] [data-action="approve-associate"]')).toBeEnabled();
      await page.locator('[data-associate-review-detail] [data-action="approve-associate"]').click();
      await expectReviewSettled(approved);
      const snapshot = await (await page.request.get(`${campus.baseURL}/api/state`)).json();
      expect(snapshot.associateApplications.find(a => a.id === "application-approve").status).toBe("Aprobada");
      await page.reload();
      if (options.isMobile) await page.getByRole("button", { name: "Abrir menú principal" }).click();
      await page.locator("#nav").getByRole("button", { name: "Vision general", exact: true }).click();
      const rejected = page.waitForResponse(r => r.url().endsWith("/application-reject/reject"));
      await page.locator('[data-action="reject-associate"][data-application-id="application-reject"]').click();
      await expectReviewSettled(rejected);
      await expect(page.locator('[data-action="reject-associate"][data-application-id="application-reject"]')).toHaveCount(0);
      const finalState = await (await page.request.get(`${campus.baseURL}/api/state`)).json();
      expect(finalState.associateApplications.find(a => a.id === "application-reject").status).toBe("Rechazada");
      const direct = page.waitForResponse(r => r.url().endsWith("/application-direct/approve"));
      await page.locator('[data-action="approve-associate"][data-application-id="application-direct"]').click();
      await expectReviewSettled(direct);
      await expect(page.locator('[data-action="approve-associate"][data-application-id="application-direct"]')).toHaveCount(0);
      expect(errors).toEqual([]);
    } finally {
      await page?.context().close();
      await webkitBrowser?.close();
      await campus.close();
    }
  });
}

for (const { name, browserName, options } of profiles) {
  test(`docente asignado con rol socio: documentos y test (${name})`, async ({ browser }, testInfo) => {
    const campus = await createCampus({ teacher: true });
    let engine, page;
    try {
      if (browserName === "webkit") engine = await webkit.launch();
      page = await openAs(engine || browser, campus, "member", options);
      const errors = [];
      page.on("pageerror", error => errors.push(error.message));
      await page.locator('#mainPanel button[data-action="open-member-campus-mode"][data-mode="courses"]').click();
      await expect(page.getByRole("heading", { name: "Mis cursos como instructor" })).toBeVisible();
      await page.locator('[data-action="open-course-academic"][data-course-id="public-qa"]').click();
      const panel = page.locator("#courseTeachingContent");
      await expect(panel).toBeVisible();
      await expect(panel).toContainText("Participante QA: 1 / 1");
      await expect(panel).not.toContainText("Participante QA: 0 / 1");
      await expect(page.locator("#courseAcademicPanel")).toContainText("Participante QA");
      await panel.locator("#teachingNewTitle").fill("Archivo docente QA");
      await panel.locator("#teachingNewFile").setInputFiles({ name: "qa.txt", mimeType: "text/plain", buffer: Buffer.from("Synthetic teaching document") });
      await panel.getByRole("button", { name: "Subir documento", exact: true }).click();
      await expect(panel.locator('[data-teaching-title]')).toHaveValue("Archivo docente QA");
      const downloadResponse = await page.request.get(new URL(await panel.getByRole("link", { name: "Descargar documento" }).getAttribute("href"), campus.baseURL).toString());
      expect(downloadResponse.status()).toBe(200);
      expect(await downloadResponse.text()).toBe("Synthetic teaching document");
      await panel.locator("summary").click();
      await panel.locator('[data-teaching-question]').check();
      await panel.locator("#teachingPublished").check();
      const savedTest = page.waitForResponse(response => response.url().endsWith("/public-qa/teaching") && response.request().method() === "PATCH");
      await panel.getByRole("button", { name: "Guardar test", exact: true }).click();
      expect((await savedTest).status()).toBe(200);
      await expect(panel.locator("#teachingPublished")).toBeChecked();
      await page.locator("#courseAcademicPanel").getByRole("button", { name: "Asistió", exact: true }).click();
      await expect(page.locator(".academic-student")).toContainText("100%");
      await expect(panel).toBeVisible();
      await expect(panel.locator('[data-teaching-title]')).toHaveValue("Archivo docente QA");
      await expect(panel.locator("#teachingPublished")).toBeChecked();
      expect((await page.request.get(`${campus.baseURL}/api/courses/member-qa/teaching`)).status()).toBe(403);
      expect((await page.request.get(`${campus.baseURL}/api/course-finance`)).status()).toBe(403);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
      expect(errors).toEqual([]);
      await page.screenshot({ path: testInfo.outputPath("instructor-mobile.png"), fullPage: true });
    } finally {
      await page?.context().close();
      await engine?.close();
      await campus.close();
    }
  });
}

test("smoke HTTP aislado", async () => {
  const campus = await createCampus();
  try {
    const result = spawnSync(process.execPath, ["scripts/smoke-campus-test.mjs"], {
      cwd: root, env: { ...process.env, IZ_BASE_URL: campus.baseURL }, encoding: "utf8"
    });
    expect(result.status, result.stdout + result.stderr).toBe(0);
  } finally { await campus.close(); }
});

for (const { name, browserName, options } of profiles) {
  test.describe(name, () => {
    test.skip(browserName === "webkit" && process.env.IZ_SKIP_WEBKIT === "1", "WebKit no disponible en este entorno local");

    test("socio inicia, consulta un aviso y vuelve desde cursos y certificados", async ({ browser }, testInfo) => {
      const campus = await createCampus();
      let page;
      let webkitBrowser;
      try {
        if (browserName === "webkit") webkitBrowser = await webkit.launch();
        page = await openAs(webkitBrowser || browser, campus, "member", options);
        const panel = page.locator("#mainPanel");
        const nav = page.locator(options.isMobile ? "#memberQuickNav" : "#nav");
        await expect(panel.getByRole("heading", { name: "Mi aula", exact: true })).toBeVisible();
        await expect(panel.getByText(noticeTitle)).toBeVisible();
        await expect(panel.getByText("2 curso(s) con inscripción abierta")).toBeVisible();

        for (const button of await nav.getByRole("button").all()) {
          const box = await button.boundingBox();
          if (!box) continue;
          expect(box.x).toBeGreaterThanOrEqual(0);
          expect(box.x + box.width).toBeLessThanOrEqual(options.viewport.width + 1);
        }

        console.log(`[V1.4 QA notice] buttons=${JSON.stringify(await panel.getByRole("button").allTextContents())} notices=${await panel.locator(".member-notice").count()}`);
        console.log("[V1.4 QA notice] marking read");
        await panel.getByRole("button", { name: "Marcar como leido" }).click({ timeout: 12000 });
        console.log("[V1.4 QA notice] marked read");
        const notice = panel.locator(".member-notice").filter({ hasText: noticeTitle });
        await expect(notice).toContainText("La práctica comienza a las 09:30.");
        await expect(notice.locator(".notice-status")).toHaveText("Leido");
        await expect(panel.getByText("0 aviso(s) pendiente(s)")).toBeVisible();

        console.log("[V1.4 QA navigation] opening courses");
        await panel.locator('button[data-action="open-member-campus-mode"][data-mode="courses"]').click({ timeout: 12000 });
        console.log("[V1.4 QA navigation] courses opened");
        await expect(panel.getByText("Jornada pública QA", { exact: true }).first()).toBeVisible();
        if (options.isMobile) await page.getByRole("button", { name: "Abrir menú principal" }).click();
        await page.locator("#nav").getByRole("button", { name: "Mis certificados", exact: true }).click({ timeout: 12000 });
        await expect(panel.locator("#campusSectionDiplomas")).toBeVisible();
        if (options.isMobile) await page.getByRole("button", { name: "Abrir menú principal" }).click();
        await page.locator("#nav").getByRole("button", { name: "Mi aula", exact: true }).click();
        console.log(`[V1.4 QA return home] ${JSON.stringify((await panel.innerText()).slice(0,1800))}`);
        await expect(panel.getByRole("heading", { name: "Mi aula", exact: true })).toBeVisible();
        await expect(panel.locator(".member-notice").filter({ hasText: noticeTitle }).locator(".notice-status")).toHaveText("Leido");
        await expect(panel.getByText("0 aviso(s) pendiente(s)")).toBeVisible();
        await testInfo.attach("Inicio con datos ficticios", {
          body: await page.screenshot({ fullPage: true }), contentType: "image/png"
        });

        if (options.isMobile) {
          await page.getByRole("button", { name: "Abrir menú principal" }).click();
          await expect(page.locator("#nav").getByRole("button", { name: "Zona Test", exact: true })).toBeVisible();
          await page.keyboard.press("Escape");
          await expect(page.getByRole("button", { name: "Abrir menú principal" })).toBeFocused();
        }
      } finally {
        await page?.context().close();
        await webkitBrowser?.close();
        await campus.close();
      }
    });

    test("inscripción, justificante, cobro, acreditación, baja e historial con datos ficticios", async ({ browser }) => {
      test.setTimeout(180_000);
      const campus = await createCampus();
      let member;
      let admin;
      let other;
      let webkitBrowser;
      try {
        if (browserName === "webkit") webkitBrowser = await webkit.launch();
        const engine = webkitBrowser || browser;
        member = await openAs(engine, campus, "member", options);
        admin = await openAs(engine, campus, "admin", options);
        const panel = member.locator("#mainPanel");
        const nav = member.locator(options.isMobile ? "#memberQuickNav" : "#nav");
        const course = panel.locator('[data-course-card-id="public-qa"]');
        const certificatePath = `${campus.baseURL}/api/member/courses/public-qa/enrollment-certificate.pdf?download=1`;

        await panel.locator('button[data-action="open-member-campus-mode"][data-mode="courses"]').click();
        await course.getByRole("button", { name: "Inscribirme ahora" }).click();
        await expect(panel.locator("#courseEnrollmentForm")).toBeVisible();
        const enrollment = member.waitForResponse((response) =>
          response.url().endsWith("/courses/public-qa/enroll") && response.request().method() === "POST");
        await panel.getByRole("button", { name: "Confirmar inscripcion" }).click();
        expect((await enrollment).status()).toBe(200);
        await expect(panel.locator("#courseEnrollmentSubmissionState")).toContainText("Pendiente de justificante");
        expect((await member.request.get(certificatePath)).status()).toBe(404);

        if (options.isMobile) await member.getByRole("button", { name: "Abrir menú principal" }).click();
        await member.locator("#nav").getByRole("button", { name: "Campus", exact: true }).click();
        await panel.getByRole("button", { name: /^Mis cursos/ }).click();
        console.log(`[V1.4 QA enrolled] cards=${await panel.locator('[data-course-card-id="public-qa"]').count()} panel=${JSON.stringify((await panel.innerText()).slice(0,4000))}`);
        await expect(course).toContainText("Inscrito");
        console.log(`[V1.4 QA course controls] ${JSON.stringify(await course.getByRole("button").allTextContents())}`);
        await course.getByRole("button", { name: "Entrar al aula" }).click({ timeout: 12000 });
        console.log(`[V1.4 QA course detail] ${JSON.stringify((await panel.innerText()).slice(0,4000))}`);
        await panel.getByRole("button", { name: "Ver ficha del curso" }).click({ timeout: 12000 });
        console.log(`[V1.4 QA course enrollment details] ${JSON.stringify((await panel.innerText()).slice(0,6000))}`);
        await panel.getByRole("button", { name: "Ver inscripción", exact: true }).click({ timeout: 12000 });
        console.log(`[V1.4 QA enrollment tab] ${JSON.stringify((await panel.innerText()).slice(0,4000))}`);
        await expect(panel.locator("#courseEnrollmentProofUpdate")).toHaveCount(1);

        const proof = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aRlcAAAAASUVORK5CYII=", "base64");
        await panel.locator("#courseEnrollmentProofUpdate").setInputFiles({
          name: "justificante-ficticio.png", mimeType: "image/png", buffer: proof
        });
        const proofResponse = member.waitForResponse((response) =>
          response.url().endsWith("/courses/public-qa/enrollment-proof") && response.request().method() === "POST");
        await panel.getByRole("button", { name: "Enviar justificante" }).click();
        expect((await proofResponse).status()).toBe(200);
        await expect(panel.locator("#courseEnrollmentSubmissionState")).toContainText("justificante-ficticio.png");

        const financeURL = `${campus.baseURL}/api/course-finance`;
        const financeBefore = await (await admin.request.get(financeURL)).json();
        const row = financeBefore.courses.find(({ id }) => id === "public-qa").rows[0];
        expect(row).toMatchObject({ amount: 30, paymentStatus: "pending", hasPaymentProof: true });
        const rowURL = `${financeURL}/courses/public-qa/submissions/${row.submissionId}`;
        const proofAccess = await admin.request.get(`${rowURL}/proof`);
        expect(proofAccess.status()).toBe(200);
        expect(await proofAccess.body()).toEqual(proof);
        expect((await member.request.get(`${rowURL}/proof`)).status()).toBe(403);
        expect((await member.request.patch(rowURL, { data: { paymentStatus: "validated" } })).status()).toBe(403);

        console.log(`[V1.4 QA finance] opening admin finance, mobile=${options.isMobile}`);
        if (options.isMobile) await admin.getByRole("button", { name: "Abrir menú principal" }).click();
        await admin.locator("#courseFinanceNavButton").click({ timeout: 12000 });
        console.log("[V1.4 QA finance] finance dialog opened");
        const financeDialog = admin.locator("#courseFinanceDialog");
        const financeRow = financeDialog.locator(".course-finance-row").filter({ hasText: "Socio QA V14" });
        admin.once("dialog", (dialog) => dialog.accept());
        const payment = admin.waitForResponse((response) => response.url() === rowURL && response.request().method() === "PATCH");
        await financeRow.getByRole("button", { name: "Validar pago" }).click();
        expect((await (await payment).json()).row.paymentStatus).toBe("validated");
        await financeDialog.locator("[data-finance-close]").click();
        expect((await member.request.get(certificatePath)).status()).toBe(404);

        console.log("[V1.4 QA finance] payment validated; reloading admin");
        await admin.reload();
        if (options.isMobile) await admin.getByRole("button", { name: "Abrir menú principal" }).click();
        await admin.locator("#nav").getByRole("button", { name: "Campus", exact: true }).click();
        await admin.locator('[data-course-card-id="public-qa"]').getByRole("button", { name: "Gestionar curso" }).click();
        await admin.getByRole("button", { name: /Inscripciones y pagos/ }).click();
        const ledger = admin.locator("#courseStudentsLedger");
        const validateEnrollment = ledger.getByRole("button", { name: "Validar", exact: true });
        await expect(validateEnrollment).toBeVisible();
        const status = admin.waitForResponse((response) => response.url().endsWith(`/${row.submissionId}/status`));
        await validateEnrollment.click();
        expect((await status).status()).toBe(200);
        await expect(ledger).toContainText("Confirmada");

        console.log("[V1.4 QA member] enrollment validated; reloading member");
        await member.reload();
        if (options.isMobile) await member.getByRole("button", { name: "Abrir menú principal" }).click();
        await (options.isMobile ? member.locator("#nav") : nav).getByRole("button", { name: "Campus", exact: true }).click({ timeout: 12000 });
        await panel.getByRole("button", { name: /^Mis cursos/ }).click();
        await expect(course).toContainText("Inscrito");
        await course.getByRole("button", { name: "Entrar al aula" }).click();
        await panel.getByRole("button", { name: "Ver ficha del curso" }).click();
        await panel.getByRole("button", { name: "Ver inscripción", exact: true }).click();
        await expect(panel.locator("#courseEnrollmentSubmissionState")).toContainText("Confirmada");
        await panel.getByRole("button", { name: "Certificado de inscripción", exact: true }).click();
        const courseCertificate = panel.getByRole("link", { name: /Descargar certificado de inscripción/ });
        await expect(courseCertificate).toHaveAttribute("href", new URL(certificatePath).pathname + "?download=1");

        if (options.isMobile) await member.getByRole("button", { name: "Abrir menú principal" }).click();
        await (options.isMobile ? member.locator("#nav") : nav).getByRole("button", { name: "Mis certificados", exact: true }).click({ timeout: 12000 });
        const diplomas = panel.locator("#campusSectionDiplomas");
        await expect(diplomas.getByText("Jornada pública QA", { exact: true })).toBeVisible();
        await expect(diplomas.getByText("Pendiente de cierre").first()).toBeVisible();
        const publicCertificateArticle = diplomas.locator("article.member-certificate-course").filter({ hasText: "Jornada pública QA" });
        const enrollmentCertificateRegion = publicCertificateArticle.getByRole("region", { name: "Certificados de inscripción", exact: true });
        await expect(enrollmentCertificateRegion.getByRole("heading", { name: "Certificados de inscripción", exact: true })).toBeVisible();
        await expect(enrollmentCertificateRegion).toContainText("No acredita asistencia");
        const enrollmentCertificateLink = enrollmentCertificateRegion.getByRole("link", { name: "Descargar certificado de inscripción", exact: true });
        await expect(enrollmentCertificateLink).toHaveAttribute("href", new URL(certificatePath).pathname + "?download=1");
        const diplomaRegion = publicCertificateArticle.getByRole("region", { name: "Diplomas y acreditaciones de formación realizada", exact: true });
        await expect(diplomaRegion.getByRole("heading", { name: "Diplomas y acreditaciones de formación realizada", exact: true })).toBeVisible();
        await expect(diplomaRegion).toContainText("Se emite cuando se acredite la formación realizada");
        expect((await member.request.get(certificatePath)).status()).toBe(200);
        const futureDiplomaURL = `${campus.baseURL}/api/diplomas/public-qa/member.pdf`;
        expect((await member.request.get(futureDiplomaURL)).status()).toBe(403);
        const earlyIssue = await admin.request.post(`${campus.baseURL}/api/courses/public-qa/members/member/diploma`);
        expect(earlyIssue.status(), await earlyIssue.text()).toBe(400);
        const afterEarlyIssue = await (await admin.request.get(`${campus.baseURL}/api/state`)).json();
        expect(afterEarlyIssue.courses.find(({ id }) => id === "public-qa").diplomaReady).not.toContain("member");
        expect((await member.request.get(futureDiplomaURL)).status()).toBe(403);
        const downloadPromise = member.waitForEvent("download");
        await enrollmentCertificateLink.click();
        const download = await downloadPromise;
        expect(download.suggestedFilename()).toBe("certificado-inscripcion.pdf");
        expect((await readFile(await download.path())).subarray(0, 4).toString()).toBe("%PDF");

        other = await openAs(engine, campus, "external", options);
        expect((await other.request.get(certificatePath)).status()).toBe(404);
        const diplomaURL = `${campus.baseURL}/api/diplomas/history-qa/member.pdf`;
        expect((await member.request.get(diplomaURL)).status()).toBe(403);
        const academic = `${campus.baseURL}/api/courses/history-qa/members/member`;
        const attendance = await admin.request.patch(`${academic}/academic`, { data: { attendance: 100, evaluation: "Apto" } });
        expect(attendance.status(), await attendance.text()).toBe(200);
        const generate = await admin.request.post(`${academic}/diploma`);
        expect(generate.status(), await generate.text()).toBe(200);
        expect((await other.request.get(diplomaURL)).status()).toBe(403);
        await member.reload();
        if (options.isMobile) await member.getByRole("button", { name: "Abrir menú principal" }).click();
        await (options.isMobile ? member.locator("#nav") : nav).getByRole("button", { name: "Mis certificados", exact: true }).click({ timeout: 12000 });
        const diploma = panel.locator("article.table-card").filter({ hasText: "Práctica realizada QA" });
        await expect(diploma).toContainText("100% asistencia");
        const diplomaPromise = member.waitForEvent("download");
        await diploma.getByRole("link", { name: "Descargar PDF", exact: true }).click();
        const diplomaBytes = await readFile(await (await diplomaPromise).path());
        expect(diplomaBytes.subarray(0, 4).toString()).toBe("%PDF");
        expect(diplomaBytes.includes(Buffer.from("CERTIFICADO DE APROVECHAMIENTO"))).toBe(true);
        await expect(panel.getByRole("link", { name: "Descargar PDF acumulado" })).toBeVisible();

        await ledger.locator(".course-ledger-risk-actions").getByText("Otras acciones").click();
        await ledger.getByRole("button", { name: "Dar de baja" }).click();
        const cancellationForm = admin.getByRole("dialog", { name: "Dar de baja al alumno" });
        await expect(cancellationForm).toBeVisible();
        await cancellationForm.locator('textarea[name="reason"]').fill("Baja ficticia QA");
        await cancellationForm.locator('input[name="amount"]').fill("30");
        const cancel = admin.waitForResponse((response) => response.url().endsWith(`/${row.submissionId}/cancel`));
        await cancellationForm.getByRole("button", { name: "Confirmar baja" }).click();
        expect((await cancel).status()).toBe(200);
        await expect(cancellationForm).toHaveCount(0);
        await expect(ledger).toContainText("Baja registrada");
        expect((await member.request.get(certificatePath)).status()).toBe(404);
        admin.once("dialog", (dialog) => dialog.accept());
        const refund = admin.waitForResponse((response) => response.url().endsWith(`/${row.submissionId}/refund-confirm`));
        await ledger.getByRole("button", { name: /Confirmar devolución/ }).click();
        expect((await refund).status()).toBe(200);
        await expect(ledger).toContainText("Devueltos 30.00 €");
        const financeAfter = await (await admin.request.get(financeURL)).json();
        expect(financeAfter.courses.find(({ id }) => id === "public-qa")).toMatchObject({
          grossPaid: 30, refundsCompleted: 30, netPaid: 0
        });

        await member.reload();
        if (options.isMobile) await member.getByRole("button", { name: "Abrir menú principal" }).click();
        await (options.isMobile ? member.locator("#nav") : nav).getByRole("button", { name: "Mis certificados", exact: true }).click({ timeout: 12000 });
        await expect(panel.locator("#campusSectionDiplomas").locator("article.member-certificate-course")
          .filter({ hasText: "Jornada pública QA" })
          .getByRole("link", { name: /Descargar certificado de inscripción/ })).toHaveCount(0);
        if (options.isMobile) await member.getByRole("button", { name: "Abrir menú principal" }).click();
        await (options.isMobile ? member.locator("#nav") : nav).getByRole("button", { name: "Campus", exact: true }).click({ timeout: 12000 });
        await panel.getByRole("button", { name: /^Historial/ }).click();
        // Cancelled enrollment remains auditable in treasury even when the course is absent from the member training history.
        await expect(panel.locator("#campusSectionCourses")).toContainText("Práctica realizada QA");
        await expect(ledger).toContainText("Baja registrada");
        await expect(ledger).toContainText("Devueltos 30.00 €");
        await expect(panel.locator('[data-course-card-id="history-qa"]')).toContainText("Diploma disponible");
      } finally {
        await Promise.allSettled([member?.context().close(), admin?.context().close(), other?.context().close()]);
        await Promise.allSettled([webkitBrowser?.close(), campus.close()]);
      }
    });
  });
}

test("la valoración libera la descarga directa sin saltarse requisitos", async ({ browser }) => {
  const campus = await createCampus({ reviewDiplomas: true });
  const pages = [];
  const courseId = "history-qa";
  const pdfPath = (id, course = courseId) => `${campus.baseURL}/api/diplomas/${course}/${id}.pdf`;
  async function openReview(id, course = courseId, previous = false) {
    const page = await openAs(browser, campus, id);
    pages.push(page);
    const panel = page.locator("#mainPanel");
    await page.locator("#nav").getByRole("button", { name: "Campus", exact: true }).click();
    await panel.getByRole("button", { name: /^Historial/ }).click();
    const card = panel.locator(`[data-course-card-id="${course}"]`);
    await card.getByRole("button", { name: "Entrar al aula" }).click();
    await panel.getByRole("button", { name: previous ? "Encuesta" : "Ir a valoración", exact: true }).click();
    return page;
  }
  async function submitReview(page, label, courseIdToCheck = courseId) {
    const saved = page.waitForResponse(response =>
      response.url() === `${campus.baseURL}/api/member/courses/${courseIdToCheck}/feedback` && response.request().method() === "POST");
    await page.locator("#courseFeedbackForm").getByRole("button", { name: label, exact: true }).click();
    const response = await saved;
    expect(response.status()).toBe(200);
    const result = await response.json();
    const state = await (await page.request.get(`${campus.baseURL}/api/state`)).json();
    const course = state.courses.find(course => course.id === courseIdToCheck);
    expect(result.diplomaReady).toBe(course.diplomaReady.length > 0);
    return course;
  }
  try {
    const member = await openReview("member");
    const directLink = member.getByRole("link", { name: "Descargar diploma (PDF)", exact: true });
    await expect(directLink).toHaveCount(0);
    expect((await member.request.get(pdfPath("member"))).status()).toBe(403);

    const eligible = await submitReview(member, "Enviar valoracion");
    expect(eligible.diplomaReady).toEqual(["member"]);
    await expect(directLink).toBeVisible();
    const downloading = member.waitForEvent("download");
    await directLink.click();
    const download = await downloading;
    expect((await readFile(await download.path())).subarray(0, 5).toString()).toBe("%PDF-");

    const retry = await submitReview(member, "Actualizar valoracion");
    expect(retry.diplomaReady).toEqual(["member"]);
    expect(retry.feedbackResponses).toHaveLength(1);
    await expect(directLink).toBeVisible();
    await member.reload();
    await member.locator("#nav").getByRole("button", { name: "Mis certificados", exact: true }).click();
    const diploma = member.locator("#mainPanel article.table-card").filter({ hasText: "Encuesta de detectores QA" });
    await expect(diploma.getByRole("link", { name: "Descargar PDF", exact: true })).toBeVisible();
    expect((await member.request.get(pdfPath("member"))).status()).toBe(200);

    const external = await openReview("external");
    const blocked = await submitReview(external, "Enviar valoracion");
    expect(blocked.feedbackResponses).toHaveLength(1);
    expect(blocked.diplomaReady).toEqual([]);
    await expect(external.getByRole("link", { name: "Descargar diploma (PDF)", exact: true })).toHaveCount(0);
    expect((await external.request.get(pdfPath("external"))).status()).toBe(403);
    expect((await external.request.get(pdfPath("member"))).status()).toBe(403);
    const checked = await submitReview(external, "Comprobar diploma");
    expect(checked.diplomaReady).toEqual([]);
    expect(checked.feedbackResponses).toEqual(blocked.feedbackResponses);

    const admin = await openAs(browser, campus, "admin");
    pages.push(admin);
    const before = await (await admin.request.get(`${campus.baseURL}/api/state`)).json();
    const recorded = await admin.request.patch(
      `${campus.baseURL}/api/courses/${courseId}/members/external/academic`,
      { data: { attendance: 100, evaluation: "Apto" } }
    );
    expect(recorded.status()).toBe(200);
    expect((await recorded.json()).generated).toBe(true);
    expect((await external.request.get(pdfPath("external"))).status()).toBe(200);
    const after = await (await admin.request.get(`${campus.baseURL}/api/state`)).json();
    expect(after.courses.find(course => course.id === courseId).feedbackResponses)
      .toEqual(before.courses.find(course => course.id === courseId).feedbackResponses);
    expect(after.emailOutbox).toEqual([]);
    expect(after.courses.find(course => course.id === "prior-qa").diplomaReady).toEqual([]);
    expect(after.courses.find(course => course.id === "unrelated-qa").diplomaReady).toEqual([]);

    const prior = await openReview("member", "prior-qa", true);
    expect((await prior.request.get(pdfPath("member", "prior-qa"))).status()).toBe(403);
    const previous = await submitReview(prior, "Comprobar diploma", "prior-qa");
    expect(previous.diplomaReady).toEqual(["member"]);
    expect(previous.feedbackResponses).toEqual(after.courses.find(course => course.id === "prior-qa").feedbackResponses);
    await expect(prior.getByRole("link", { name: "Descargar diploma (PDF)", exact: true })).toBeVisible();
    expect((await prior.request.get(pdfPath("member", "prior-qa"))).status()).toBe(200);
    expect((await prior.request.get(pdfPath("member", "unrelated-qa"))).status()).toBe(403);
  } finally {
    await Promise.allSettled(pages.map(page => page.context().close()));
    await campus.close();
  }
});

test("preferencias personales dentro del perfil, sin acceso lateral ni eventos duplicados", async ({ browser }) => {
  const campus = await createCampus();
  let context;
  try {
    const page = await openAs(browser, campus, "limited");
    context = page.context();
    await expect(page.locator("aside #v13PreferencesOpen")).toHaveCount(0);
    const button = page.locator("#mainPanel #v13PreferencesOpen");
    await expect(button).toBeVisible();
    let reads = 0;
    page.on("request", request => {
      if (request.url().endsWith("/api/v1.3/preferences") && request.method() === "GET") reads++;
    });
    for (let i = 0; i < 2; i++) {
      await button.click();
      await expect(page.locator('#v13PreferencesForm button[type="submit"]')).toBeEnabled();
      await page.locator("#v13PreferencesClose").click();
    }
    expect(reads).toBe(2);
    await button.click();
    await expect(page.locator('#v13PreferencesForm button[type="submit"]')).toBeEnabled();
    await page.locator("#v13ShirtSize").selectOption("L");
    await page.locator("#v13DiplomaLanguage").selectOption("es-va");
    await page.locator('#v13PreferencesForm button[type="submit"]').click();
    await expect(page.locator("#v13PreferencesStatus")).toContainText("guardadas correctamente");
    await page.reload();
    await page.locator("#mainPanel #v13PreferencesOpen").click();
    await expect(page.locator("#v13ShirtSize")).toHaveValue("L");
    await expect(page.locator("#v13DiplomaLanguage")).toHaveValue("es-va");
  } finally {
    await context?.close();
    await campus.close();
  }
});

test("la navegación aplica los accesos de socio, externo, cuota pendiente y administración", async ({ browser }) => {
  const campus = await createCampus();
  const contexts = [];
  try {
    const external = await openAs(browser, campus, "external");
    contexts.push(external.context());
    await expect(external.locator("#nav").getByRole("button", { name: "Grupos internos" })).toHaveCount(0);
    await expect(external.locator("#nav").getByRole("button", { name: "Zona Test" })).toHaveCount(0);
    await expect(external.locator("#mainPanel").getByText(noticeTitle)).toHaveCount(0);
    await expect(external.locator("#mainPanel").getByText("Jornada para socios QA")).toHaveCount(0);
    await expect(external.locator("#mainPanel").getByText("1 curso(s) con inscripción abierta")).toBeVisible();
    expect((await external.request.get(`${campus.baseURL}/api/course-finance`)).status()).toBe(403);

    const limited = await openAs(browser, campus, "limited");
    contexts.push(limited.context());
    await expect(limited.locator("#mainPanel").getByRole("heading", { name: "Mi perfil", exact: true })).toBeVisible();
    await expect(limited.locator("#nav").getByRole("button")).toHaveCount(1);
    await expect(limited.locator("#memberQuickNav")).toBeHidden();

    const admin = await openAs(browser, campus, "admin");
    contexts.push(admin.context());
    await expect(admin.locator("#courseFinanceNavButton")).toBeVisible();
    await expect(admin.locator("#memberQuickNav")).toBeHidden();
    await admin.locator("#roleSwitcher").selectOption("member-self");
    await expect(admin.locator("#mainPanel").getByRole("heading", { name: "Mi aula", exact: true })).toBeVisible();
    await expect(admin.locator("#courseFinanceNavButton")).toHaveCount(0);
    await admin.locator("#roleSwitcher").selectOption("admin");
    await expect(admin.locator("#courseFinanceNavButton")).toBeVisible();
  } finally {
    await Promise.all(contexts.map((context) => context.close()));
    await campus.close();
  }
});

test("medición del guardado de Apto en la ficha de asistencia", async ({ browser }) => {
  const baseline = process.env.IZ_ACADEMIC_SPEED_BASELINE === "1";
  const campus = await createCampus({ speedFixture: true });
  let page, releaseTeaching;
  const samples = [];
  try {
    page = await openAs(browser, campus, "admin");
    await page.locator("#nav").getByRole("button", { name: "Campus", exact: true }).click();
    await page.locator('[data-course-card-id="history-qa"]').getByRole("button", { name: "Gestionar curso" }).click();
    await page.locator("#mainPanel").getByRole("button", { name: "Alumnado", exact: true }).click();
    const open = page.locator('[data-action="open-course-academic"][data-course-id="history-qa"]').first();
    if (!baseline) {
      const teachingGate = new Promise(resolve => { releaseTeaching = resolve; });
      await page.route(url => url.pathname === "/api/courses/history-qa/teaching", async route => {
        await teachingGate;
        await route.fallback();
      });
    }
    await open.click();
    const panel = page.locator("#courseAcademicPanel");
    if (!baseline) await expect(panel).toContainText("Cargando documentación");
    const row = panel.locator('[data-academic-student="member"]');
    await expect(row).toContainText("75% · Pendiente");

    const inScope = request => /^\/api\/(courses\/history-qa\/members\/member\/academic|state|storage)$/.test(new URL(request.url()).pathname);
    const starts = new Map();
    const network = [];
    let measuring = false;
    page.on("request", request => {
      if (measuring && inScope(request)) starts.set(request, performance.now());
    });
    page.on("response", response => {
      if (!starts.has(response.request())) return;
      network.push({ response, ms: Math.round(performance.now() - starts.get(response.request())) });
      starts.delete(response.request());
    });
    // Model a slow global-state refresh while leaving the academic PATCH and storage timings real.
    await page.route(/\/api\/state(?:\?|$)/, async route => {
      if (measuring) await new Promise(resolve => setTimeout(resolve, 1200));
      await route.fallback();
    });
    for (const [index, evaluation] of ["Apto", "No apto", "Apto"].entries()) {
      if (baseline) {
        await row.locator("summary").click();
        await row.locator("[data-academic-evaluation]").selectOption(evaluation);
      }
      const result = page.waitForResponse(response => inScope(response.request()) && response.request().method() === "PATCH");
      const action = row.getByRole("button", { name: baseline ? "Guardar ajuste" : evaluation, exact: true });
      const began = performance.now();
      measuring = true;
      await action.click();
      const confirmation = await result;
      expect(confirmation.status()).toBe(200);
      await expect(row).toContainText("75% · " + evaluation);
      await expect(row.getByRole("button", { name: "Asistió", exact: true })).toBeEnabled();
      const visibleMs = Math.round(performance.now() - began);
      measuring = false;
      const requests = network.splice(0);
      samples.push({ index, visibleMs, requests: await Promise.all(requests.map(async ({ response, ms }) => ({
        method: response.request().method(), path: new URL(response.url()).pathname, ms, bytes: (await response.body()).length
      }))) });
      expect(samples.at(-1).requests.filter(request => request.method === "PATCH")).toHaveLength(1);
      const requestsTo = path => samples.at(-1).requests.filter(request => request.path === path).length;
      if (baseline) {
        expect(requestsTo("/api/state")).toBeGreaterThan(0);
        expect(requestsTo("/api/storage")).toBeGreaterThan(0);
      } else {
        expect(requestsTo("/api/state")).toBe(0);
        expect(requestsTo("/api/storage")).toBe(0);
      }
    }
    console.log("[ACADEMIC SPEED]", JSON.stringify({ baseline, samples }));

    if (!baseline) {
      // All three saves completed even while the separate teaching request was held.
      await expect(panel).toContainText("Cargando documentación");
      releaseTeaching();
      await expect(panel.getByRole("heading", { name: "Documentación del curso" })).toBeVisible();

      // The response can be lost after the write; read the actual grades instead of blindly resending.
      const lost = new RegExp("/api/courses/history-qa/members/member/academic");
      let sent = 0;
      await page.route(lost, async route => {
        if (route.request().method() !== "PATCH") return route.fallback();
        sent++;
        const response = await route.fetch();
        expect(response.status()).toBe(200);
        await route.abort("connectionreset");
      });
      await row.getByRole("button", { name: "No apto", exact: true }).click();
      await expect(panel.getByRole("status")).toContainText("Actualiza el alumnado");
      await expect(row.getByRole("button", { name: "No apto", exact: true })).toBeDisabled();
      await panel.getByRole("button", { name: "Actualizar alumnado", exact: true }).click();
      await expect(row).toContainText("75% · No apto");
      await expect(row.getByRole("button", { name: "Apto", exact: true })).toBeEnabled();
      expect(sent).toBe(1);
      await page.unroute(lost);
      await row.getByRole("button", { name: "Asistió", exact: true }).click();
      await expect(row).toContainText("100% · No apto");
      const secondRow = panel.locator('[data-academic-student="external"]');
      await expect(secondRow).toContainText("50% · Pendiente");

      const bulkRequest = response => new URL(response.url()).pathname === "/api/courses/history-qa/academic" &&
        response.request().method() === "PATCH";
      page.once("dialog", async dialog => {
        expect(dialog.message()).toContain("No modifica la asistencia");
        await dialog.accept();
      });
      const passAll = page.waitForResponse(bulkRequest);
      await panel.getByRole("button", { name: "Marcar Apto a todos", exact: true }).click();
      expect((await passAll).request().postDataJSON()).toEqual({ evaluation: "Apto" });
      await expect(secondRow).toContainText("50% · Apto");

      page.once("dialog", async dialog => {
        expect(dialog.message()).toContain("No cambia la evaluación");
        await dialog.accept();
      });
      const markAll = page.waitForResponse(bulkRequest);
      await panel.getByRole("button", { name: "Marcar asistencia a todos", exact: true }).click();
      expect((await markAll).request().postDataJSON()).toEqual({ attendance: 100 });
      await expect(secondRow).toContainText("100% · Apto");

      // Start with a stale evaluation in the first administrator's open adjustment.
      const memberPath = `${campus.baseURL}/api/courses/history-qa/members/member/academic`;
      expect((await page.request.patch(memberPath, { data: { evaluation: "Pendiente" } })).status()).toBe(200);
      await panel.getByRole("button", { name: "Actualizar alumnado", exact: true }).click();
      await expect(row).toContainText("100% · Pendiente");

      await row.locator("summary").click();
      await row.locator("[data-academic-attendance]").fill("80");
      await secondRow.locator("summary").click();
      await secondRow.locator("[data-academic-attendance]").fill("85");

      const secondAdmin = await openAs(browser, campus, "admin");
      try {
        expect((await secondAdmin.request.patch(memberPath, { data: { evaluation: "Apto" } })).status()).toBe(200);
      } finally {
        await secondAdmin.context().close();
      }
      const advanced = page.waitForResponse(response => response.url().startsWith(memberPath) &&
        response.request().method() === "PATCH");
      await row.getByRole("button", { name: "Guardar ajuste", exact: true }).click();
      expect((await advanced).request().postDataJSON()).toEqual({ attendance: "80" });
      await expect(row).toContainText("80% · Apto");
      await expect(secondRow.locator("[data-academic-attendance]")).toHaveValue("85");
      await expect(secondRow.getByRole("button", { name: "Guardar ajuste", exact: true })).toBeVisible();
      const last = await (await page.request.get(`${campus.baseURL}/api/courses/history-qa/academic`)).json();
      expect(last.students.find(student => student.id === "external").attendance).toBe(100);
    }
  } finally {
    releaseTeaching?.();
    await page?.context().close();
    await campus.close();
  }
});

for (const width of [360, 390, 1440]) {
  test("aula: siguiente paso y Material sin desbordamiento a " + width + " px", async ({ browser }, testInfo) => {
    const externalAttendance = width === 360 ? null : 0;
    const campus = await createCampus({ reviewDiplomas: true, externalMissingDni: true, externalAttendance });
    let page;
    try {
      page = await openAs(browser, campus, "external", { viewport: { width, height: 900 }, isMobile: width < 600, hasTouch: width < 600 });
      const panel = page.locator("#mainPanel");
      if (width < 600) await page.getByRole("button", { name: "Abrir menú principal" }).click();
      await page.locator("#nav").getByRole("button", { name: "Campus", exact: true }).click();
      await panel.getByRole("button", { name: /^Historial/ }).click();
      await panel.locator('[data-course-card-id="history-qa"]').getByRole("button", { name: "Entrar al aula" }).click();
      const card = panel.getByRole("region", { name: "Qué te toca ahora" });
      await expect(card).toContainText("Responde la encuesta");
      await expect(card.locator(".learner-pending li")).toContainText(["Encuesta", "DNI o NIE", "Asistencia mínima"]);
      await expect(card).toContainText("Lo gestiona el instructor");
      if (externalAttendance == null) {
        await expect(card).toContainText("El instructor aún no ha registrado la asistencia");
        await expect(card).not.toContainText("Asistencia registrada: 0 %");
      } else {
        await expect(card).toContainText("Asistencia registrada: 0 %");
      }
      const statePath = campus.baseURL + "/api/state";
      const scoped = await (await page.request.get(statePath)).json();
      const attendance = state => state.courses.find(course => course.id === "history-qa").attendance;
      const expectedAttendance = externalAttendance == null ? {} : { external: 0 };
      expect(attendance(scoped)).toEqual(expectedAttendance);
      attendance(scoped).external = 100;
      const ignoredAcademicChange = await page.request.post(statePath, { data: scoped });
      expect(ignoredAcademicChange.status()).toBe(200);
      expect(attendance(await (await page.request.get(statePath)).json())).toEqual(expectedAttendance);
      await expect(card).not.toContainText("Curso al día");
      const survey = card.getByRole("button", { name: "Ir a valoración" });
      const material = panel.getByRole("group", { name: "Secciones del aula" }).getByRole("button", { name: "Material", exact: true });
      for (const button of [survey, material]) {
        await expect(button).toBeVisible();
        expect((await button.boundingBox())?.height).toBeGreaterThanOrEqual(44);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
      await survey.click();
      const form = panel.locator("#courseFeedbackForm");
      await expect(form).toBeVisible();
      await form.getByRole("button", { name: "Enviar valoracion", exact: true }).click();
      await expect(card).toContainText("Falta registrar tu DNI o NIE");
      await expect(card).toContainText("Contacta con la organización");
      await expect(card.getByRole("button", { name: /ficha|socio/i })).toHaveCount(0);
      await material.click();
      await expect(material).toHaveAttribute("aria-pressed", "true");
      await expect(panel.getByRole("heading", { name: "Material del curso" })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
      await testInfo.attach("Aula con datos sintéticos, " + width + " px", {
        body: await panel.locator(".learner-aula-shell").screenshot(), contentType: "image/png"
      });
    } finally {
      await page?.context().close();
      await campus.close();
    }
  });
}

for (const width of [360, 390]) {
  test(`duplicar curso desde el catálogo sin publicar ni copiar expedientes (${width}px)`, async ({ browser }) => {
    const campus = await createCampus({ duplicationFixture: true });
    const pages = [];
    try {
      const admin = await openAs(browser, campus, "admin", { viewport: { width, height: 900 }, isMobile: true, hasTouch: true });
      pages.push(admin);
      await admin.getByRole("button", { name: "Abrir menú principal" }).click();
      await admin.locator("#nav").getByRole("button", {name: "Campus", exact: true}).click();
      const card = admin.locator('[data-course-card-id="history-qa"]');
      const duplicate = card.getByRole("button", { name: "Duplicar curso", exact: true });
      await expect(duplicate).toBeVisible();
      const box = await duplicate.boundingBox();
      expect(box.x + box.width).toBeLessThanOrEqual(width);
      let body;
      await admin.route("**/api/courses", async route => {
        if (route.request().method() !== "POST") return route.continue();
        body = route.request().postDataJSON();
        const response = await route.fetch();
        expect(response.status()).toBe(201);
        await route.abort("failed");
      });
      admin.once("dialog", dialog => dialog.accept());
      await duplicate.click();
      await expect(admin.locator("#syncStatus")).toContainText("No se pudo confirmar");
      await admin.unroute("**/api/courses");
      let response;
      if (width === 390) {
        // Fresh document in the same tab, without carrying JS globals across.
        await admin.reload({ waitUntil: "domcontentloaded", timeout: 10000 });
        const savedRequestId = await admin.evaluate(() => sessionStorage.getItem("course-duplicate:account-admin:history-qa"));
        expect(savedRequestId).toBe(body.requestId);
        response = await admin.request.post(campus.baseURL + "/api/courses", { data: { ...body, requestId: savedRequestId } });
      } else {
        admin.once("dialog", dialog => dialog.accept());
        const posted = admin.waitForResponse(item => item.url().endsWith("/api/courses") && item.request().method() === "POST");
        await duplicate.click();
        response = await posted;
        expect(response.request().postDataJSON()).toEqual(body);
      }
      const { course: { id }, message } = await response.json();
      expect(message).toContain("Revisa las fechas y los enlaces pegados en el texto antes de publicar");
      const state = await (await admin.request.get(campus.baseURL + "/api/state")).json();
      const draft = state.courses.find(course => course.id === id);
      expect(state.courses.filter(course => course.id.startsWith("course-copy-"))).toHaveLength(1);
      expect(draft).toMatchObject({ status: "Planificacion", startDate: "", endDate: "", enrollmentClosesAt: "",
        accessScope: "public", summary: "Programa: https://example.test/guia-en-texto", certificateContents: ["Contenido original"], enrolledIds: [], enrollmentSubmissions: [],
        attendance: {}, evaluations: {}, diplomaReady: [], mailsSent: [], feedbackResponses: [] });
      expect(draft.resources).toHaveLength(1);
      expect(draft.resources[0]).toMatchObject({ label: "Guía interna", visibility: "interno" });
      expect(draft.resources[0].url).toContain(id);
      expect(await (await admin.request.get(campus.baseURL + draft.resources[0].url)).text()).toBe("QA");
      expect(state.courses.find(course => course.id === "history-qa")).toMatchObject({ attendance: { member: 100 }, diplomaReady: ["member"] });
      const publicCourses = await (await admin.request.get(campus.baseURL + "/api/public-campus/courses")).text();
      expect(publicCourses).not.toContain(id);

      const member = await openAs(browser, campus, "member");
      pages.push(member);
      const copiedState = await (await member.request.get(campus.baseURL + "/api/state")).text();
      expect(copiedState).not.toContain(id);
      expect((await member.request.post(campus.baseURL + "/api/courses", { data: body })).ok()).toBe(false);
      expect((await member.request.get(campus.baseURL + draft.resources[0].url)).ok()).toBe(false);
      const teachingUrl = campus.baseURL + "/api/courses/" + id + "/teaching";
      const { version } = await (await admin.request.get(teachingUrl)).json();
      expect((await admin.request.patch(teachingUrl, { data: { action: "remove-resource", id: draft.resources[0].id, version } })).ok()).toBe(true);
      expect((await admin.request.get(campus.baseURL + draft.resources[0].url)).status()).toBe(404);
      expect(await (await admin.request.get(campus.baseURL + "/api/courses/history-qa/teaching/resources/original-doc")).text()).toBe("QA");

    } finally {
      await Promise.all(pages.map(page => page.context().close()));
      await campus.close();
    }
  });
}

test("instructor móvil distingue asistencia pendiente, ausencia y corrección tras recargar", async ({ browser }) => {
  const campus = await createCampus({ teacher: true });
  let page;
  try {
    page = await openAs(browser, campus, "member", { viewport: { width: 360, height: 800 }, isMobile: true, hasTouch: true });
    const roster = page.locator('[data-action="open-course-academic"][data-course-id="public-qa"]');
    await page.locator('#mainPanel button[data-action="open-member-campus-mode"][data-mode="courses"]').click();
    await roster.click();
    const row = page.locator('[data-academic-student="external"]');
    const button = name => row.getByRole("button", { name, exact: true });
    await expect(row).toContainText("Sin registrar · Pendiente");
    await expect(button("No asistió")).toHaveAttribute("aria-pressed", "false");
    for (const name of ["No apto", "No asistió", "Asistió"]) {
      expect((await button(name).boundingBox()).height).toBeGreaterThanOrEqual(44);
      await button(name).click();
      await expect(button(name)).toHaveAttribute("aria-pressed", "true");
      if (name === "No apto") await expect(row).toContainText("Sin registrar · No apto");
      if (name === "No asistió") await expect(row).toContainText("0% · No apto");
    }
    await page.reload();
    await roster.click();
    await expect(row).toContainText("100% · No apto");
    await expect(button("No asistió")).toHaveAttribute("aria-pressed", "false");
    await expect(button("No apto")).toHaveAttribute("aria-pressed", "true");
    await expect(button("Validar cierre")).toBeDisabled();
    expect(await row.evaluate(node => node.getBoundingClientRect().right <= innerWidth + 1)).toBe(true);
  } finally {
    await page?.context().close();
    await campus.close();
  }
});
