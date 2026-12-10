import net from "node:net";
import { MAX_FETCH_BYTES, MAX_REDIRECTS, FETCH_TIMEOUT_MS, MAX_EXTRACT_CHARS } from "./research-core.js";
import dns from "node:dns/promises";
import { detectResearchDocumentKind, researchDocumentLimits, extractResearchDocumentText } from "./research-document-ingestion.js";



export function isPrivateIp(ip: string) {
  if (net.isIPv4(ip)) {
    const [a,b] = ip.split(".").map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
  }
  const n = ip.toLowerCase();
  return n === "::1" || n === "::" || n.startsWith("fc") || n.startsWith("fd") || n.startsWith("fe80:");
}


export async function assertPublicUrl(value: string) {
  const url = new URL(value);
  if (!["http:", "https:"].includes(url.protocol)) throw new Error("Solo http/https.");
  if (url.username || url.password) throw new Error("URLs con credenciales no permitidas.");
  const host = url.hostname.toLowerCase();
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || (net.isIP(host) && isPrivateIp(host))) throw new Error("Host privado/local bloqueado.");
  const records = await dns.lookup(host, { all: true });
  if (!records.length || records.some((r) => isPrivateIp(r.address))) throw new Error("Destino DNS privado bloqueado.");
  return url;
}



export async function readResponseTextLimited(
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
      `Tipo de contenido no textual bloqueado: ${contentType || "desconocido"}`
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
      `Fuente demasiado grande: ${declaredLength} bytes.`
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
          `Fuente supera límite seguro de ${MAX_FETCH_BYTES} bytes.`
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


// RESEARCH_DOCUMENT_INGESTION_V1
export async function readResponseBytesLimited(response: Response, maxBytes: number): Promise<Uint8Array> {
  const declaredLength = Number(response.headers.get("content-length") || 0);
  if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
    throw new Error(`Documento demasiado grande: ${declaredLength} bytes > ${maxBytes}.`);
  }
  if (!response.body) throw new Error("La fuente no contiene cuerpo legible.");

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        try { await reader.cancel("GENELIBROS_DOCUMENT_MAX_BYTES"); } catch {}
        throw new Error(`Documento supera límite seguro de ${maxBytes} bytes.`);
      }
      chunks.push(value);
    }
  } finally {
    try { reader.releaseLock(); } catch {}
  }

  const combined = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return combined;
}


export async function fetchPublicText(inputUrl: string) {
  let current = inputUrl;
  for (let redirect = 0; redirect <= MAX_REDIRECTS; redirect += 1) {
    const url = await assertPublicUrl(current);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
      const response = await fetch(url, {
        redirect: "manual",
        signal: controller.signal,
        headers: {
          "user-agent": "GenelibrosResearchBot/1.0",
          accept: "text/html,text/plain,application/json,application/pdf,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet;q=0.9,*/*;q=0.2",
        },
      });
      if ([301,302,303,307,308].includes(response.status)) {
        const location = response.headers.get("location");
        if (!location) throw new Error(`Redirect ${response.status} sin Location.`);
        current = new URL(location, url).toString();
        continue;
      }
      if (!response.ok) throw new Error(`HTTP ${response.status}`);

      const type = response.headers.get("content-type") || "";
      const documentKind = detectResearchDocumentKind(type, url.toString());
      const length = Number(response.headers.get("content-length") || 0);

      if (documentKind) {
        const maxBytes = researchDocumentLimits().maxBytes;
        if (Number.isFinite(length) && length > maxBytes) {
          throw new Error(`Documento ${documentKind} demasiado grande: ${length} bytes > ${maxBytes}.`);
        }
        const bytes = await readResponseBytesLimited(response, maxBytes);
        const text = await extractResearchDocumentText({
          bytes,
          contentType: type,
          url: response.url || url.toString(),
        });
        return { finalUrl: response.url || url.toString(), text: text.slice(0, MAX_EXTRACT_CHARS) };
      }

      if (Number.isFinite(length) && length > MAX_FETCH_BYTES) throw new Error("Fuente textual demasiado grande.");
      const raw = await readResponseTextLimited(response);
      const text = type.includes("html")
        ? raw.replace(/<script[\s\S]*?<\/script>/gi," ").replace(/<style[\s\S]*?<\/style>/gi," ").replace(/<noscript[\s\S]*?<\/noscript>/gi," ").replace(/<!--([\s\S]*?)-->/g," ").replace(/<[^>]+>/g," ").replace(/&nbsp;/gi," ").replace(/&amp;/gi,"&").replace(/&quot;/gi,'"').replace(/&#39;/gi,"'").replace(/\s+/g," ").trim()
        : raw.replace(/\s+/g," ").trim();
      return { finalUrl: response.url || url.toString(), text: text.slice(0, MAX_EXTRACT_CHARS) };
    } finally {
      clearTimeout(timer);
    }
  }
  throw new Error("Demasiados redirects.");
}
