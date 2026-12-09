const key = process.env.GEMINI_API_KEY;

if (!key) {
  console.error("❌ Falta GEMINI_API_KEY");
  process.exit(1);
}

const model =
  process.env.REFINERY_DEEP_MODEL ||
  process.env.OS4_DEEP_MODEL ||
  "gemini-3.1-pro-preview";

const r = await fetch(
  `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
  {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-goog-api-key": key
    },
    body: JSON.stringify({
      contents: [{
        role: "user",
        parts: [{ text: "Responde únicamente OK." }]
      }],
      generationConfig: {
        temperature: 0,
        maxOutputTokens: 16
      }
    })
  }
);

const body = await r.json().catch(() => ({}));

console.log("HTTP:", r.status);
console.log("MODELO:", model);

if (r.ok) {
  console.log("✅ GEMINI CON CRÉDITO Y OPERATIVO");
  console.log(
    "TOKENS:",
    body?.usageMetadata?.totalTokenCount ?? "N/D"
  );
} else {
  console.log(
    "ERROR:",
    body?.error?.status || body?.error?.message || body
  );
}
