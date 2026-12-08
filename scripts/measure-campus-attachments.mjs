import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { once } from "node:events";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

const repo = resolve(process.argv[2] || ".");
const size = Number(process.argv[3] || 25_000_000);
assert.ok([20_000_000, 25_000_000].includes(size));
const root = mkdtempSync(join(tmpdir(), "iz-attachment-capacity-"));
const source = join(root, "source");
const password = randomUUID();
const email = "capacity-qa@example.test";
const seed = JSON.parse(readFileSync(join(repo, "data/qa-private-seed.json"), "utf8"));
seed.accounts = [{ id: "capacity-admin", role: "admin", name: "Capacity QA", email, password }];
seed.courses = [{ id: "capacity-course", title: "Capacity QA", status: "Cerrado", resources: [] }];
const module = { id: "capacity-module", title: "Capacity QA", documents: [], practiceSheets: [], videos: [], links: [] };
seed.campusGroups = [{ id: "capacity-group", title: "Capacity QA", modules: [module] }];
const seedPath = join(root, "seed.json");
writeFileSync(seedPath, JSON.stringify(seed));
const listener = createServer().listen(0, "127.0.0.1");
await once(listener, "listening");
const port = listener.address().port;
await new Promise(resolve => listener.close(resolve));
const base = `http://127.0.0.1:${port}`;
const groupPath = "/api/campus-groups/capacity-group";
const teachingPath = "/api/courses/capacity-course/teaching";
const downloads = [];
let server, sampler, cookie;
let peakRssKiB = 0;
const hash = bytes => createHash("sha256").update(bytes).digest("hex");

async function start(dir) {
  server = spawn(process.execPath, ["server-entry.js"], {
    cwd: repo, stdio: "ignore",
    env: { PATH: process.env.PATH, NODE_ENV: "test", HOST: "127.0.0.1", PORT: String(port), TZ: "Europe/Madrid",
      IZ_BASE_URL: base, IZ_DATA_DIR: dir, IZ_DEFAULT_STATE_PATH: seedPath, DATABASE_URL: "",
      IZ_QA_ISOLATED: "true", IZ_EMAIL_ENABLED: "false", AUTOMATION_INTERVAL_MS: "86400000",
      IZ_AUTOMATIC_BACKUP_INTERVAL_MS: "0", IZ_MAX_AUTOMATIC_BACKUPS: "1" }
  });
  sampler = setInterval(sampleRss, 25);
  for (let attempt = 0; attempt < 300; attempt++) {
    assert.equal(server.exitCode, null, "Isolated server exited");
    try { if ((await fetch(base + "/healthz")).ok) return; } catch {}
    await delay(100);
  }
  throw new Error("Isolated server did not start");
}

function sampleRss() {
  const statusPath = `/proc/${server.pid}/status`;
  if (!existsSync(statusPath)) return;
  const match = readFileSync(statusPath, "utf8").match(/^VmRSS:\s+(\d+)/m);
  if (match) peakRssKiB = Math.max(peakRssKiB, Number(match[1]));
}

async function stop() {
  clearInterval(sampler);
  if (server?.exitCode === null && server.signalCode === null) {
    const exited = once(server, "exit");
    server.kill();
    await exited;
  }
}

