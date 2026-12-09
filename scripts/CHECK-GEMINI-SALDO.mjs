const key = process.env.GEMINI_API_KEY;

if (!key) {
  console.error("❌ GEMINI_API_KEY no existe en .env.local");
  process.exit(1);
}

const model = "gemini-2.5-flash";

console.log("Modelo de prueba:", model);
console.log("API key presente: SI");
console.log("Probando crédito...");

const response = await fetch(
  `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
  {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-goog-api-key": key
    },
    body: JSON.stringify({
      contents: [
        {
          role: "user",
          parts: [
            { text: "Responde solamente OK." }
          ]
        }
      ],
      generationConfig: {
        temperature: 0,
        maxOutputTokens: 8
      }
    })
  }
);

const body = await response.json().catch(() => ({}));

console.log("");
console.log("HTTP:", response.status);

if (response.ok) {

  console.log("✅ GEMINI TIENE CRÉDITO UTILIZABLE");
  console.log("✅ API OPERATIVA");

  console.log(
    "Tokens usados:",
    body?.usageMetadata?.totalTokenCount ?? "N/D"
  );

  process.exit(0);
}

const status = body?.error?.status || "";
const message = body?.error?.message || "";

if (
  response.status === 429 &&
  /prepayment credits are depleted/i.test(message)
) {

  console.log("❌ GEMINI SIN SALDO UTILIZABLE");
  console.log("Estado: RESOURCE_EXHAUSTED");
  console.log("Motivo: créditos prepagados agotados");

  process.exit(2);
}

if (response.status === 429) {

  console.log("⚠️ GEMINI DEVOLVIÓ 429");
  console.log("Estado:", status || "N/D");
  console.log("Puede ser límite de cuota/rate limit.");
  console.log("Mensaje:", message || "N/D");

  process.exit(3);
}

if (response.status === 400 || response.status === 401 || response.status === 403) {

  console.log("❌ PROBLEMA CON API KEY / PROYECTO");
  console.log("Estado:", status || "N/D");
  console.log("Mensaje:", message || "N/D");

  process.exit(4);
}

console.log("❌ ERROR GEMINI");
console.log("Estado:", status || "N/D");
console.log("Mensaje:", message || "N/D");

process.exit(5);
