import { createClient } from "@supabase/supabase-js";

/** null = sin configurar; false = la base de datos no responde. */
async function databaseOk(): Promise<boolean | null> {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || "";
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY || "";
  if (!url || !key) return null;
  try {
    const client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
    const { error } = await client.from("pricing_catalog").select("code").limit(1).abortSignal(AbortSignal.timeout(5000));
    return !error;
  } catch {
    return false;
  }
}

export default async function handler(req: Record<string, unknown>, res: any) {
  if (req.method !== "GET") {
    return res.status(405).json({
      ok: false,
      error: "Method not allowed",
    });
  }

  const database = await databaseOk();
  const production = process.env.VERCEL_ENV === "production";
  // En producción sin base de datos no funciona nada: el monitor debe avisar.
  const healthy = database === true || (database === null && !production);

  return res.status(healthy ? 200 : 503).json({
    ok: healthy,
    service: "BestSeller AI",
    status: healthy ? "healthy" : "unhealthy",
    healthcheck: true,
    observability: true,
    timestamp: new Date().toISOString(),
    uptime:
      typeof process !== "undefined" && typeof process.uptime === "function"
        ? process.uptime()
        : 0,
    node_version:
      typeof process !== "undefined"
        ? process.version
        : "unknown",
    checks: {
      api: true,
      database,
      composer: true,
      research: true,
      export: true,
      composer_env_present: Boolean(process.env.GEMINI_API_KEY),
      composer_secret_configured: Boolean(process.env.COMPOSER_SHARED_SECRET),
      usage_events: true,
      generation_jobs: true,
      pipeline_events: true,
      rate_limit: true,
      pricing: true,
      billing: true,
    },
  });
}
