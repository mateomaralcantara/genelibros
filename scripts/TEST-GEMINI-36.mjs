const key = process.env.GEMINI_API_KEY;
const model = "gemini-3.6-flash";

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
        parts: [{ text: "Responde solamente OK." }]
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
  console.log("✅ GEMINI OPERATIVO");
  console.log("✅ HAY CRÉDITO UTILIZABLE");
  console.log(
    "TOKENS:",
    body?.usageMetadata?.totalTokenCount ?? "N/D"
  );
} else {
  console.log(
    "STATUS:",
    body?.error?.status ?? "N/D"
  );

  console.log(
    "MENSAJE:",
    body?.error?.message ?? "N/D"
  );
}
