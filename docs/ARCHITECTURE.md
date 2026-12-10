# Arquitectura de GeneLibros

Documento de referencia: cómo viaja una idea desde el primer clic hasta el libro exportado, y cómo se organizan los agentes. Todo lo descrito existe en el código; lo pendiente está marcado.

## 1. Flujo de extremo a extremo

```
Clic inicial
 └─ AuthScreen (Supabase Auth) ─ profiles / access_requests (aprobación) ─ device gate (1 dispositivo activo)
     └─ Chat: idea del libro ─ handleStartNewBook ─ crea proyecto (Supabase)
         ├─ MODO SIMPLE (Composer):  /api/composer → GENERATE_PROPOSAL → GENERATE_INTRODUCTION → GENERATE_CHAPTER
         │       └─ autoExtendChapterDev (alarga al objetivo de palabras)
         └─ MODO AGÉNTICO (OS4):  15 etapas · 18 agentes · consejo de calidad · hasta 3 reparaciones
                 ├─ en cliente:  src/lib/os4/orchestrator.ts
                 └─ durable:     job OS4_FULL_BOOK → os4-worker (claim · heartbeat · release · complete · fail)
     └─ Subsistemas por job (cada uno con su cola y worker):
         Research 11D → Deep Work 11C → Refinery 11B → Provenance 12B (+ Bibliografía Express)
     └─ Exportación: /api/export → PDF · DOCX · EPUB
```

### Etapas de OS4
`MARKET → CONCEPT_BATTLE → AUTHOR_DNA → BLUEPRINT → RESEARCH → KNOWLEDGE_GRAPH → SIMULATION → CHIEF_APPROVAL → WRITING → FACT_CHECK → QUALITY_COUNCIL → MASTER_EDIT → PUBLISHING → LAUNCH → LEARNING`

Umbrales (`src/lib/os4/config.ts`): capítulo 9,2 · hechos 9,4 · continuidad 9,0 · reparaciones ≤ 3. Nota de calidad = 72 % juez IA + 20 % revisores + 8 % señales determinísticas. El consejo ejecuta 4 revisores en paralelo (hechos, continuidad, estilo, crítico adversarial).

## 2. Agentes y skills

`src/lib/brain/agent-registry.ts` es el catálogo único: **58 agentes** (36 READY, 22 PLANNED) y **146 skills** (capacidades). Familias: CREATOR, RESEARCH, EDITORIAL, REFINERY, DEEP_WORK, PUBLISHING (listos) y SERIES (planeada). Los 18 agentes de OS4 están definidos en `OS4_AGENT_MODEL_CLASS`.

Consulta el detalle con `npm run evaluate:agents` (agente, familia, modelo, estado, skills y referencias en runtime).

## 3. Harness Core (`src/lib/harness/`)

Núcleo común que coordina los agentes, controla recursos y valida resultados. Es lógica pura y probada.

| Módulo | Responsabilidad |
|---|---|
| `mission.ts` | Convierte un objetivo («bibliografía a los 19 capítulos sin modificar su contenido») en tareas con dependencias, agente del catálogo, presupuesto y restricciones. `authorizeJob`/`isJobAuthorized` forman el *scope guard*. |
| `job-state.ts` | Máquina de estados (QUEUED, RUNNING, RETRYING, BUDGET_PAUSED, NEEDS_REVIEW, COMPLETED, FAILED, DEAD_LETTER). `COMPLETED` solo con artefacto válido. |
| `ledger.ts` + `pricing.ts` | Costo por modelo, tarea, agente y capítulo; presupuesto en dinero y en llamadas, evaluado **antes** de llamar al modelo. Un modelo sin tarifa usa precio conservador (nunca 0) y queda marcado como estimado. |
| `events.ts` | Registro de eventos append-only, serializable a JSONL, para auditoría. |
| `evidence-contract.ts` | Contrato común Libro → Capítulo → Afirmación → Evidencia → Fuente. Valida huérfanos, enlaces rotos, IDs duplicados y verificaciones falsas. |

### Garantías ya aplicadas en el runtime
- **Reclamo por ID:** `research_claim_job_scoped` + `x-research-job-id`/`--job`/`RESEARCH_WORKER_JOB_ID`; `RESEARCH_REQUIRE_JOB_ID=1` bloquea el reclamo global (`sql/harness-p0-job-scope.sql`).
- **Estados verdaderos:** `research_complete_job` exige dossier (si no, `NEEDS_REVIEW`); el Credit Guard pausa en `BUDGET_PAUSED` (reanudable con `research_resume_budget_paused`).
- **Costos:** `os4-runtime` y el worker de Research usan `harness/pricing`.

