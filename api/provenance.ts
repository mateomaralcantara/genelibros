// Router único de Provenance / calidad / salud de auth.
// Vercel (plan Hobby) limita el número de funciones: las rutas históricas
// (/api/provenance-*, /api/auth-health, /api/chapter-quality-63) se reescriben aquí
// desde vercel.json, así las URLs que usa el frontend no cambian.
export const maxDuration = 300;

const ROUTES: Record<string, () => Promise<{ default: (req: unknown, res: unknown) => unknown }>> = {
  bootstrap: () => import("../src/server/vercel-handlers/provenance-bootstrap.js"),
  gate: () => import("../src/server/vercel-handlers/provenance-gate.js"),
  jobs: () => import("../src/server/vercel-handlers/provenance-jobs.js"),
  worker: () => import("../src/server/vercel-handlers/provenance-worker.js"),
  "auth-health": () => import("../src/server/vercel-handlers/auth-health.js"),
  "chapter-quality": () => import("../src/server/vercel-handlers/chapter-quality-63.js"),
};

export default async function handler(req: any, res: any) {
  const route = String(req.query?.__route || "");
  const load = ROUTES[route];
  if (!load) return res.status(404).json({ ok: false, error: "Unknown provenance route" });
  let mod;
  try {
    mod = await load();
  } catch (error) {
    console.error("[provenance router] import failed", route, error);
    return res.status(500).json({ ok: false, error: "ROUTER_IMPORT_FAILED", route });
  }
  return mod.default(req, res);
}
