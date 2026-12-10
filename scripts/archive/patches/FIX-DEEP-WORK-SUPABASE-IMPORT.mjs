import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const src = path.join(root, "src");
const client = path.join(src, "lib", "deep-work", "client.ts");

if (!fs.existsSync(client)) {
  throw new Error(`No existe: ${client}`);
}

const candidates = [];

function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);

    if (entry.isDirectory()) {
      walk(full);
      continue;
    }

    if (/^supabaseClient\.(ts|tsx|js|jsx)$/i.test(entry.name)) {
      candidates.push(full);
    }
  }
}

walk(src);

if (candidates.length === 0) {
  console.error("No encontré supabaseClient dentro de src.");
  console.error("Archivos relacionados con Supabase:");

  const related = [];

  function findRelated(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);

      if (entry.isDirectory()) {
        findRelated(full);
      } else if (/supabase/i.test(entry.name)) {
        related.push(full);
      }
    }
  }

  findRelated(src);

  for (const f of related) {
    console.error(" -", path.relative(root, f));
  }

  process.exit(2);
}

if (candidates.length > 1) {
  console.error("Encontré varios supabaseClient; no modificaré nada ambiguamente:");

  for (const f of candidates) {
    console.error(" -", path.relative(root, f));
  }

  process.exit(3);
}

const target = candidates[0];

let relative = path
  .relative(path.dirname(client), target)
  .replaceAll("\\", "/")
  .replace(/\.(ts|tsx|js|jsx)$/i, "");

if (!relative.startsWith(".")) {
  relative = "./" + relative;
}

let code = fs.readFileSync(client, "utf8");

const before = code;

code = code.replace(
  /import\s+\{\s*supabase\s*\}\s+from\s+["'][^"']*supabaseClient["'];?/,
  `import { supabase } from "${relative}";`
);

if (code === before) {
  throw new Error(
    "Encontré supabaseClient, pero no encontré el import esperado en client.ts."
  );
}

const backup = `${client}.backup-${Date.now()}`;

fs.copyFileSync(client, backup);
fs.writeFileSync(client, code, "utf8");

console.log("✅ Supabase client encontrado:");
console.log("   ", path.relative(root, target));

console.log("✅ Import corregido a:");
console.log("   ", relative);

console.log("✅ Backup:");
console.log("   ", path.relative(root, backup));
