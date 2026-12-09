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


// ============================================================
// 11D.5.1
// FINAL BLOCKER FOLLOW-UP
// ============================================================


// ------------------------------------------------------------
// A. CONSTANTE: MÁXIMO 4 QUERIES
// ------------------------------------------------------------

if (
  !worker.includes(
    "MAX_FINAL_BLOCKER_FOLLOWUP_QUERIES"
  )
) {
  const marker =
    "const MAX_CRITICAL_RESOLVER_QUERIES = 8;";

  must(
    worker.includes(marker),
    "No encontré MAX_CRITICAL_RESOLVER_QUERIES."
  );

  worker =
    worker.replace(
      marker,
      `${marker}
const MAX_FINAL_BLOCKER_FOLLOWUP_QUERIES = 4;`
    );

  console.log(
    "✅ Follow-up limitado a 4 queries."
  );
}


// ------------------------------------------------------------
// B. STAGE EXPLÍCITO FINAL_BLOCKER_FOLLOWUP
// ------------------------------------------------------------

if (
  !worker.includes(
    'checkpoint.step==="FINAL_BLOCKER_FOLLOWUP"'
  )
) {
  const marker =
    '    if(checkpoint.step==="CRITICAL_RESOLVE"){';

  const pos =
    worker.indexOf(marker);

  must(
    pos >= 0,
    "No encontré CRITICAL_RESOLVE."
  );

  const stage = `
    if(checkpoint.step==="FINAL_BLOCKER_FOLLOWUP"){
      await heartbeat();

      const followupQueries=
        Array.isArray(
          checkpoint.finalBlockerFollowupQueries
        )
          ? checkpoint.finalBlockerFollowupQueries
          : [];

      const followupQuestions=
        Array.isArray(
          checkpoint.finalBlockerFollowupQuestions
        )
          ? checkpoint.finalBlockerFollowupQuestions
          : [];

      /*
       * Nada nuevo que buscar:
       * finalizar conservadoramente.
       */
      if(!followupQueries.length){
        return release(
          {
            ...checkpoint,

            step:"PERSIST",

            criticalResolverActive:
              false,

            criticalResolverFollowupActive:
              false,

            criticalResolverFollowupCompleted:
              true,

            gapClosureStopReason:
              "FINAL_BLOCKER_FOLLOWUP_NO_NEW_QUERIES"
          },
          97,
          {
            final_blocker_followup:
              "NO_NEW_QUERIES"
          }
        );
      }

      return release(
        {
          ...checkpoint,

          step:"GAP_DISCOVER",

          criticalResolverActive:
            false,

          criticalResolverCompleted:
            true,

          criticalResolverFollowupActive:
            true,

          criticalResolverFollowupCompleted:
            false,

          gapQueries:
            followupQueries,

          gapQuestions:
            followupQuestions,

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
          final_blocker_followup:
            "STARTED",

          followup_queries:
            followupQueries.length
        }
      );
    }


`;

  worker =
    worker.slice(0,pos) +
    stage +
    worker.slice(pos);

  console.log(
    "✅ Stage FINAL_BLOCKER_FOLLOWUP instalado."
  );
}


// ------------------------------------------------------------
// C. REEMPLAZAR REVIEW FINAL 11D.5
// ------------------------------------------------------------

