import fs from "node:fs";

const workerFile =
  "api/research-worker.ts";

const testsFile =
  "scripts/research-11d-tests.mjs";

let worker =
  fs.readFileSync(
    workerFile,
    "utf8"
  );

let tests =
  fs.readFileSync(
    testsFile,
    "utf8"
  );

function must(ok, message) {
  if (!ok) {
    throw new Error(message);
  }
}

function section(
  text,
  startMarker,
  endMarker,
  label
) {
  const start =
    text.indexOf(startMarker);

  must(
    start >= 0,
    `No encontré inicio ${label}`
  );

  const end =
    text.indexOf(
      endMarker,
      start + startMarker.length
    );

  must(
    end > start,
    `No encontré final ${label}`
  );

  return {
    start,
    end,
    text:
      text.slice(start, end)
  };
}


// ============================================================
// 1. IMPORTAR CRITICAL RESOLVER
// ============================================================

if (
  !worker.includes(
    "resolveBlockingResearchGaps"
  )
) {
  const regex =
    /import\s*\{([\s\S]*?)\}\s*from\s*["']([^"']*research-intelligence-runtime)["'];?/;

  const match =
    worker.match(regex);

  must(
    match,
    "No encontré import del research runtime."
  );

  const names =
    match[1]
      .split(",")
      .map(
        value =>
          value.trim()
      )
      .filter(Boolean);

  names.push(
    "resolveBlockingResearchGaps"
  );

  const unique =
    Array.from(
      new Set(names)
    );

  const replacement =
`import {
  ${unique.join(",\n  ")}
} from "${match[2]}";`;

  worker =
    worker.replace(
      regex,
      replacement
    );

  console.log(
    "✅ resolveBlockingResearchGaps importado."
  );
}


// ============================================================
// 2. CAP ESPECIALIZADO
// ============================================================

if (
  !worker.includes(
    "MAX_CRITICAL_RESOLVER_QUERIES"
  )
) {
  const marker =
    "const MAX_GAP_SOURCES_PER_PASS = 6;";

  must(
    worker.includes(marker),
    "No encontré MAX_GAP_SOURCES_PER_PASS."
  );

  worker =
    worker.replace(
      marker,
      `${marker}
const MAX_CRITICAL_RESOLVER_QUERIES = 8;`
    );

  console.log(
    "✅ Resolver limitado a máximo 8 queries."
  );
}


// ============================================================
// 3. NUEVO STAGE DURABLE: CRITICAL_RESOLVE
// ============================================================

