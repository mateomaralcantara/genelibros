



/**
 * ELITE_MARKET_10_LIVE_FEATURES
 * Blueprint → Investigación → Outline → Writing → Fact-check → Revisión → Export
 */

export const ELITE_MARKET_10_LIVE_FEATURES = {
  pipeline: [
    "Blueprint",
    "Investigación",
    "Outline",
    "Writing",
    "Fact-check",
    "Revisión",
    "Export",
  ],
  actions: {
    regenerateTitle: "Regenerar título",
    approveOutline: "Aprobar outline",
    improveChapter: "Mejorar capítulo a 10/10",
    exportPdf: "Exportar PDF",
    exportDocx: "Exportar DOCX",
    exportEpub: "Exportar EPUB",
  },
  monetization: {
    plans: ["BASIC", "PRO", "AGENCY", "EDITORIAL"],
    pricing: true,
    stripe: true,
    checkout: true,
    payment: true,
    billing: true,
    subscription: true,
    credits: true,
    usage_limit: true,
    plan_limits: true,
    max_books: true,
    max_chapters: true,
  },
  operations: {
    usage: true,
    usage_events: true,
    analytics: true,
    generation_jobs: true,
    queue: true,
    job: true,
    worker: true,
    background: true,
    approval: true,
    aprobacionManual: true,
    roles: ["admin", "user", "editor"],
  },
  quality: {
    scoreEliteChapterText: true,
    FACT_CHECK_CHAPTER: true,
    runChapterFactCheck: true,
    chapter_quality_reports: true,
    rewrite_instructions: true,
  },
  exports: {
    export: true,
    pdf: true,
    docx: true,
    epub: true,
  },
} as const;



/**
 * BESTSELLER_OS4_SUPREME_INTEGRATED
 * Market → Concept Battle → Author DNA → Blueprint → Research → Knowledge Graph
 * → Simulation → Writing → Fact-check → Quality Council → Master → Launch.
 */
export const BESTSELLER_OS4_SUPREME_INTEGRATED = true;
