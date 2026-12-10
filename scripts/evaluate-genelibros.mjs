// GeneLibros: evaluación objetiva del código (0 llamadas a LLM, 0 red).
// Uso:  node scripts/evaluate-genelibros.mjs [--json] [--agents]
// Salida: tabla de puntuación por área, agentes y skills, colas, y qué checks fallan.
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

const ROOT = process.cwd();
const args = new Set(process.argv.slice(2));
const IGNORE = new Set(["node_modules", ".git", "dist", ".vercel", ".research-cache", ".salvage", "exports", "reports", "coverage"]);

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (IGNORE.has(e.name) || e.name.startsWith(".genelibros-")) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}
const rel = (p) => path.relative(ROOT, p).split(path.sep).join("/");
import { spawnSync as _sp } from "node:child_process";
// Preferimos lo que git considera parte del repo (rastreado o sin ignorar); si no hay git, recorremos el disco.
function repoFiles() {
  const r = _sp("git", ["ls-files", "-co", "--exclude-standard"], { cwd: ROOT, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) return null;
  return r.stdout.split("\n").filter(Boolean).filter((f) => fs.existsSync(path.join(ROOT, f)));
}
const gitFiles = repoFiles();
const files = (gitFiles || walk(ROOT).map(rel)).filter((f) => !/^\.hardening-backups\//.test(f));
const localOnlySecrets = gitFiles ? walk(ROOT).map(rel).filter((f) => /(^|\/)\.env(\.|$)/.test(f) && !/example|sample|template/.test(f) && !gitFiles.includes(f)) : [];
const read = (f) => { try { return fs.readFileSync(path.join(ROOT, f), "utf8"); } catch { return ""; } };
const exists = (f) => fs.existsSync(path.join(ROOT, f));
const isCode = (f) => /\.(ts|tsx)$/.test(f) && !f.endsWith(".d.ts");
const codeFiles = files.filter(isCode);
const runtimeFiles = codeFiles.filter((f) => !f.startsWith("scripts/") && !f.startsWith("tests/") && !f.startsWith("src/lib/brain/"));
const pkg = JSON.parse(read("package.json") || "{}");
const scripts = pkg.scripts || {};

/* ---------- Métricas de código ---------- */
const loc = (f) => read(f).split("\n").length;
const sizes = codeFiles.map((f) => [f, loc(f)]).sort((a, b) => b[1] - a[1]);
const totalLoc = sizes.reduce((s, [, n]) => s + n, 0);
const anyCount = codeFiles.reduce((s, f) => s + (read(f).match(/:\s*any\b|\bas any\b|<any>/g) || []).length, 0);
const tsNoCheck = codeFiles.filter((f) => /@ts-nocheck/.test(read(f))).length;

const rootScripts = files.filter((f) => /^scripts\/[^/]+$/.test(f));
const isPatchName = (f) => /^scripts\/(patch|fix)-/i.test(f) && !/-tests?\.mjs$/i.test(f);
const patchScripts = rootScripts.filter(isPatchName);
const archivedPatches = files.filter((f) => f.startsWith("scripts/archive/"));
const patchesInRunChains = Object.entries(scripts).filter(([, v]) => /scripts\/(patch|fix)-/i.test(String(v)) && !/-tests?\.mjs/i.test(String(v).split("&&")[0]) ).map(([k]) => k);
const patchesInRuntimeChains = Object.entries(scripts).filter(([k, v]) => /(:dev|:worker|:run|:finish)$/.test(k) && /scripts\/(patch|fix)-/i.test(String(v))).map(([k]) => k);

/* ---------- Agentes y skills ---------- */
const registrySrc = read("src/lib/brain/agent-registry.ts");
const catalog = [];
const re = /\b(ready|planned)\(\s*"([A-Z_0-9]+)"\s*,\s*"([A-Z_]+)"\s*,\s*"([^"]*)"\s*,\s*\[([^\]]*)\]\s*(?:,\s*"([A-Z]+)")?/g;
for (let m; (m = re.exec(registrySrc)); ) {
  const caps = [...m[5].matchAll(/"([^"]+)"/g)].map((x) => x[1]);
  const opts = registrySrc.slice(m.index, m.index + 600).split(/\n  \),?\n/)[0];
  catalog.push({
    id: m[2], family: m[3], status: m[1] === "ready" ? "READY" : "PLANNED", skills: caps,
    modelClass: m[6] || "DEEP", parallel: /canRunParallel:\s*true/.test(opts), research: /requiresResearch:\s*true/.test(opts),
  });
}
const os4Src = read("src/lib/os4/config.ts");
const os4Agents = [...(os4Src.match(/OS4_AGENT_MODEL_CLASS[^{]*\{([\s\S]*?)\};/)?.[1] || "").matchAll(/^\s*([A-Z_]+):\s*"(FAST|DEEP)"/gm)].map((m) => m[1]);
const runtimeText = runtimeFiles.map((f) => [f, read(f)]);
for (const a of catalog) a.runtimeRefs = runtimeText.filter(([, t]) => t.includes(a.id)).length;
const brainWired = runtimeFiles.some((f) => /from\s+["'][^"']*\/brain(\/|["'])/.test(read(f)));
const harnessImportedBy = (mod) => runtimeFiles.some((f) => !f.startsWith("src/lib/harness/") && new RegExp(`from\\s+["'][^"']*/harness/${mod}(\\.js|\\.ts)?["']`).test(read(f)));
const wired = { pricing: harnessImportedBy("pricing"), ledger: harnessImportedBy("ledger"), "job-state": harnessImportedBy("job-state"), events: harnessImportedBy("events"), mission: harnessImportedBy("mission"), "evidence-contract": harnessImportedBy("evidence-contract") };
const harnessWired = runtimeFiles.some((f) => !f.startsWith("src/lib/harness/") && /from\s+["'][^"']*\/harness(\/|["'])/.test(read(f)));
const byFamily = {};
for (const a of catalog) (byFamily[a.family] ||= []).push(a);
const totalSkills = catalog.reduce((s, a) => s + a.skills.length, 0);
const readyAgents = catalog.filter((a) => a.status === "READY");
const readyExecuted = readyAgents.filter((a) => a.runtimeRefs > 0);

