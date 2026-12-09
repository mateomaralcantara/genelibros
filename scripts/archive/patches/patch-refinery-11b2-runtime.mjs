import fs from "node:fs";
import path from "node:path";

const root = process.argv[2] ? path.resolve(process.argv[2]) : process.cwd();
const runtimePath = path.join(root, "src/server/refinery-runtime.ts");

if (!fs.existsSync(runtimePath)) {
  throw new Error("No existe src/server/refinery-runtime.ts. Instala primero 11B.");
}

let source = fs.readFileSync(runtimePath, "utf8");

const marker = "GENELIBROS_11B2_DURABLE_EXPORTS";

if (!source.includes(marker)) {
  source += `

// ${marker}
export async function auditSingleChapterStep(args: {
  project: AnyRow;
  chapter: ManuscriptChapterInput;
  mode?: ManuscriptAuditMode;
}) {
  const mode: ManuscriptAuditMode =
    args.mode === "SUPREME" ? "SUPREME" : "DEEP";

  const response = await generateJson(
    chapterPrompt(args.project, args.chapter, mode),
    mode === "SUPREME" ? 0.08 : 0.15,
  );

  return {
    audit: normalizeChapterAudit(args.chapter, response.data),
    usage: response.usage,
    model: selectedModel(),
    warning:
      String(args.chapter.content || "").length > MAX_CHAPTER_CHARS
        ? \`chapter-\${args.chapter.chapterNumber}:contenido-truncado-en-auditoria\`
        : null,
  };
}

export async function auditGlobalManuscriptStep(args: {
  project: AnyRow;
  chapters: ManuscriptChapterInput[];
  audits: ManuscriptChapterAudit[];
  deterministic: ReturnType<typeof manuscriptDeterministicMetrics>;
  mode?: ManuscriptAuditMode;
}) {
  const mode: ManuscriptAuditMode =
    args.mode === "SUPREME" ? "SUPREME" : "DEEP";

  const response = await generateJson(
    globalPrompt(
      args.project,
      args.chapters,
      args.audits,
      args.deterministic,
      mode,
    ),
    0.08,
  );

  const currentWords = args.chapters.reduce(
    (sum, chapter) => sum + wordCount(chapter.content),
    0,
  );

  return {
    global: normalizeGlobal(
      response.data,
      currentWords,
      args.deterministic.lexicalOverlapMatrix,
    ),
    usage: response.usage,
    model: selectedModel(),
    currentWords,
  };
}
`;
}

fs.writeFileSync(runtimePath, source, "utf8");

const pkgPath = path.join(root, "package.json");
const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
pkg.scripts ||= {};
pkg.scripts["refinery:11b2:test"] = "node scripts/refinery-11b2-tests.mjs";
pkg.scripts["refinery:11b2:worker"] = "node scripts/run-refinery-worker-local.mjs";
pkg.scripts["refinery:11b2:verify"] =
  "npm run brain:11a:test && npm run refinery:11b:test && npm run refinery:11b2:test && npm run typecheck && npm run build";

fs.writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`, "utf8");

console.log("✅ refinery-runtime.ts: exports durables añadidos.");
console.log("✅ package.json: scripts 11B.2 añadidos.");
