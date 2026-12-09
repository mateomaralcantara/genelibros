import fs from "node:fs";

const file =
  "src/server/research-intelligence-runtime.ts";

let source = fs.readFileSync(file, "utf8");

// ---------------------------------------------------------
// 1. Añadir límite duro de descarga
// ---------------------------------------------------------

if (!source.includes("const MAX_FETCH_BYTES")) {
  source = source.replace(
    /const MAX_EXTRACT_CHARS\s*=\s*14000;/,
    `const MAX_EXTRACT_CHARS = 14000;
const MAX_FETCH_BYTES = 2_000_000;`
  );
}

// ---------------------------------------------------------
// 2. Insertar lector streaming con límite real
// ---------------------------------------------------------

if (!source.includes("async function readResponseTextLimited")) {

  const marker =
    "async function fetchPublicText(inputUrl: string)";

  const helper = `
async function readResponseTextLimited(
  response: Response,
): Promise<string> {
  const contentType = (
    response.headers.get("content-type") || ""
  ).toLowerCase();

  const allowed =
    contentType.includes("text/") ||
    contentType.includes("application/json") ||
    contentType.includes("application/xml") ||
    contentType.includes("application/xhtml+xml") ||
    contentType.includes("application/rss+xml") ||
    contentType.includes("application/atom+xml");

  if (!allowed) {
    throw new Error(
      \`Tipo de contenido bloqueado: \${contentType || "desconocido"}\`
    );
  }

  const declaredLength = Number(
    response.headers.get("content-length") || 0
  );

  if (
    Number.isFinite(declaredLength) &&
    declaredLength > MAX_FETCH_BYTES
  ) {
    throw new Error(
      \`Fuente demasiado grande: \${declaredLength} bytes.\`
    );
  }

  if (!response.body) {
    throw new Error("La fuente no contiene cuerpo legible.");
  }

  const reader = response.body.getReader();

  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();

      if (done) break;
      if (!value) continue;

      total += value.byteLength;

      if (total > MAX_FETCH_BYTES) {
        try {
          await reader.cancel(
            "Genelibros MAX_FETCH_BYTES"
          );
        } catch {}

        throw new Error(
          \`Fuente supera límite seguro de \${MAX_FETCH_BYTES} bytes.\`
        );
      }

      chunks.push(value);
    }
  } finally {
    try {
      reader.releaseLock();
    } catch {}
  }

  const combined = new Uint8Array(total);

  let offset = 0;

  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return new TextDecoder("utf-8", {
    fatal: false
  }).decode(combined);
}

`;

  if (!source.includes(marker)) {
    throw new Error(
      "No encontré fetchPublicText(). Patch cancelado."
    );
  }

  source = source.replace(
    marker,
    helper + marker
  );
}

// ---------------------------------------------------------
// 3. Reemplazar response.text() sin límite
// ---------------------------------------------------------

const unsafePattern =
  /const raw\s*=\s*\(await response\.text\(\)\)\.slice\(\s*0\s*,\s*1_500_000\s*\);\s*const type\s*=\s*response\.headers\.get\(["']content-type["']\)\s*\|\|\s*["'];/;

if (unsafePattern.test(source)) {

  source = source.replace(
    unsafePattern,
    `const raw = await readResponseTextLimited(response);
      const type = (
        response.headers.get("content-type") || ""
      ).toLowerCase();`
  );

} else if (
  source.includes("await response.text()") &&
  !source.includes(
    "const raw = await readResponseTextLimited(response)"
  )
) {

  throw new Error(
    "Encontré response.text(), pero con formato inesperado. No modificaré a ciegas."
  );
}

// ---------------------------------------------------------
// 4. Validaciones
// ---------------------------------------------------------

if (!source.includes("readResponseTextLimited(response)")) {
  throw new Error(
    "No quedó activo el lector streaming."
  );
}

if (!source.includes("MAX_FETCH_BYTES")) {
  throw new Error(
    "No quedó activo MAX_FETCH_BYTES."
  );
}

fs.writeFileSync(file, source, "utf8");

console.log("");
console.log("✅ WEB_EXTRACTOR 11D.1 endurecido.");
console.log("✅ Descarga streaming.");
console.log("✅ Límite duro: 2 MB.");
console.log("✅ Binarios/PDF bloqueados.");
console.log("✅ Respuestas sin Content-Length también limitadas.");
console.log("✅ Timeout existente preservado.");
console.log("✅ SSRF existente preservado.");
