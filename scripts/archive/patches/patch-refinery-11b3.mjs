import fs from "node:fs";
import path from "node:path";

const root = process.argv[2] ? path.resolve(process.argv[2]) : process.cwd();
const registryPath = path.join(root, "src/lib/brain/agent-registry.ts");
const oldTestPath = path.join(root, "scripts/refinery-11b-tests.mjs");
const pkgPath = path.join(root, "package.json");

if (!fs.existsSync(registryPath)) throw new Error("Falta agent-registry.ts. Instala 11A primero.");
if (!fs.existsSync(pkgPath)) throw new Error("Falta package.json.");

let registry = fs.readFileSync(registryPath, "utf8");

const replacements = new Map([
  [
    'planned("STRUCTURAL_EDITOR", "REFINERY", "Reordena, fusiona y reconstruye arquitectura editorial.", ["structural_edit", "chapter_merge", "section_reorder"], "DEEP"),',
    'ready("STRUCTURAL_EDITOR", "REFINERY", "Reordena, fusiona y reconstruye arquitectura editorial.", ["structural_edit", "chapter_merge", "section_reorder"], "DEEP", { legacyOs4: false }),',
  ],
  [
    'planned("REDUNDANCY_HUNTER", "REFINERY", "Detecta repetición textual y semántica global.", ["semantic_redundancy", "cross_chapter_overlap", "duplicate_ideas"], "DEEP", { canRunParallel: true }),',
    'ready("REDUNDANCY_HUNTER", "REFINERY", "Detecta repetición textual y semántica global.", ["semantic_redundancy", "cross_chapter_overlap", "duplicate_ideas"], "DEEP", { canRunParallel: true, legacyOs4: false }),',
  ],
  [
    'planned("COMPRESSION_EDITOR", "REFINERY", "Reduce texto conservando información, voz y evidencia.", ["compression", "tighten", "word_reduction"], "DEEP"),',
    'ready("COMPRESSION_EDITOR", "REFINERY", "Reduce texto conservando información, voz y evidencia.", ["compression", "tighten", "word_reduction"], "DEEP", { legacyOs4: false }),',
  ],
  [
    'planned("EXPANSION_EDITOR", "REFINERY", "Amplía huecos de profundidad sin añadir relleno.", ["expansion", "depth_repair", "missing_explanation"], "DEEP"),',
    'ready("EXPANSION_EDITOR", "REFINERY", "Amplía huecos de profundidad sin añadir relleno.", ["expansion", "depth_repair", "missing_explanation"], "DEEP", { legacyOs4: false }),',
  ],
  [
    'planned("CLARITY_EDITOR", "REFINERY", "Simplifica prosa compleja sin empobrecer el contenido.", ["clarity_edit", "readability", "sentence_repair"], "FAST", { canRunParallel: true }),',
    'ready("CLARITY_EDITOR", "REFINERY", "Simplifica prosa compleja sin empobrecer el contenido.", ["clarity_edit", "readability", "sentence_repair"], "FAST", { canRunParallel: true, legacyOs4: false }),',
  ],
  [
    'planned("STYLE_REFINER", "REFINERY", "Afina voz, ritmo y estilo global.", ["style_refine", "voice_preservation", "rhythm_edit"], "DEEP", { canRunParallel: true }),',
    'ready("STYLE_REFINER", "REFINERY", "Afina voz, ritmo y estilo global.", ["style_refine", "voice_preservation", "rhythm_edit"], "DEEP", { canRunParallel: true, legacyOs4: false }),',
  ],
  [
    'planned("LINE_EDITOR", "REFINERY", "Edición fina de párrafos y frases.", ["line_edit", "prose_polish"], "FAST"),',
    'ready("LINE_EDITOR", "REFINERY", "Edición fina de párrafos y frases.", ["line_edit", "prose_polish"], "FAST", { legacyOs4: false }),',
  ],
  [
    'planned("MASTER_BOOK_REFINER", "REFINERY", "Integra el plan de cirugía editorial y produce una nueva versión.", ["master_refine", "publish_ready_refine", "editorial_surgery"], "SUPREME", { qualityThreshold: 9.5 }),',
    'ready("MASTER_BOOK_REFINER", "REFINERY", "Integra el plan de cirugía editorial y produce una nueva versión.", ["master_refine", "publish_ready_refine", "editorial_surgery"], "SUPREME", { qualityThreshold: 9.5, legacyOs4: false }),',
  ],
]);

for (const [from, to] of replacements) {
  if (registry.includes(from)) registry = registry.replace(from, to);
  else if (!registry.includes(to)) {
    const agent = (from.match(/\"([A-Z_]+)\"/) || [])[1] || "UNKNOWN";
    throw new Error(`No pude promover ${agent}; registry no coincide con 11A/11B esperado.`);
  }
}

const deltaLine = '  ready("EDITORIAL_DELTA", "REFINERY", "Compara antes/después y rechaza cambios que empeoran calidad o factualidad.", ["editorial_delta", "before_after_gate", "regression_rejection"], "DEEP", { qualityThreshold: 9.2, legacyOs4: false }),';
if (!registry.includes('"EDITORIAL_DELTA"')) {
  const marker = '  ready("MASTER_BOOK_REFINER"';
  const idx = registry.indexOf(marker);
  if (idx < 0) throw new Error("No encontré MASTER_BOOK_REFINER READY para insertar EDITORIAL_DELTA.");
  registry = registry.slice(0, idx) + deltaLine + "\n" + registry.slice(idx);
}

fs.writeFileSync(registryPath, registry, "utf8");

// El test 11B original congelaba MASTER_BOOK_REFINER como PLANNED.
// Desde 11B.3 esa expectativa es obsoleta; se vuelve forward-compatible.
if (fs.existsSync(oldTestPath)) {
  let oldTest = fs.readFileSync(oldTestPath, "utf8");
  oldTest = oldTest.replace(
    /test\("MASTER_BOOK_REFINER continúa PLANNED", \(\) => \{[\s\S]*?\n\}\);/m,
    `test("MASTER_BOOK_REFINER permanece registrado", () => {\n  return registry.includes('"MASTER_BOOK_REFINER"');\n});`,
  );
  fs.writeFileSync(oldTestPath, oldTest, "utf8");
}

const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
pkg.scripts ||= {};
pkg.scripts["refinery:11b3:test"] = "node scripts/refinery-11b3-tests.mjs";
pkg.scripts["refinery:11b3:worker"] = "node scripts/run-refinement-worker-local.mjs";
pkg.scripts["refinery:11b3:verify"] =
  "npm run brain:11a:test && npm run refinery:11b:test && npm run refinery:11b2:test && npm run refinery:11b3:test && npm run typecheck && npm run build";
fs.writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`, "utf8");

console.log("✅ Refinery agents 11B.3 promovidos a READY.");
console.log("✅ EDITORIAL_DELTA registrado como READY.");
console.log("✅ Test 11B actualizado para evolución forward-compatible.");
console.log("✅ package.json: scripts 11B.3 añadidos.");
