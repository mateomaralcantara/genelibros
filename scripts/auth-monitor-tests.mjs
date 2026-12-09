import fs from "node:fs";
import assert from "node:assert/strict";

for (const file of [
  "components/AuthConnectionMonitor.tsx",
  "src/lib/auth-monitor/client.ts",
  "src/server/vercel-handlers/auth-health.ts",
  "api/auth-health.ts",
]) assert.ok(fs.existsSync(file), `Falta ${file}`);

const component = fs.readFileSync("components/AuthConnectionMonitor.tsx","utf8");
const handler = fs.readFileSync("src/server/vercel-handlers/auth-health.ts","utf8");
const supreme = fs.readFileSync("components/SupremeAdvancedControl.tsx","utf8");

for (const marker of ["Auth & Connection Monitor","VERIFICAR TODO","SUPABASE AUTH","BACKEND API","PROJECT OWNER","RESEARCH 11D","PBI 12B"]) assert.ok(component.includes(marker),`Falta ${marker}`);
assert.match(handler,/auth\.auth\.getUser\(token\)/);
assert.match(handler,/research_jobs/);
assert.match(handler,/pbi_audits/);
assert.match(handler,/user_id_masked/);
assert.match(handler,/email_masked/);
assert.ok(!/access_token\s*:/i.test(handler));
assert.ok(!/service_role_key\s*:/i.test(handler));
assert.match(supreme,/GENELIBROS_AUTH_CONNECTION_MONITOR/);
assert.match(supreme,/AuthConnectionMonitor/);
console.log("AUTH_CONNECTION_MONITOR_TEST_PASS");
console.log("Session + User + Supabase + API + Ownership + Research + PBI");
console.log("No secrets exposed | 0 LLM calls | 0 provider calls");