## 4. Colas de jobs
Cada subsistema tiene su tabla de jobs y funciones `*_claim_job / heartbeat / release / complete / fail / sweep` con *lease* y reintentos exponenciales (DEAD_LETTER a los 6 intentos).

## 5. Seguridad
RLS en las tablas de usuario; workers autenticados con secreto; funciones de cola sin acceso para `anon`/`authenticated`; protección SSRF en la ingesta de documentos (`src/server/safe-fetch.ts`); límite de uso por usuario (`src/server/rate-limit.ts`).

## 6. Pruebas
`npm test`. Incluye `node:test` sobre el Harness y la Bibliografía, y **el SQL real ejecutado en Postgres embebido (PGlite)**. `npm run verify:consolidated` comprueba que los parches históricos (archivados en `scripts/archive/patches/`) son no-op sobre el código actual.

## 7. Pendiente (honesto)
- Unificar las colas de Research, Deep Work, Refinery y Provenance bajo un único scheduler del Harness.
- Que OS4 y el Composer compartan el mismo almacén de manuscrito y el contrato de evidencia.
- Reducir los `any` restantes (~870) tipando los datos reales de Supabase/Gemini (los 39 seguros ya se convirtieron con tsc como árbitro).
- Pruebas de punta a punta con Supabase real y LLM simulado.
- Tests heredados desactualizados (ver `npm run evaluate`).

## Skills por fase (`src/lib/skills/`)

Cada una de las 23 fases (del prompt al cierre) tiene una `SkillSpec` con: misión, entradas, procedimiento paso a paso, reglas duras, prohibiciones, rúbrica puntuada (pesos suman 100), autocomprobación, fallos típicos, escalamiento y contrato de traspaso. `composeSkillBlock` la convierte en instrucciones que se anteponen al prompt del agente (≈600 tokens por llamada).

| Archivo | Fases |
|---|---|
| `phases-intake.ts` | PROMPT_INTAKE, ACCESS_GATE, PROJECT_SETUP, OUTLINE |
| `phases-design.ts` | MARKET, CONCEPT_BATTLE, AUTHOR_DNA, BLUEPRINT, RESEARCH, KNOWLEDGE_GRAPH, SIMULATION, CHIEF_APPROVAL |
| `phases-production.ts` | WRITING, FACT_CHECK, QUALITY_COUNCIL (5 agentes con enfoque propio), MASTER_EDIT |
| `phases-closing.ts` | REFINERY, PROVENANCE, PUBLISH_GATE, PUBLISHING, EXPORT, LAUNCH, LEARNING |

**Conexión de cada fase:**
- *Inyectadas en el prompt:* los 18 agentes de OS4 y el escritor (WRITING); PROMPT_INTAKE y OUTLINE en la propuesta del composer (`api/composer.ts`); REFINERY en la refinería (`refinery-execution-runtime.ts`).
- *Contratos ejecutables* (`tests/unit/phase-contracts.test.mjs`, `outline-skill-contract.test.ts`): ACCESS_GATE (aprobación → cuota, guardia en cada endpoint con modelo), PROJECT_SETUP (usuario autenticado y estado inicial), OUTLINE (numeración y títulos), PROVENANCE y PUBLISH_GATE (el gate precede a la publicación), EXPORT (validación de formato).

**Brechas conocidas que las skills declaran** (no se ocultan): el guard de acceso deja pasar por defecto si la base de datos no responde (`ACCESS_GATE_FAIL_CLOSED=true` lo vuelve estricto); `createProject` no usa clave de idempotencia; `/api/export` solo valida el contrato y los archivos se generan en el cliente (PDF y Word); el esquema de respaldo puede incrustar el prompt completo en los dos primeros títulos.

## Estructura modular (refactor de tamaño de archivos)

| Antes | Ahora |
|---|---|
| `research-worker.ts` (2814 líneas, un solo `handler`) | `vercel-handlers/research-worker.ts` (reclamo, presupuesto, despacho) + `src/server/research-worker/` con un módulo por paso (`step-*.ts`), `steps.ts` (orden de la máquina de estados), `context.ts` (`StepCtx`) y `shared.ts` |
| `App.tsx` (2562 líneas) | `App.tsx` (componente) + `src/lib/app/` (helpers de outline/título, config de desarrollo, 5 fábricas de hooks) + `components/AccessProcessingScreen.tsx`, `components/DeviceSessionScreen.tsx` |
| `research-intelligence-runtime.ts` (1938) | runtime + `research-core.ts` (utilidades, Gemini, JSON) + `research-net.ts` (descarga pública segura, anti-SSRF) |
| `api/os4-worker.ts` (1719) | handler + `src/server/os4-worker-lib.ts` |

Las pruebas que inspeccionan fuente leen el conjunto con `tests/read-worker.mjs` (`readWorkerSource`, `readAppSource`, `readRuntimeSource`).
