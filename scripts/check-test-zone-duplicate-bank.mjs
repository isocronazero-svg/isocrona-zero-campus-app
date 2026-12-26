import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildImportPlan } from "./import-test-zone-questions.mjs";

// Valida que no exista ningún enunciado duplicado (normalizado) entre todos los
// CSV maestros de Test Zone: IVASPE y temario común, incluidos los bloques diarios.
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const testZoneDir = path.join(repoRoot, "data", "test-zone");
const files = [];

function collect(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) collect(fullPath);
    else if (entry.isFile() && entry.name.endsWith(".csv") && !entry.name.startsWith("_")) files.push(fullPath);
  }
}

collect(testZoneDir);
files.sort();

const seen = [];
const summary = [];
let total = 0;

for (const filePath of files) {
  const relativePath = path.relative(repoRoot, filePath).replaceAll("\\", "/");
  const plan = buildImportPlan(readFileSync(filePath, "utf8"), seen);
  assert.equal(plan.errors.length, 0, `${relativePath}: errores de importación (${JSON.stringify(plan.errors.slice(0, 3))})`);
  assert.equal(plan.duplicates.length, 0,
    `${relativePath}: enunciado duplicado en el banco (${JSON.stringify(plan.duplicates.map((item) => item.prompt).slice(0, 5))})`);
  assert.equal(plan.imported.length, 25, `${relativePath}: debe contener exactamente 25 preguntas`);
  for (const question of plan.imported) {
    assert.equal(new Set(question.options).size, 4, `${relativePath}: las cuatro opciones deben ser distintas`);
    assert.ok(question.options.every((option) => String(option || "").trim()), `${relativePath}: opción vacía`);
  }
  seen.push(...plan.imported);
  total += plan.imported.length;
  summary.push(`${relativePath}: ${plan.imported.length}`);
}

console.log(`Test Zone duplicate bank check passed: ${files.length} CSV, ${total} preguntas, 0 enunciados duplicados (normalizados).`);
summary.forEach((line) => console.log(`- ${line}`));