{
  const startMarker =
`      /*
       * 11D.5:
       * el pass especializado ya volvió por`;

  const endMarker =
`      if(
        pass>0 &&
        !improved
      ){`;

  const start =
    worker.indexOf(startMarker);

  const end =
    worker.indexOf(
      endMarker,
      start
    );

  must(
    start >= 0,
    "No encontré inicio del review 11D.5."
  );

  must(
    end > start,
    "No encontré final del review 11D.5."
  );

  const replacement = `
      /*
       * ======================================================
       * 11D.5.1 — FINAL BLOCKER FOLLOW-UP
       * ======================================================
       *
       * Dos situaciones:
       *
       * 1. Acaba de terminar CRITICAL_RESOLVE:
       *    adjudicamos nuevamente y, si aparecieron queries
       *    nuevas para blockers CRITICAL/HIGH, permitimos
       *    UNA sola micro-ronda adicional.
       *
       * 2. Acaba de terminar esa micro-ronda:
       *    adjudicación final y PERSIST obligatorio.
       *
       * Nunca existe un segundo follow-up.
       */

      if(
        checkpoint.criticalResolverFollowupActive
      ){
        const finalReview=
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

        const finalUsage=
          addUsage(
            nextUsage,
            finalReview.usage
          );

        return release(
          {
            ...checkpoint,

            step:"PERSIST",

            dossier:
              out.dossier,

            usage:
              finalUsage,

            model:
              finalReview.model,

            gapClosureHistory:
              history,

            criticalResolutionLedger:
              finalReview.resolutions,

            criticalResolverCalculations:
              finalReview.calculations,

            criticalResolverActive:
              false,

            criticalResolverCompleted:
              true,

            criticalResolverFollowupActive:
              false,

            criticalResolverFollowupCompleted:
              true,

            gapClosureStopReason:
              "FINAL_BLOCKER_FOLLOWUP_COMPLETE"
          },
          97,
          {
            ready_for_writing:
              out.dossier.readyForWriting,

            final_blocker_followup:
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


        /*
         * ------------------------------------------------------
         * DEDUPE DE TODAS LAS QUERIES YA EJECUTADAS
         * ------------------------------------------------------
         */

        const normalizeFollowupQuery=
          (value:any)=>
            String(value||"")
              .trim()
              .replace(/\\s+/g," ")
              .toLowerCase();

        const usedFollowupQueries=
          new Set<string>();

        const rememberFollowupQuery=
          (value:any)=>{
            const normalized=
              normalizeFollowupQuery(value);

            if(normalized){
              usedFollowupQueries.add(
                normalized
              );
            }
          };


        for(
          const query
          of checkpoint.queries||[]
        ){
          rememberFollowupQuery(
            query?.query||query
          );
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
            rememberFollowupQuery(
              query?.query||query
            );
          }
        }


        for(
          const query
          of checkpoint.criticalResolverQueries||[]
        ){
          rememberFollowupQuery(
            query?.query||query
          );
        }


        for(
          const query
          of checkpoint.gapQueries||[]
        ){
          rememberFollowupQuery(
            query?.query||query
          );
        }


        for(
          const query
          of checkpoint.finalBlockerFollowupQueries||[]
        ){
          rememberFollowupQuery(
            query?.query||query
          );
        }


        /*
         * ------------------------------------------------------
         * SOLO BLOCKERS ABIERTOS/PARCIALES.
         * CRITICAL SIEMPRE PRIMERO.
         * ------------------------------------------------------
         */

        const unresolved=
          (review.resolutions||[])
            .filter(
              (resolution:any)=>
                resolution.status!=="RESOLVED" &&
                (
                  resolution.severity==="CRITICAL" ||
                  resolution.severity==="HIGH"
                )
            )
            .sort(
              (a:any,b:any)=>{
                const rank:any={
                  CRITICAL:2,
                  HIGH:1
                };

                return(
                  (rank[b.severity]||0) -
                  (rank[a.severity]||0)
                );
              }
            );


        const dossierGaps=
          new Map(
            (
              out.dossier.gaps||[]
            ).map(
              (gap:any)=>[
                String(gap.id||""),
                gap
              ]
            )
          );


        const questionByGap=
          new Map<string,string>();

        const followupQuestions=
          unresolved.map(
            (
              resolution:any,
              index:number
            )=>{

              const id=
                "FBQ_"+(index+1);

              questionByGap.set(
                String(
                  resolution.gapId||""
                ),
                id
              );

              const gap:any=
                dossierGaps.get(
                  String(
                    resolution.gapId||""
                  )
                );

              return {
                id,

                question:
                  String(
                    gap?.gap ||
                    resolution.rationale ||
                    ""
                  ),

                importance:
                  resolution.severity,

                evidenceNeeded:[
                  "Primary or official evidence whenever the blocker requires it",
                  "Exact amounts, dates, periods, definitions and entity scope",
                  "Independent authority when corroboration is required",
                  "Evidence directly capable of closing the blocker"
                ]
              };
            }
          );


        const followupQueries:any[]=[];


        followupLoop:
        for(
          const resolution
          of unresolved
        ){
          for(
            const rawQuery
            of Array.isArray(
              resolution.targetedQueries
            )
              ? resolution.targetedQueries
              : []
          ){
            const query=
              String(rawQuery||"")
                .trim()
                .replace(/\\s+/g," ");

            const normalized=
              normalizeFollowupQuery(
                query
              );

            if(
              !query ||
              !normalized ||
              usedFollowupQueries.has(
                normalized
              )
            ){
              continue;
            }

            usedFollowupQueries.add(
              normalized
            );

            const gap:any=
              dossierGaps.get(
                String(
                  resolution.gapId||""
                )
              );

            followupQueries.push({
              id:
                "FBGAP_"+
                (
                  followupQueries.length+
                  1
                ),

              query,

              purpose:
                "Final Blocker Follow-up: "+
                String(
                  gap?.gap ||
                  resolution.rationale ||
                  ""
                ).slice(0,500),

              questionIds:
                questionByGap.has(
                  String(
                    resolution.gapId||""
                  )
                )
                  ? [
                      questionByGap.get(
                        String(
                          resolution.gapId||""
                        )
                      )
                    ]
                  : []
            });

            if(
              followupQueries.length>=
              MAX_FINAL_BLOCKER_FOLLOWUP_QUERIES
            ){
              break followupLoop;
            }
          }
        }


        /*
         * ------------------------------------------------------
         * SOLO UNA VEZ.
         * Si hay queries realmente nuevas, hacemos follow-up.
         * ------------------------------------------------------
         */

        if(
          followupQueries.length>0 &&
          !checkpoint.criticalResolverFollowupCompleted
        ){
          return release(
            {
              ...checkpoint,

              step:
                "FINAL_BLOCKER_FOLLOWUP",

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

              criticalResolverFollowupActive:
                false,

              criticalResolverFollowupCompleted:
                false,

              finalBlockerFollowupQueries:
                followupQueries,

              finalBlockerFollowupQuestions:
                followupQuestions,

              gapClosureStopReason:
                null
            },
            96,
            {
              ready_for_writing:
                false,

              final_blocker_followup:
                "QUEUED",

              followup_queries:
                followupQueries.length,

              unresolved_blockers:
                unresolved.length
            }
          );
        }


        /*
         * Sin queries nuevas:
         * terminar conservadoramente.
         */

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

            criticalResolverFollowupActive:
              false,

            criticalResolverFollowupCompleted:
              true,

            gapClosureStopReason:
              "CRITICAL_RESOLVER_COMPLETE_NO_NOVEL_FOLLOWUP"
          },
          97,
          {
            ready_for_writing:
              out.dossier.readyForWriting,

            critical_resolver:
              "COMPLETE",

            final_blocker_followup:
              "NO_NOVEL_QUERIES",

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

  worker =
    worker.slice(0,start) +
    replacement +
    worker.slice(end);

  console.log(
    "✅ Final review convertido en follow-up único."
  );
}


// ------------------------------------------------------------
// D. NO_NEW_SOURCES TAMBIÉN CIERRA FOLLOW-UP
// ------------------------------------------------------------

{
  const old =
`            criticalResolverActive:
              false`;

  /*
   * No hacemos replace global.
   * Buscamos únicamente el bloque que ya endurecimos
   * en 11D.5 mediante su marcador único.
   */

  const marker =
    "criticalResolverNoNewSourcesHandled:";

  const markerPos =
    worker.indexOf(marker);

  if(markerPos >= 0){
    const tailStart =
      worker.indexOf(
        old,
        markerPos
      );

    if(tailStart >= 0){
      const after =
        tailStart +
        old.length;

      const addition =
`,

            criticalResolverFollowupCompleted:
              checkpoint.criticalResolverFollowupActive
                ? true
                : checkpoint.criticalResolverFollowupCompleted,

            criticalResolverFollowupActive:
              false`;

      if(
        !worker
          .slice(
            tailStart,
            tailStart+700
          )
          .includes(
            "criticalResolverFollowupCompleted"
          )
      ){
        worker =
          worker.slice(0,after) +
          addition +
          worker.slice(after);

        console.log(
          "✅ NO_NEW_SOURCES limpia follow-up."
        );
      }
    }
  }
}


// ------------------------------------------------------------
// E. ESCRIBIR WORKER
// ------------------------------------------------------------

fs.writeFileSync(
  workerFile,
  worker,
  "utf8"
);


// ------------------------------------------------------------
// F. AÑADIR 6 TESTS
// ------------------------------------------------------------

if(
  !tests.includes(
    "11D.5.1 FINAL_BLOCKER_FOLLOWUP stage"
  )
){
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
    "No encontré punto de inserción de tests."
  );

  const additions = [

    'check("11D.5.1 FINAL_BLOCKER_FOLLOWUP stage",worker.includes(\'checkpoint.step==="FINAL_BLOCKER_FOLLOWUP"\'));',

    'check("11D.5.1 máximo 4 follow-up queries",worker.includes("MAX_FINAL_BLOCKER_FOLLOWUP_QUERIES = 4"));',

    'check("11D.5.1 follow-up una sola vez",worker.includes("criticalResolverFollowupCompleted")&&worker.includes("criticalResolverFollowupActive"));',

    'check("11D.5.1 dedupe queries previas",worker.includes("usedFollowupQueries")&&worker.includes("rememberFollowupQuery"));',

    'check("11D.5.1 CRITICAL tiene prioridad",worker.includes("const rank:any={")&&worker.includes("CRITICAL:2")&&worker.includes("HIGH:1"));',

    'check("11D.5.1 finaliza sin segundo loop",worker.includes("FINAL_BLOCKER_FOLLOWUP_COMPLETE"));'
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
    "✅ 6 pruebas 11D.5.1 añadidas."
  );
}


// ------------------------------------------------------------
// G. VALIDACIÓN ESTÁTICA DEL PATCH
// ------------------------------------------------------------

const checks = [
  [
    "FINAL_BLOCKER_FOLLOWUP",
    worker.includes(
      'checkpoint.step==="FINAL_BLOCKER_FOLLOWUP"'
    )
  ],

  [
    "MAX 4",
    worker.includes(
      "MAX_FINAL_BLOCKER_FOLLOWUP_QUERIES = 4"
    )
  ],

  [
    "followup active",
    worker.includes(
      "criticalResolverFollowupActive"
    )
  ],

  [
    "followup completed",
    worker.includes(
      "criticalResolverFollowupCompleted"
    )
  ],

  [
    "dedupe",
    worker.includes(
      "usedFollowupQueries"
    )
  ],

  [
    "final persist",
    worker.includes(
      "FINAL_BLOCKER_FOLLOWUP_COMPLETE"
    )
  ]
];

for(
  const [label,ok]
  of checks
){
  must(
    ok,
    `Falló validación: ${label}`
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
  " 11D.5.1 PATCH OK"
);
console.log(
  "=============================================="
);

