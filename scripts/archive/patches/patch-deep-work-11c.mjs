import fs from "node:fs";
import path from "node:path";
const root = process.argv[2] ? path.resolve(process.argv[2]) : process.cwd();
const registryPath = path.join(root, "src/lib/brain/agent-registry.ts");
const pkgPath = path.join(root, "package.json");
if (!fs.existsSync(registryPath)) throw new Error("Falta agent-registry.ts. Instala 11A primero.");
if (!fs.existsSync(pkgPath)) throw new Error("Falta package.json.");
let registry = fs.readFileSync(registryPath, "utf8");
const replacements = new Map([
  ['planned("DEEP_PLANNER", "DEEP_WORK", "Descompone trabajos extensos en fases verificables.", ["deep_plan", "long_task_decomposition"], "DEEP"),', 'ready("DEEP_PLANNER", "DEEP_WORK", "Descompone trabajos extensos en fases verificables.", ["deep_plan", "long_task_decomposition"], "DEEP", { legacyOs4: false }),'],
  ['planned("LONG_CONTEXT_ANALYST", "DEEP_WORK", "Analiza grandes cantidades de contexto antes de escribir.", ["long_context_analysis", "cross_document_reasoning"], "SUPREME"),', 'ready("LONG_CONTEXT_ANALYST", "DEEP_WORK", "Analiza grandes cantidades de contexto antes de escribir.", ["long_context_analysis", "cross_document_reasoning"], "SUPREME", { legacyOs4: false }),'],
  ['planned("MULTI_PASS_WRITER", "DEEP_WORK", "Produce borradores iterativos mejorados.", ["multi_pass_writing", "iterative_drafting"], "SUPREME"),', 'ready("MULTI_PASS_WRITER", "DEEP_WORK", "Produce borradores iterativos mejorados.", ["multi_pass_writing", "iterative_drafting"], "SUPREME", { legacyOs4: false }),'],
  ['planned("ALTERNATIVE_DRAFT_WRITER", "DEEP_WORK", "Genera alternativas independientes para comparación.", ["alternative_draft", "candidate_generation"], "DEEP", { canRunParallel: true }),', 'ready("ALTERNATIVE_DRAFT_WRITER", "DEEP_WORK", "Genera alternativas independientes para comparación.", ["alternative_draft", "candidate_generation"], "DEEP", { canRunParallel: true, legacyOs4: false }),'],
  ['planned("CRITIC_COUNCIL", "DEEP_WORK", "Consejo crítico de múltiples perspectivas.", ["critic_council", "multi_review"], "DEEP", { canRunParallel: true }),', 'ready("CRITIC_COUNCIL", "DEEP_WORK", "Consejo crítico de múltiples perspectivas.", ["critic_council", "multi_review"], "DEEP", { canRunParallel: true, legacyOs4: false }),'],
  ['planned("REPAIR_AGENT", "DEEP_WORK", "Aplica reparaciones derivadas de críticas y gates.", ["deep_repair", "issue_resolution"], "DEEP"),', 'ready("REPAIR_AGENT", "DEEP_WORK", "Aplica reparaciones derivadas de críticas y gates.", ["deep_repair", "issue_resolution"], "DEEP", { legacyOs4: false }),'],
  ['planned("SYNTHESIS_EDITOR", "DEEP_WORK", "Fusiona las mejores partes de múltiples candidatos.", ["draft_synthesis", "best_of_n"], "SUPREME"),', 'ready("SYNTHESIS_EDITOR", "DEEP_WORK", "Fusiona las mejores partes de múltiples candidatos.", ["draft_synthesis", "best_of_n"], "SUPREME", { legacyOs4: false }),'],
  ['planned("DEEP_QUALITY_JUDGE", "DEEP_WORK", "Juez final para trabajos de máxima profundidad.", ["deep_quality_gate", "supreme_approval"], "SUPREME", { qualityThreshold: 9.6 }),', 'ready("DEEP_QUALITY_JUDGE", "DEEP_WORK", "Juez final para trabajos de máxima profundidad.", ["deep_quality_gate", "supreme_approval"], "SUPREME", { qualityThreshold: 9.6, legacyOs4: false }),'],
]);
for (const [from, to] of replacements) {
  if (registry.includes(from)) registry = registry.replace(from, to);
  else if (!registry.includes(to)) {
    const agent = (from.match(/"([A-Z_]+)"/) || [])[1] || "UNKNOWN";
    throw new Error(`No pude promover ${agent}; registry no coincide con 11A esperado.`);
  }
}
fs.writeFileSync(registryPath, registry, "utf8");
const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
pkg.scripts ||= {};
pkg.scripts["deep:11c:test"] = "node scripts/deep-work-11c-tests.mjs";
pkg.scripts["deep:11c:worker"] = "node scripts/run-deep-work-worker-local.mjs";
pkg.scripts["deep:11c:verify"] = "npm run brain:11a:test && npm run deep:11c:test && npm run typecheck && npm run build";
fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + "\n", "utf8");
console.log("✅ 8 agentes Deep Work promovidos a READY.");
console.log("✅ package.json: scripts 11C añadidos.");