if (
  !worker.includes(
    'checkpoint.step==="CRITICAL_RESOLVE"'
  )
) {
  const marker =
    '    if(checkpoint.step==="DOSSIER"){';

  const pos =
    worker.indexOf(marker);

  must(
    pos >= 0,
    "No encontré DOSSIER."
  );

  const stage = `
    if(checkpoint.step==="CRITICAL_RESOLVE"){
      await heartbeat();

      const blockers=
        (
          checkpoint.gaps||
          checkpoint.dossier?.gaps||
          []
        )
          .filter(
            (gap:any)=>
              gap.severity==="CRITICAL" ||
              gap.severity==="HIGH"
          );

      const out=
        await resolveBlockingResearchGaps({
          topic:
            String(job.topic||""),

          gaps:
            blockers,

          evidence:
            checkpoint.evidence||[],

          sources:
            checkpoint.rankedSources||[],

          claims:
            checkpoint.claims||[],

          contradictions:
            checkpoint.contradictions||[]
        });

      const nextUsage=
        addUsage(
          checkpoint.usage,
          out.usage
        );

      const usedQueries=
        new Set<string>();

      const normalizeQuery=
        (value:any)=>
          String(value||"")
            .trim()
            .replace(/\\s+/g," ")
            .toLowerCase();

      for(
        const query
        of checkpoint.queries||[]
      ){
        const normalized=
          normalizeQuery(
            query?.query
          );

        if(normalized){
          usedQueries.add(
            normalized
          );
        }
      }

      for(
        const entry
        of checkpoint.gapClosureHistory||[]
      ){
        for(
          const query
          of Array.isArray(entry?.queries)
            ? entry.queries
            : []
        ){
          const normalized=
            normalizeQuery(query);

          if(normalized){
            usedQueries.add(
              normalized
            );
          }
        }
      }

      for(
        const query
        of checkpoint.gapQueries||[]
      ){
        const normalized=
          normalizeQuery(
            query?.query
          );

        if(normalized){
          usedQueries.add(
            normalized
          );
        }
      }

      const prepared:any[]=[];

      resolverQueries:
      for(
        const resolution
        of out.resolutions||[]
      ){
        if(
          resolution.status==="RESOLVED"
        ){
          continue;
        }

        for(
          const rawQuery
          of resolution.targetedQueries||[]
        ){
          const query=
            String(rawQuery||"")
              .trim()
              .replace(/\\s+/g," ");

          const normalized=
            normalizeQuery(query);

          if(
            !query ||
            !normalized ||
            usedQueries.has(normalized)
          ){
            continue;
          }

          usedQueries.add(
            normalized
          );

          prepared.push({
            gapId:
              resolution.gapId,

            query
          });

          if(
            prepared.length>=
            MAX_CRITICAL_RESOLVER_QUERIES
          ){
            break resolverQueries;
          }
        }
      }

      /*
       * Sin nuevas queries:
       * no inventamos evidencia y no hacemos loops.
       */
      if(!prepared.length){
        return release(
          {
            ...checkpoint,

            step:"PERSIST",

            usage:
              nextUsage,

            model:
              out.model,

            criticalResolutionLedger:
              out.resolutions,

            criticalResolverCalculations:
              out.calculations,

            criticalResolverActive:
              false,

            criticalResolverCompleted:
              true,

            gapClosureStopReason:
              "CRITICAL_RESOLVER_NO_NEW_QUERIES"
          },
          97,
          {
            critical_resolver:
              "NO_NEW_QUERIES",

            blockers:
              blockers.length
          }
        );
      }

      const questionByGap=
        new Map<string,string>();

      const gapQuestions=
        blockers.map(
          (gap:any,index:number)=>{

            const id=
              "CRQ_"+
              (index+1);

            questionByGap.set(
              String(gap.id||""),
              id
            );

            return {
              id,

              question:
                String(
                  gap.gap||""
                ),

              importance:
                gap.severity,

              evidenceNeeded:[
                "Primary or official evidence whenever required",
                "Exact figures, dates, periods and entity scope",
                "Independent corroboration for material conflicts",
                "Evidence that directly resolves this blocker"
              ]
            };
          }
        );

      const gapQueries=
        prepared.map(
          (entry:any,index:number)=>({

            id:
              "CRGAP_"+
              (index+1),

            query:
              entry.query,

            purpose:
              "Critical Evidence Resolver: "+
              String(
                blockers.find(
                  (gap:any)=>
                    String(gap.id||"")===
                    String(entry.gapId||"")
                )?.gap||""
              ).slice(0,500),

            questionIds:
              questionByGap.has(
                String(entry.gapId||"")
              )
                ? [
                    questionByGap.get(
                      String(entry.gapId||"")
                    )
                  ]
                : []
          })
        );

      return release(
        {
          ...checkpoint,

          step:"GAP_DISCOVER",

          usage:
            nextUsage,

          model:
            out.model,

          criticalResolverActive:
            true,

          criticalResolverCompleted:
            false,

          criticalResolutionLedger:
            out.resolutions,

          criticalResolverCalculations:
            out.calculations,

          criticalResolverQueries:
            gapQueries,

          gapQueries,

          gapQuestions,

          nextGapQueryIndex:
            0,

          gapSources:
            [],

          gapRankedSources:
            [],

          nextGapExtractIndex:
            0,

          nextGapEvidenceIndex:
            0,

          gapEvidenceAdded:
            0,

          gapClosureStopReason:
            null
        },
        96,
        {
          critical_resolver:
            "STARTED",

          blockers:
            blockers.length,

          resolver_queries:
            gapQueries.length
        }
      );
    }


`;

  worker =
    worker.slice(0,pos) +
    stage +
    worker.slice(pos);

  console.log(
    "✅ Stage CRITICAL_RESOLVE instalado."
  );
}


