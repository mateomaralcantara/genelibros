import fs from "node:fs";

const file =
  "src/server/research-intelligence-runtime.ts";

let source = fs.readFileSync(file, "utf8");

// ==========================================================
// 1. LOCALIZAR response.text() REAL
// ==========================================================

const occurrences = [
  ...source.matchAll(/response\.text\(\)/g)
];

console.log(
  "response.text() encontrados:",
  occurrences.length
);

if (occurrences.length !== 1) {
  for (const match of occurrences) {
    const start = Math.max(0, match.index - 180);
    const end = Math.min(
      source.length,
      match.index + 260
    );

    console.log("");
    console.log(
      source.slice(start, end)
    );
  }

  throw new Error(
    `Esperaba exactamente 1 response.text(); encontré ${occurrences.length}.`
  );
}

// ==========================================================
// 2. LÍMITE DURO
// ==========================================================

if (!source.includes("const MAX_FETCH_BYTES")) {

  const maxCharsRegex =
    /const\s+MAX_EXTRACT_CHARS\s*=\s*14000\s*;/;

  if (!maxCharsRegex.test(source)) {
    throw new Error(
      "No encontré MAX_EXTRACT_CHARS."
    );
  }

  source = source.replace(
    maxCharsRegex,
    `const MAX_EXTRACT_CHARS = 14000;
const MAX_FETCH_BYTES = 2_000_000;`
  );
}

// ==========================================================
// 3. LECTOR STREAMING LIMITADO
// ==========================================================

if (
  !source.includes(
    "async function readResponseTextLimited"
  )
) {

  const fetchFunctionRegex =
    /async\s+function\s+fetchPublicText\s*\(\s*inputUrl\s*:\s*string\s*\)\s*\{/;

  const match =
    source.match(fetchFunctionRegex);

  if (!match || match.index == null) {
    throw new Error(
      "No encontré fetchPublicText()."
    );
  }

  const helper = `
async function readResponseTextLimited(
  response: Response,
): Promise<string> {

  const contentType = (
    response.headers.get("content-type") || ""
  ).toLowerCase();

  const textual =
    contentType.includes("text/") ||
    contentType.includes("application/json") ||
    contentType.includes("application/xml") ||
    contentType.includes("application/xhtml+xml") ||
    contentType.includes("application/rss+xml") ||
    contentType.includes("application/atom+xml");

  if (!textual) {
    throw new Error(
      \`Tipo de contenido no textual bloqueado: \${contentType || "desconocido"}\`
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
    throw new Error(
      "La fuente no contiene cuerpo legible."
    );
  }

  const reader = response.body.getReader();

  const chunks: Uint8Array[] = [];
  let total = 0;

  try {

    while (true) {

      const {
        done,
        value
      } = await reader.read();

      if (done) {
        break;
      }

      if (!value) {
        continue;
      }

      total += value.byteLength;

      if (total > MAX_FETCH_BYTES) {

        try {
          await reader.cancel(
            "GENELIBROS_MAX_FETCH_BYTES"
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

  const combined =
    new Uint8Array(total);

  let offset = 0;

  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return new TextDecoder(
    "utf-8",
    { fatal: false }
  ).decode(combined);
}

`;

  source =
    source.slice(0, match.index) +
    helper +
    source.slice(match.index);
}

// ==========================================================
// 4. REEMPLAZAR SOLO LA EXPRESIÓN PELIGROSA
// ==========================================================

const unsafeExpression =
  /\(\s*await\s+response\.text\(\)\s*\)\s*\.slice\(\s*0\s*,\s*1_?500_?000\s*\)/g;

const matches = [
  ...source.matchAll(unsafeExpression)
];

console.log(
  "Expresiones unsafe encontradas:",
  matches.length
);

if (matches.length !== 1) {

  const index =
    source.indexOf("response.text()");

  const context =
    index >= 0
      ? source.slice(
          Math.max(0, index - 300),
          Math.min(
            source.length,
            index + 500
          )
        )
      : "response.text() no encontrado";

  console.log("");
  console.log("CONTEXTO REAL:");
  console.log(context);

  throw new Error(
    "No pude identificar de forma única la expresión response.text().slice()."
  );
}

source = source.replace(
  unsafeExpression,
  "await readResponseTextLimited(response)"
);

// ==========================================================
// 5. VALIDACIÓN FINAL
// ==========================================================

if (source.includes("response.text()")) {
  throw new Error(
    "Todavía queda response.text() inseguro."
  );
}

if (
  !source.includes(
    "await readResponseTextLimited(response)"
  )
) {
  throw new Error(
    "No quedó conectado el lector limitado."
  );
}

if (
  !source.includes(
    "MAX_FETCH_BYTES = 2_000_000"
  )
) {
  throw new Error(
    "No quedó configurado MAX_FETCH_BYTES."
  );
}

fs.writeFileSync(
  file,
  source,
  "utf8"
);

console.log("");
console.log(
  "✅ WEB_EXTRACTOR 11D.1 V2 APLICADO"
);
console.log(
  "✅ response.text() inseguro eliminado"
);
console.log(
  "✅ Descarga limitada a 2 MB"
);
console.log(
  "✅ Streaming con cancelación"
);
console.log(
  "✅ Tipos binarios bloqueados"
);
