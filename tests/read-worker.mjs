// El Research worker se partió en handler + src/server/research-worker/*. Para las pruebas de contenido
// leemos todo el conjunto como si fuera un único fuente.
import fs from "node:fs";
import path from "node:path";
const lf = (t) => t.replace(/\r\n/g, "\n");
export function readWorkerSource() {
  const parts = [lf(fs.readFileSync("src/server/vercel-handlers/research-worker.ts", "utf8"))];
  const dir = "src/server/research-worker";
  for (const f of fs.readdirSync(dir).sort()) if (f.endsWith(".ts")) parts.push(lf(fs.readFileSync(path.join(dir, f), "utf8")));
  return parts.join("\n");
}

const dirText = (dir, ext) => fs.existsSync(dir) ? fs.readdirSync(dir).sort().filter((f) => ext.some((e) => f.endsWith(e))).map((f) => lf(fs.readFileSync(path.join(dir, f), "utf8"))).join("\n") : "";
/** App.tsx + módulos extraídos (helpers y pantallas). */
export function readAppSource() {
  return [lf(fs.readFileSync("App.tsx", "utf8")), dirText("src/lib/app", [".ts", ".tsx"]),
    fs.readFileSync("components/AccessProcessingScreen.tsx", "utf8"), fs.readFileSync("components/DeviceSessionScreen.tsx", "utf8")].join("\n");
}
/** Runtime de Research + core + net. */
export function readRuntimeSource() {
  return ["research-intelligence-runtime", "research-core", "research-net"].map((n) => lf(fs.readFileSync(`src/server/${n}.ts`, "utf8"))).join("\n");
}