// ============================================================
// 4. VERIFIED CLAIMS ESTRICTO EN MÉTRICA DE MEJORA
// ============================================================

{
  const dossier =
    section(
      worker,
      '    if(checkpoint.step==="DOSSIER"){',
      '    if(checkpoint.step==="PERSIST"){',
      "DOSSIER"
    );

  let text =
    dossier.text;

  const start =
    text.indexOf(
      "      const verifiedClaims="
    );

  const end =
    text.indexOf(
      "      const classABSources=",
      start
    );

  must(
    start >= 0 &&
    end > start,
    "No encontré verifiedClaims."
  );

  const replacement =
`      const verifiedClaims=
        out.dossier.claims
          .filter(
            (c:any)=>
              c.status==="VERIFIED" &&
              Boolean(c.citationReady)
          )
          .length;

`;

  text =
    text.slice(0,start) +
    replacement +
    text.slice(end);

  worker =
    worker.slice(
      0,
      dossier.start
    ) +
    text +
    worker.slice(
      dossier.end
    );

  console.log(
    "✅ verifiedClaims = VERIFIED + citationReady."
  );
}


// ============================================================
// 5. DESPUÉS DE UN PASS DEL RESOLVER: REVIEW + PERSIST
// ============================================================

{
  const dossier =
    section(
      worker,
      '    if(checkpoint.step==="DOSSIER"){',
      '    if(checkpoint.step==="PERSIST"){',
      "DOSSIER resolver review"
    );

  if (
    !dossier.text.includes(
      "CRITICAL_RESOLVER_COMPLETE"
    )
  ) {
    const marker =
`      if(
        pass>0 &&
        !improved
      ){`;

    const pos =
      dossier.text.indexOf(marker);

    must(
      pos >= 0,
      "No encontré NO_MATERIAL_IMPROVEMENT."
    );

    const review = `
      /*
       * 11D.5:
       * el pass especializado ya volvió por
       * CLAIMS -> VERIFY -> GAPS -> DOSSIER.
       * Hacemos una adjudicación final y cerramos
       * el resolver sin iniciar otro loop.
       */
      if(
        checkpoint.criticalResolverActive
      ){
        const review=
          await resolveBlockingResearchGaps({
            topic:
              String(job.topic||""),

            gaps:
              out.dossier.gaps||[],

            evidence:
              checkpoint.evidence||[],

            sources:
              checkpoint.rankedSources||[],

            claims:
              checkpoint.claims||[],

            contradictions:
              checkpoint.contradictions||[]
          });

        const reviewedUsage=
          addUsage(
            nextUsage,
            review.usage
          );

        return release(
          {
            ...checkpoint,

            step:"PERSIST",

            dossier:
              out.dossier,

            usage:
              reviewedUsage,

            model:
              review.model,

            gapClosureHistory:
              history,

            criticalResolutionLedger:
              review.resolutions,

            criticalResolverCalculations:
              review.calculations,

            criticalResolverActive:
              false,

            criticalResolverCompleted:
              true,

            gapClosureStopReason:
              "CRITICAL_RESOLVER_COMPLETE"
          },
          97,
          {
            ready_for_writing:
              out.dossier.readyForWriting,

            critical_resolver:
              "COMPLETE",

            remaining_blockers:
              (
                out.dossier.gaps||[]
              )
                .filter(
                  (gap:any)=>
                    gap.severity==="CRITICAL" ||
                    gap.severity==="HIGH"
                )
                .length
          }
        );
      }


`;

    const updated =
      dossier.text.slice(0,pos) +
      review +
      dossier.text.slice(pos);

    worker =
      worker.slice(
        0,
        dossier.start
      ) +
      updated +
      worker.slice(
        dossier.end
      );

    console.log(
      "✅ Resolver review final instalado."
    );
  }
}


