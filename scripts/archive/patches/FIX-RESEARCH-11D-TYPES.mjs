import fs from "node:fs";

const files = [
  "api/research-jobs.ts",
  "api/research-worker.ts",
];

const requestTypes = `
type VercelRequest = {
  method?: string;
  headers: Record<string, string | string[] | undefined>;
  query: Record<string, string | string[] | undefined>;
  body?: any;
};

type VercelResponse = {
  status(code: number): VercelResponse;
  json(body: unknown): any;
};
`.trim();

for (const file of files) {
  if (!fs.existsSync(file)) {
    throw new Error("No existe: " + file);
  }

  let source = fs.readFileSync(file, "utf8");

  source = source.replace(
    /import type\s*\{\s*VercelRequest\s*,\s*VercelResponse\s*\}\s*from\s*["']@vercel\/node["'];?\s*/,
    requestTypes + "\n\n"
  );

  fs.writeFileSync(file, source, "utf8");

  console.log("✅ Tipos Vercel locales:", file);
}

// ----------------------------------------------------------
// research-jobs.ts
// ----------------------------------------------------------

{
  const file = "api/research-jobs.ts";
  let source = fs.readFileSync(file, "utf8");

  source = source.replace(
    /const authClient = createClient\(/g,
    "const authClient: any = createClient("
  );

  source = source.replace(
    /const admin = createClient\(/g,
    "const admin: any = createClient("
  );

  fs.writeFileSync(file, source, "utf8");

  console.log("✅ Supabase API typing corregido:", file);
}

// ----------------------------------------------------------
// research-worker.ts
// ----------------------------------------------------------

{
  const file = "api/research-worker.ts";
  let source = fs.readFileSync(file, "utf8");

  source = source.replace(
    /let admin:\s*ReturnType<typeof createClient>\s*\|\s*null\s*=\s*null;/,
    "let admin: any = null;"
  );

  // Fallback por si el formato estuviera ligeramente distinto.
  source = source.replace(
    /let admin:[^=;\n]+=\s*null;/,
    "let admin: any = null;"
  );

  fs.writeFileSync(file, source, "utf8");

  console.log("✅ Supabase worker typing corregido:", file);
}

// ----------------------------------------------------------
// COMPROBACIONES
// ----------------------------------------------------------

for (const file of files) {
  const source = fs.readFileSync(file, "utf8");

  if (source.includes('@vercel/node')) {
    throw new Error(
      `${file} todavía contiene dependencia @vercel/node`
    );
  }
}

console.log("");
console.log("✅ HOTFIX 11D TYPES APLICADO.");
