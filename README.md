# GeneLibros (bestseller-ai)

Plataforma editorial con IA: de una idea a un libro completo (propuesta, capítulos, investigación, bibliografía, auditoría y exportación PDF/DOCX/EPUB).

- **Frontend:** React 19 + Vite (`App.tsx`, `components/`).
- **Backend:** funciones Vercel (`api/`) con la lógica en `src/server/`.
- **Datos y auth:** Supabase (RLS en las tablas; ver `sql/` y `supabase/`).
- **IA:** Gemini (modelos configurables por variables de entorno).

> Arquitectura agéntica completa: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

## Requisitos

- Node **22** (`.nvmrc`; Vercel lo fija con `engines`). Con Node 24 funciona en desarrollo, con aviso `EBADENGINE`.
- Un proyecto Supabase con los SQL de `sql/` aplicados.
- Una clave de Gemini (solo en el servidor).

## Puesta en marcha

```powershell
npm install
copy .env.example .env.local     # completa las variables (ver abajo)
npm run dev                      # interfaz en http://localhost:3000
```

Con backend (funciones `/api`) y workers locales:

```powershell
npm run research:11d:dev         # servidor Vercel dev con las variables locales
npm run research:11d:worker -- --job <uuid>   # worker de Research limitado a UN job
```

> Los parches históricos ya están **consolidados en el código**: ningún comando reescribe el fuente al arrancar. `npm run verify:consolidated` lo comprueba.

## Variables de entorno

| Variable | Uso |
|---|---|
| `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` | Cliente web (públicas). |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | Servidor y workers. **Nunca** en el cliente. |
| `GEMINI_API_KEY` | IA en el servidor. |
| `OS4_WORKER_SECRET`, `RESEARCH_WORKER_SECRET`, `DEEP_WORKER_SECRET`, `REFINERY_WORKER_SECRET`, `PBI_WORKER_SECRET` | Autorizan a cada worker. |
| `RESEARCH_WORKER_JOB_ID` / `RESEARCH_REQUIRE_JOB_ID=1` | Limita el worker a un job / prohíbe el reclamo global. |
| `RESEARCH_MAX_LLM_CALLS`, `RESEARCH_MAX_QUERIES`, `RESEARCH_MAX_SOURCES` | Topes del Credit Guard de Research. |
| `DEEP_MAX_LLM_CALLS`, `DEEP_CREDIT_GUARD` | Topes del Deep Work. |
| `OS4_MODEL_PRICING_JSON` | Tarifas por modelo: `{"modelo":{"inputPerMillionUsd":0.3,"outputPerMillionUsd":2.5}}`. Un modelo sin tarifa usa un precio conservador, nunca 0. |
| `RATE_LIMIT_FAIL_CLOSED` | Límite de uso por usuario. |

No subas `.env*` ni `.tmp-vercel-*`: están en `.gitignore`.

## Pruebas y calidad

```powershell
npm test                  # unitarias + SQL real + humo
npm run test:unit         # node:test (harness, bibliografía, SQL en Postgres embebido)
npm run typecheck
npm run verify:consolidated
npm run evaluate          # puntuación objetiva 0-10 por área
npm run evaluate:agents   # agentes, skills y cobertura en runtime
```

Las pruebas de SQL usan [PGlite](https://pglite.dev) (Postgres en WASM). Si no está instalado se omiten con un aviso:

```powershell
npm install --no-save @electric-sql/pglite
```

## Módulos principales

| Carpeta | Qué hace |
|---|---|
| `src/lib/os4/` | Autonomous Publishing OS: 15 etapas, 18 agentes, consejo de calidad. |
| `src/lib/research-intelligence/` + `sql/research-11d-engine.sql` | Research 11D: fuentes, evidencia, claims, dossier. |
| `src/lib/deep-work/` | Escritura profunda de capítulo con Research. |
| `src/lib/refinery/`, `refinery-execution/` | Auditoría y refinamiento de manuscrito. |
| `src/lib/provenance-bibliography/` | Compuerta de procedencia (afirmación → fuente). |
| `src/lib/bibliography-express/` | Bibliografía APA 7 por capítulo sin LLM (Crossref + OpenAlex). |
| `src/lib/harness/` | **Harness Core**: estados de job, ledger de costos, misiones, eventos, contrato de evidencia. |
| `src/lib/brain/` | Catálogo de agentes y skills. |

## Bibliografía Express

```powershell
npm run biblio:express -- manuscrito.md --out bibliografia.md --from-year 2010
```

Genera bibliografía por capítulo y consolidada. Las coincidencias son **candidatas** y requieren revisión humana. Detalle en `src/lib/bibliography-express/README.md`.

## Despliegue

`vercel.json` usa `vite build`. Las funciones de `api/` se enrutan con *rewrites*. Aplica los SQL de `sql/` (incluido `sql/harness-p0-job-scope.sql`) antes de usar los workers.