// ============================================================
// 6. MAX 2 PASSES GENÉRICOS -> CRITICAL_RESOLVE
// ============================================================

{
  const dossier =
    section(
      worker,
      '    if(checkpoint.step==="DOSSIER"){',
      '    if(checkpoint.step==="PERSIST"){',
      "DOSSIER MAX PASSES"
    );

  let text =
    dossier.text;

  const startMarker =
`      if(
        pass>=
        MAX_GAP_CLOSURE_PASSES
      ){`;

  const start =
    text.indexOf(startMarker);

  const end =
    text.indexOf(
      "      const gaps=",
      start
    );

  must(
    start >= 0 &&
    end > start,
    "No encontré MAX_GAP_CLOSURE_PASSES."
  );

  const replacement =
`      if(
        pass>=
        MAX_GAP_CLOSURE_PASSES
      ){
        const blockers=
          (
            out.dossier.gaps||[]
          )
            .filter(
              (gap:any)=>
                gap.severity==="CRITICAL" ||
                gap.severity==="HIGH"
            );

        if(
          blockers.length &&
          !checkpoint.criticalResolverCompleted &&
          !checkpoint.criticalResolverActive
        ){
          return release(
            {
              ...checkpoint,

              step:
                "CRITICAL_RESOLVE",

              dossier:
                out.dossier,

              usage:
                nextUsage,

              model:
                out.model,

              gapClosureHistory:
                history,

              criticalResolverBaseline:
                currentMetrics,

              gapClosureStopReason:
                null
            },
            96,
            {
              ready_for_writing:
                false,

              critical_resolver:
                "QUEUED",

              blockers:
                blockers.length
            }
          );
        }

        return release(
          {
            ...checkpoint,

            step:"PERSIST",

            dossier:
              out.dossier,

            usage:
              nextUsage,

            model:
              out.model,

            gapClosureHistory:
              history,

            gapClosureStopReason:
              "MAX_PASSES_REACHED"
          },
          97,
          {
            ready_for_writing:false,

            gap_passes:
              pass,

            gap_closure:
              "MAX_PASSES_REACHED"
          }
        );
      }


`;

  text =
    text.slice(0,start) +
    replacement +
    text.slice(end);

  worker =
    worker.slice(
      0,
      dossier.start
    ) +
    text +
    worker.slice(
      dossier.end
    );

  console.log(
    "✅ MAX_PASSES entrega blockers a CRITICAL_RESOLVE."
  );
}


// ============================================================
// 7. READY FOR WRITING: CERRAR ESTADO DEL RESOLVER
// ============================================================

{
  const dossier =
    section(
      worker,
      '    if(checkpoint.step==="DOSSIER"){',
      '    if(checkpoint.step==="PERSIST"){',
      "DOSSIER ready"
    );

  let text =
    dossier.text;

  const old =
`            gapClosureStopReason:
              "READY_FOR_WRITING"`;

  const replacement =
`            gapClosureStopReason:
              "READY_FOR_WRITING",

            criticalResolverCompleted:
              Boolean(
                checkpoint.criticalResolverActive
              ) ||
              Boolean(
                checkpoint.criticalResolverCompleted
              ),

            criticalResolverActive:
              false`;

  if (
    text.includes(old) &&
    !text.includes(
      'criticalResolverCompleted:\n              Boolean(\n                checkpoint.criticalResolverActive'
    )
  ) {
    text =
      text.replace(
        old,
        replacement
      );

    worker =
      worker.slice(
        0,
        dossier.start
      ) +
      text +
      worker.slice(
        dossier.end
      );

    console.log(
      "✅ READY_FOR_WRITING limpia estado del resolver."
    );
  }
}


// ============================================================
// 8. NO_NEW_SOURCES: NO DEJAR RESOLVER EN LOOP
// ============================================================

