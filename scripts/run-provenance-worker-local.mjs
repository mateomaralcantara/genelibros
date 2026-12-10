const url = process.env.PBI_WORKER_URL || "http://localhost:3000/api/provenance-worker";
const secret =
  process.env.PBI_WORKER_SECRET ||
  process.env.RESEARCH_WORKER_SECRET ||
  process.env.OS4_WORKER_SECRET ||
  "";

if (!secret) {
  console.error("Falta PBI_WORKER_SECRET (o RESEARCH_WORKER_SECRET/OS4_WORKER_SECRET).");
  process.exit(2);
}

const response = await fetch(url, {
  method: "POST",
  headers: { "x-worker-secret": secret },
});
const text = await response.text();
console.log(text);
if (!response.ok) process.exit(1);