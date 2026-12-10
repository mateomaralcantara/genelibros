// El Research worker se partió en handler + src/server/research-worker/*. Para las pruebas de contenido
// leemos todo el conjunto como si fuera un único fuente.
import fs from "node:fs";
import path from "node:path";
export function readWorkerSource() {
  const parts = [fs.readFileSync("src/server/vercel-handlers/research-worker.ts", "utf8")];
  const dir = "src/server/research-worker";
  for (const f of fs.readdirSync(dir).sort()) if (f.endsWith(".ts")) parts.push(fs.readFileSync(path.join(dir, f), "utf8"));
  return parts.join("\n");
}