if (
  worker.includes(
    'gapClosureStopReason:\n              "NO_NEW_SOURCES"'
  ) &&
  !worker.includes(
    "criticalResolverNoNewSourcesHandled"
  )
) {
  worker =
    worker.replace(
`gapClosureStopReason:
              "NO_NEW_SOURCES"`,
`gapClosureStopReason:
              "NO_NEW_SOURCES",

            criticalResolverNoNewSourcesHandled:
              Boolean(
                checkpoint.criticalResolverActive
              ),

            criticalResolverCompleted:
              checkpoint.criticalResolverActive
                ? true
                : checkpoint.criticalResolverCompleted,

            criticalResolverActive:
              false`
    );

  console.log(
    "✅ NO_NEW_SOURCES cierra resolver correctamente."
  );
}


// ============================================================
// 9. ESCRIBIR WORKER
// ============================================================

fs.writeFileSync(
  workerFile,
  worker,
  "utf8"
);


// ============================================================
// 10. TESTS 11D.5
// ============================================================

if (
  !tests.includes(
    "11D.5 stable gap fingerprint"
  )
) {
  const lines =
    tests.split("\n");

  const insertAt =
    lines.findIndex(
      line =>
        line.includes(
          "Worker secret server-side"
        )
    );

  must(
    insertAt >= 0,
    "No encontré punto de inserción tests."
  );

  const additions = [
    'check("11D.5 stable gap fingerprint",runtime.includes("stableGapFingerprint"));',
    'check("11D.5 source authority independence",runtime.includes("researchSourceAuthorityKey"));',
    'check("11D.5 derived official calculation",runtime.includes("DERIVED_OFFICIAL_CALCULATION"));',
    'check("11D.5 Critical Evidence Resolver",runtime.includes("resolveBlockingResearchGaps"));',
    'check("11D.5 resolution ledger OPEN PARTIAL RESOLVED",runtime.includes(\'"OPEN","PARTIAL","RESOLVED"\')||runtime.includes(\'"OPEN",\\n        "PARTIAL",\\n        "RESOLVED"\'));',
    'check("11D.5 contradiction scope adjudication",runtime.includes("APPARENT_CONTRADICTION_RESOLVED_BY_SCOPE"));',
    'check("11D.5 worker CRITICAL_RESOLVE",worker.includes(\'checkpoint.step==="CRITICAL_RESOLVE"\'));',
    'check("11D.5 máximo 8 resolver queries",worker.includes("MAX_CRITICAL_RESOLVER_QUERIES = 8"));',
    'check("11D.5 resolver review final",worker.includes("CRITICAL_RESOLVER_COMPLETE"));',
    'check("11D.5 verifiedClaims exige citationReady",worker.includes(\'c.status==="VERIFIED" &&\')&&worker.includes("Boolean(c.citationReady)"));'
  ];

  lines.splice(
    insertAt,
    0,
    ...additions,
    ""
  );

  tests =
    lines.join("\n");

  fs.writeFileSync(
    testsFile,
    tests,
    "utf8"
  );

  console.log(
    "✅ 10 tests 11D.5 añadidos."
  );
}


// ============================================================
// 11. VALIDACIÓN ESTÁTICA
// ============================================================

const checks = [
  [
    "CRITICAL_RESOLVE",
    worker.includes(
      'checkpoint.step==="CRITICAL_RESOLVE"'
    )
  ],
  [
    "resolver import",
    worker.includes(
      "resolveBlockingResearchGaps"
    )
  ],
  [
    "resolver cap",
    worker.includes(
      "MAX_CRITICAL_RESOLVER_QUERIES = 8"
    )
  ],
  [
    "resolver ledger",
    worker.includes(
      "criticalResolutionLedger"
    )
  ],
  [
    "resolver review",
    worker.includes(
      "CRITICAL_RESOLVER_COMPLETE"
    )
  ],
  [
    "strict verified",
    worker.includes(
      'c.status==="VERIFIED" &&'
    ) &&
    worker.includes(
      "Boolean(c.citationReady)"
    )
  ]
];

for (
  const [label, ok]
  of checks
) {
  must(
    ok,
    `Validación 11D.5 falló: ${label}`
  );

  console.log(
    "✅",
    label
  );
}

console.log("");
console.log(
  "=============================================="
);
console.log(
  " 11D.5 WORKER PATCH OK"
);
console.log(
  "=============================================="
);