/* ---------- Colas / jobs ---------- */
const sqlFiles = files.filter((f) => f.endsWith(".sql"));
const queues = new Set();
for (const f of sqlFiles) for (const m of read(f).matchAll(/function\s+public\.(\w+?)_claim_job(?:_scoped)?\s*\(/gi)) queues.add(m[1]);
const scopedClaims = sqlFiles.filter((f) => /_claim_job_scoped/.test(read(f))).length;
const trueStates = /BUDGET_PAUSED/.test(sqlFiles.map(read).join("\n")) && /NEEDS_REVIEW/.test(sqlFiles.map(read).join("\n"));

/* ---------- Pruebas ---------- */
const testScripts = rootScripts.filter((f) => /-tests?\.mjs$/.test(f));
const nodeTestFiles = files.filter((f) => /^tests\/.+\.test\.(mjs|ts|js)$/.test(f));
const assertCount = nodeTestFiles.reduce((s, f) => s + (read(f).match(/\bassert\.|\bexpect\(/g) || []).length, 0);
const sqlExecTests = nodeTestFiles.filter((f) => /sql/i.test(f) && /pglite|PGlite|pg\b/.test(read(f)));
// Ejecuta los scripts de prueba heredados (omitir con --fast). Son deterministas y no usan red ni LLM.
const failingLegacy = [];
if (!args.has("--fast")) {
  for (const f of testScripts) {
    const r = spawnSync(process.execPath, [f], { cwd: ROOT, encoding: "utf8", timeout: 90000 });
    if (r.status !== 0) failingLegacy.push(path.basename(f));
  }
}
const npmTest = `${scripts.test || ""} ${scripts["test:unit"] || ""}`;

/* ---------- Seguridad ---------- */
const secretPatterns = [/AIza[0-9A-Za-z_\-]{30,}/, /sk-[A-Za-z0-9]{32,}/, /eyJ[A-Za-z0-9_\-]{20,}\.[A-Za-z0-9_\-]{20,}\./, /service_role["']?\s*[:=]\s*["']eyJ/];
const secretHits = files.filter((f) => !/\.(png|jpg|pdf|webp|lock)$|package-lock/.test(f) && secretPatterns.some((p) => p.test(read(f))));
const envTracked = files.filter((f) => /(^|\/)\.env(\.|$)/.test(f) && !/example|sample|template/.test(f) || /\.tmp-.*env/.test(f));
const rlsFiles = sqlFiles.filter((f) => /enable row level security/i.test(read(f))).length;
const handlers = files.filter((f) => /^src\/server\/vercel-handlers\/.+\.ts$/.test(f));
const authHandlers = handlers.filter((f) => /request-auth|requireUser|authenticate|auth\.getUser\(|x-.*-worker-secret|WORKER_SECRET|rate-limit|checkRateLimit/i.test(read(f)));
const gitignore = read(".gitignore");
const ignoresSecrets = /\.env/.test(gitignore) && /\.tmp-vercel/.test(gitignore);

/* ---------- Costos ---------- */
const harnessDir = files.filter((f) => f.startsWith("src/lib/harness/"));
const hasLedger = harnessDir.some((f) => /ledger/.test(f));
const hasStateMachine = harnessDir.some((f) => /state/.test(f));
const hasMission = harnessDir.some((f) => /mission/.test(f));
const hasEventLog = harnessDir.some((f) => /events?/.test(f));
const os4Runtime = read("src/server/os4-runtime.ts");
const unknownModelZero = /pricing|PRICE|price/i.test(os4Runtime) && !/harness\/(ledger|pricing)/.test(os4Runtime) && !/UNKNOWN_MODEL|DEFAULT_PRICE|fallbackPrice/i.test(os4Runtime);

/* ---------- Operación y docs ---------- */
const readmeLines = read("README.md").split("\n").length;
const nvmrc = exists(".nvmrc") ? read(".nvmrc").trim() : "";
const engines = pkg.engines?.node || "";
const ci = files.filter((f) => f.startsWith(".github/workflows/"));
const archDoc = files.some((f) => /^docs\/(ARCHITECTURE|ARQUITECTURA)/i.test(f));

/* ---------- Checks por área (peso, descripción, cumplido) ---------- */
const C = (w, d, ok, detail = "") => ({ w, d, ok: Boolean(ok), detail });
const areas = {
  "Alcance funcional": [
    C(2, "OS4 con ≥15 etapas", /OS4_STAGE_ORDER/.test(os4Src) && (os4Src.match(/^\s*"[A-Z_]+",$/gm) || []).length >= 15),
    C(2, "≥18 agentes OS4 ejecutables", os4Agents.length >= 18, `${os4Agents.length}`),
    C(2, "Research + Deep Work + Refinery + Provenance presentes", ["research-intelligence", "deep-work", "refinery", "provenance-bibliography"].every((d) => exists(`src/lib/${d}`))),
    C(1, "Exportación PDF/DOCX/EPUB", /pdf/.test(read("api/export.ts")) && /epub/.test(read("api/export.ts"))),
    C(2, "Bibliografía por capítulo sin LLM (Bibliografía Express)", exists("src/lib/bibliography-express/index.ts")),
    C(1, "Skills por agente definidas (≥3 en promedio)", catalog.length && totalSkills / catalog.length >= 3, `${(totalSkills / Math.max(1, catalog.length)).toFixed(1)}`),
  ],
  "Arquitectura y mantenibilidad": [
    C(3, "Ningún script de ejecución (dev/worker/run) reescribe código con patch-*", patchesInRuntimeChains.length === 0, patchesInRuntimeChains.join(", ")),
    C(2, "Scripts patch/fix sueltos en scripts/ ≤ 5 (resto archivado)", patchScripts.length <= 5, `${patchScripts.length}`),
    C(2, "Archivo más grande < 1500 líneas", sizes[0]?.[1] < 1500, `${sizes[0]?.[0]} = ${sizes[0]?.[1]}`),
    C(1, "Uso de any < 1 cada 100 líneas", anyCount / Math.max(1, totalLoc) < 0.01, `${anyCount} / ${totalLoc} líneas`),
    C(2, "Brain/Harness conectado al runtime (no solo scripts)", brainWired || harnessWired),
    C(1, "Documento de arquitectura en docs/", archDoc),
  ],
  "Fiabilidad del harness": [
    C(3, "Reclamo de jobs por ID (scoped) usado por el worker", scopedClaims > 0 && /research_claim_job_scoped/.test(read("src/server/vercel-handlers/research-worker.ts"))),
    C(2, "Estados verdaderos (BUDGET_PAUSED/NEEDS_REVIEW) en SQL", trueStates),
    C(2, "Máquina de estados USADA por el runtime", wired["job-state"]),
    C(1, "Eventos auditables persistidos (tabla + runtime)", wired.events && sqlFiles.some((f) => /harness_events/.test(read(f)))),
    C(2, "Mission controller expuesto en el runtime", wired.mission),
  ],
  "Pruebas": [
    C(2, "Runner real (node --test) conectado a npm test", /--test\b/.test(npmTest) && nodeTestFiles.length > 0, `${nodeTestFiles.length} archivos`),
    C(2, "≥ 40 aserciones en tests de comportamiento", assertCount >= 40, `${assertCount}`),
    C(3, "El SQL se ejecuta en pruebas (Postgres embebido)", sqlExecTests.length > 0),
    C(1, "≥ 30 scripts de prueba heredados", testScripts.length >= 30, `${testScripts.length}`),
    C(3, "Todos los scripts de prueba heredados pasan", !args.has("--fast") && failingLegacy.length === 0, args.has("--fast") ? "omitido (--fast)" : failingLegacy.join(", ")),
    C(2, "CI ejecuta las pruebas", ci.some((f) => /npm (run )?test|node --test|biblio:express:test|harness/.test(read(f)))),
  ],
  "Seguridad": [
    C(3, "Sin secretos ni archivos .env rastreados", secretHits.length === 0 && envTracked.length === 0, [...secretHits, ...envTracked].join(", ")),
    C(1, ".gitignore cubre env y artefactos de Vercel", ignoresSecrets),
    C(2, "RLS en ≥ 8 archivos SQL", rlsFiles >= 8, `${rlsFiles}`),
    C(2, "≥ 80% de handlers con auth/secreto/rate-limit", handlers.length && authHandlers.length / handlers.length >= 0.8, `${authHandlers.length}/${handlers.length}`),
    C(1, "Guard SSRF para fetch externo", exists("src/server/safe-fetch.ts")),
  ],
  "Control de costos": [
    C(1, "Precios del harness usados por el runtime (no 0 para modelos nuevos)", wired.pricing),
    C(2, "Ledger de costos USADO por el runtime", wired.ledger),
    C(3, "Presupuesto en dinero aplicado por el worker (RESEARCH_MAX_USD)", /RESEARCH_MAX_USD/.test(read("src/server/vercel-handlers/research-worker.ts")) && wired.ledger),
    C(2, "Modelo desconocido no cuesta 0 (precio conservador)", hasLedger && /UNKNOWN_MODEL_PRICE/.test(harnessDir.map(read).join("\n"))),
    C(1, "Tope de llamadas por job (Credit Guard)", /RESEARCH_CREDIT_BUDGET_EXHAUSTED/.test(read("src/server/vercel-handlers/research-worker.ts"))),
  ],
  "Calidad factual y bibliografía": [
    C(2, "Dossier con evidencia y claims", exists("sql/research-11d-engine.sql") && /research_claims/.test(read("sql/research-11d-engine.sql"))),
    C(2, "Provenance gate (claims → bibliografía)", exists("src/lib/provenance-bibliography/types.ts")),
    C(2, "Bibliografía APA 7 por capítulo con APIs reales", exists("src/lib/bibliography-express/apa7.ts") && exists("src/lib/bibliography-express/sources.ts")),
    C(2, "Coincidencias marcadas CANDIDATE (sin falsa verificación)", /CANDIDATE/.test(read("src/lib/bibliography-express/types.ts"))),
    C(2, "Contrato común de evidencia USADO por el runtime", wired["evidence-contract"]),
  ],
  "Operación y documentación": [
    C(2, ".nvmrc o engines coherentes con el runtime", Boolean(nvmrc) || /\>=/.test(engines), `nvmrc=${nvmrc || "-"} engines=${engines || "-"}`),
    C(2, "README ≥ 80 líneas", readmeLines >= 80, `${readmeLines}`),
    C(2, "Comando único de evaluación (npm run evaluate)", Boolean(scripts.evaluate)),
    C(1, "CI de release presente", ci.length > 0),
    C(2, "Doc de arquitectura agéntica", archDoc),
    C(1, "Scripts de ejecución documentados en package.json (≥ 20)", Object.keys(scripts).length >= 20, `${Object.keys(scripts).length}`),
  ],
};

const scoreOf = (checks) => (10 * checks.filter((c) => c.ok).reduce((s, c) => s + c.w, 0)) / checks.reduce((s, c) => s + c.w, 0);
const WEIGHTS = { "Alcance funcional": 1.5, "Arquitectura y mantenibilidad": 1.5, "Fiabilidad del harness": 1.5, "Pruebas": 1.2, "Seguridad": 1.2, "Control de costos": 1, "Calidad factual y bibliografía": 1.2, "Operación y documentación": 0.9 };
const rows = Object.entries(areas).map(([name, checks]) => ({ name, score: scoreOf(checks), checks }));
const global = rows.reduce((s, r) => s + r.score * WEIGHTS[r.name], 0) / rows.reduce((s, r) => s + WEIGHTS[r.name], 0);

const report = {
  generatedAt: new Date().toISOString(),
  global: Number(global.toFixed(2)),
  areas: rows.map((r) => ({ name: r.name, score: Number(r.score.toFixed(1)), failing: r.checks.filter((c) => !c.ok).map((c) => `${c.d}${c.detail ? ` [${c.detail}]` : ""}`) })),
  agents: {
    catalog: catalog.length, ready: readyAgents.length, planned: catalog.length - readyAgents.length, os4Agents: os4Agents.length,
    totalSkills, avgSkillsPerAgent: Number((totalSkills / Math.max(1, catalog.length)).toFixed(2)),
    readyExecutedInRuntime: readyExecuted.length, brainWiredToRuntime: brainWired, harnessWiredToRuntime: harnessWired,
    byFamily: Object.fromEntries(Object.entries(byFamily).map(([k, v]) => [k, { agents: v.length, skills: v.reduce((s, a) => s + a.skills.length, 0), ready: v.filter((a) => a.status === "READY").length }])),
  },
  queues: [...queues].sort(),
  code: { files: codeFiles.length, loc: totalLoc, largest: sizes.slice(0, 3), anyCount, tsNoCheck, patchScriptsLoose: patchScripts.length, patchScriptsArchived: archivedPatches.length, patchInRuntimeChains: patchesInRuntimeChains },
  tests: { legacyFailing: failingLegacy, legacyScripts: testScripts.length, nodeTestFiles: nodeTestFiles.length, assertions: assertCount, sqlExecuted: sqlExecTests.length },
};

if (args.has("--json")) { console.log(JSON.stringify(report, null, 2)); process.exit(0); }

const pad = (s, n) => String(s).padEnd(n);
console.log("\n=== GENELIBROS · EVALUACIÓN OBJETIVA (0 LLM, 0 red) ===\n");
console.log(pad("Área", 34), "Nota");
for (const r of rows) console.log(pad(r.name, 34), r.score.toFixed(1).padStart(4), "█".repeat(Math.round(r.score)));
console.log("\nNOTA GLOBAL:", global.toFixed(1), "/ 10  (", Math.round(global * 10), "/ 100 )\n");

console.log("--- AGENTES Y SKILLS ---");
console.log(`Catálogo: ${catalog.length} agentes (${readyAgents.length} READY, ${catalog.length - readyAgents.length} PLANNED) · OS4 ejecutables: ${os4Agents.length}`);
console.log(`Skills totales: ${totalSkills} · promedio ${report.agents.avgSkillsPerAgent} por agente`);
console.log(`READY con referencia en runtime: ${readyExecuted.length}/${readyAgents.length} · Brain→runtime: ${brainWired ? "sí" : "NO"} · Harness→runtime: ${harnessWired ? "sí" : "NO"}`);
for (const [fam, v] of Object.entries(report.agents.byFamily)) console.log(`  ${pad(fam, 11)} agentes=${v.agents} skills=${v.skills} listos=${v.ready}`);
if (args.has("--agents")) {
  console.log("\n" + pad("Agente", 26) + pad("Familia", 11) + pad("Modelo", 7) + pad("Estado", 9) + pad("Skills", 7) + "Runtime  Capacidades");
  for (const a of catalog) console.log(pad(a.id, 26) + pad(a.family, 11) + pad(a.modelClass, 7) + pad(a.status, 9) + pad(a.skills.length, 7) + pad(a.runtimeRefs, 9) + a.skills.join(", "));
} else console.log("  (usa --agents para el detalle por agente)");

console.log("\n--- COLAS DE JOBS ---\n ", [...queues].sort().join(", ") || "ninguna", `· claim scoped en ${scopedClaims} archivo(s) SQL`);
console.log("\n--- CÓDIGO ---");
console.log(`${codeFiles.length} archivos TS/TSX · ${totalLoc} líneas · any: ${anyCount} · patch/fix sueltos: ${patchScripts.length} (archivados: ${archivedPatches.length})`);
console.log("Más grandes:", sizes.slice(0, 3).map(([f, n]) => `${f} (${n})`).join(", "));
console.log(`Pruebas: ${testScripts.length} scripts heredados · ${nodeTestFiles.length} archivos node:test · ${assertCount} aserciones · SQL ejecutado: ${sqlExecTests.length ? "sí" : "no"}`);

console.log("\n--- QUÉ FALTA PARA SUBIR LA NOTA ---");
for (const r of rows) for (const c of r.checks.filter((x) => !x.ok)) console.log(`  [${r.name}] (+${c.w}) ${c.d}${c.detail ? ` → ${c.detail}` : ""}`);
fs.mkdirSync(path.join(ROOT, "reports"), { recursive: true });
fs.writeFileSync(path.join(ROOT, "reports", "evaluation-report.json"), JSON.stringify(report, null, 2));
if (localOnlySecrets.length) console.log("\nAVISO: archivos .env locales (ignorados por git, no cuentan en la nota): " + localOnlySecrets.join(", ") + "\n  Si alguna vez se subieron o pegaron, rota esas claves.");
if (localOnlySecrets.length) console.log("\nAVISO: .env locales ignorados por git (no cuentan en la nota): " + localOnlySecrets.join(", ") + "\n  Si alguna vez se subieron o pegaron, rota esas claves.");
console.log("\nInforme JSON: reports/evaluation-report.json\n");