async function request(path, { method = "GET", body, status = 200, authorization = cookie, binary = false } = {}) {
  const url = new URL(path, base);
  assert.equal(url.origin, base, "Benchmark requests are loopback-only");
  const started = performance.now();
  const response = await fetch(url, { method, headers: { Cookie: authorization || "", "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(45_000) });
  assert.equal(response.status, status, `${method} ${url.pathname}`);
  const result = binary ? Buffer.from(await response.arrayBuffer()) : await response.json();
  sampleRss();
  return { result, ms: Math.round(performance.now() - started), cookie: response.headers.getSetCookie().map(value => value.split(";")[0]).join("; ") };
}

async function login(includeAdminState = false) {
  const response = await request("/api/login", { method: "POST", body: { email, password, includeAdminState }, authorization: "" });
  cookie = response.cookie;
  return response;
}

function fixture(index) {
  const bytes = Buffer.alloc(size, 65 + index);
  return { sha: hash(bytes), attachment: { name: `capacity-${index}.txt`, size, type: "text/plain", contentBase64: bytes.toString("base64") } };
}

async function verify({ path, sha }) {
  const { result, ms } = await request(path, { binary: true });
  assert.equal(result.length, size);
  assert.equal(hash(result), sha);
  return ms;
}

function footprint(stage, times) {
  const length = path => existsSync(path) ? statSync(path).size : 0;
  console.log(JSON.stringify({ stage, size, sampledPeakRssKiB: peakRssKiB, ...times,
    stateBytes: length(join(source, "state.json")), sqliteBytes: length(join(source, "campus.db")),
    walBytes: length(join(source, "campus.db-wal")),
    backupBytes: readdirSync(join(source, "backups")).reduce((total, name) => total + length(join(source, "backups", name)), 0) }));
}

try {
  await start(source);
  await login();
  const journeyStart = performance.now();
  for (const index of [0, 1]) {
    const { attachment, sha } = fixture(index);
    const uploaded = await request(groupPath + "/documents", { method: "POST", status: 201,
      body: { moduleId: module.id, title: attachment.name, attachment } });
    const params = new URLSearchParams({ groupId: "capacity-group", moduleId: module.id, category: "documents", entryId: uploaded.result.id, download: "1" });
    const entry = { path: "/api/campus-groups/attachment?" + params, sha };
    downloads.push(entry);
    const downloadMs = await verify(entry);
    footprint(index === 0 ? "one" : "two", { uploadMs: uploaded.ms, downloadMs, wallMs: Math.round(performance.now() - journeyStart) });
  }

  let { result: teaching } = await request(teachingPath);
  const teachingTimes = [];
  for (const index of [2, 3]) {
    const { attachment, sha } = fixture(index);
    const uploaded = await request(teachingPath, { method: "PATCH",
      body: { action: "resource", version: teaching.version, title: attachment.name, attachment } });
    teaching = uploaded.result;
    const entry = { path: teaching.resources.at(-1).url, sha };
    downloads.push(entry);
    teachingTimes.push([uploaded.ms, await verify(entry)]);
  }

  const anonymousMs = [];
  for (const [path, status] of [["/api/public-campus/courses", 200], ["/api/auth/me", 401], ["/api/session", 200], ["/api/state", 401], ["/api/session", 200]]) {
    anonymousMs.push((await request(path, { status, authorization: "" })).ms);
  }
  const loginResponse = await login(true);
  const stateFromLogin = Boolean(loginResponse.result.state);
  const stateResponse = stateFromLogin ? loginResponse : await request("/api/state");
  const storageMs = stateFromLogin ? 0 : (await request("/api/storage")).ms;
  const group = (stateResponse.result.state || stateResponse.result).campusGroups.find(item => item.id === "capacity-group");
  const { attachment, sha } = fixture(4);
  group.modules[0].practiceSheets.push({ id: "capacity-practice", title: attachment.name, attachment });
  const practice = await request(groupPath, { method: "PUT", body: { group } });
  const entry = { path: practice.result.group.modules[0].practiceSheets[0].attachment.transportUrl, sha };
  downloads.push(entry);
  const practiceDownloadMs = await verify(entry);
  const concurrentStart = performance.now();
  const concurrentDownloadMs = await Promise.all([verify(downloads[0]), verify(entry)]);
  const concurrentWallMs = Math.round(performance.now() - concurrentStart);
  footprint("accumulated", { wallMs: Math.round(performance.now() - journeyStart),
    teachingTimes, anonymousMs, loginMs: loginResponse.ms, adminStateMs: stateFromLogin ? 0 : stateResponse.ms,
    storageMs, practiceUploadMs: practice.ms, practiceDownloadMs, concurrentDownloadMs, concurrentWallMs });

  const destination = join(root, "restored");
  mkdirSync(destination);
  const latest = readdirSync(join(source, "backups")).sort().at(-1);
  cpSync(join(source, "backups", latest), join(destination, "state.json"));
  await stop();
  await start(destination);
  await login();
  for (const download of downloads) await verify(download);
  console.log(JSON.stringify({ stage: "restored", verifiedHashes: downloads.length }));
} finally {
  await stop();
  rmSync(root, { force: true, recursive: true });
}
