// Generado desde research-worker.ts (paso DOSSIER). Lógica sin cambios; ctx trae el estado del handler.
import { buildDossier, addUsage, resolveBlockingResearchGaps } from "../research-intelligence-runtime.js";
import type { StepCtx, StepResult } from "./context.js";

export async function runDossierStep(ctx: StepCtx): Promise<StepResult> {
  const { heartbeat, checkpoint, job, release, researchFirstPassOnly, researchBudgetGuard, researchMaxCalls, researchMaxQueries, researchMaxSources, MAX_FINAL_BLOCKER_FOLLOWUP_QUERIES, MAX_GAP_CLOSURE_PASSES, MAX_GAP_QUERIES_PER_PASS } = ctx;

      await heartbeat();

      const out=
        await buildDossier({
          title:
            String(
              checkpoint.projectTitle||
              "Libro"
            )+
            ": "+
            String(job.topic||""),
          questions:
            checkpoint.strategy
              ?.questions||[],
          sources:
            checkpoint.rankedSources||[],
          evidence:
            checkpoint.evidence||[],
          claims:
            checkpoint.claims||[],
          contradictions:
            checkpoint.contradictions||[],
          gaps:
            checkpoint.gaps||[]
        });

      const nextUsage=
        addUsage(
          checkpoint.usage,
          out.usage
        );

      const pass=
        Number(
          checkpoint.gapClosurePass||0
        );

      const criticalGaps=
        out.dossier.gaps
          .filter(
            (g:any)=>
              g.severity==="CRITICAL"
          )
          .length;

      const highGaps=
        out.dossier.gaps
          .filter(
            (g:any)=>
              g.severity==="HIGH"
          )
          .length;

      const verifiedClaims=
        out.dossier.claims
          .filter(
            (c:any)=>
              c.status==="VERIFIED" &&
              Boolean(c.citationReady)
          )
          .length;

      const classABSources=
        out.dossier.sources
          .filter(
            (s:any)=>
              s.sourceClass==="A" ||
              s.sourceClass==="B"
          )
          .length;

      const currentMetrics={
        coverage:
          Number(
            out.dossier.coverageScore||0
          ),
        evidence:
          out.dossier.evidence.length,
        evidenceScore:
          Number(
            out.dossier.evidenceScore||0
          ),
        claims:
          out.dossier.claims.length,
        verifiedClaims,
        classABSources,
        criticalGaps,
        highGaps,
        factual:
          Number(
            out.dossier
              .factualConfidenceScore||0
          )
      };

      let history=[
        ...(checkpoint.gapClosureHistory||[])
      ];

      let improved=true;

      if(
        pass>0 &&
        checkpoint.gapBaseline
      ){
        const baseline=
          checkpoint.gapBaseline;

        improved=
          Boolean(
            out.dossier.readyForWriting
          ) ||
          currentMetrics.coverage >=
            Number(
              baseline.coverage||0
            ) + 0.25 ||
          currentMetrics.evidence >
            Number(
              baseline.evidence||0
            ) ||
          currentMetrics.claims >
            Number(
              baseline.claims||0
            ) ||
          currentMetrics.verifiedClaims >
            Number(
              baseline.verifiedClaims||0
            ) ||
          currentMetrics.classABSources >
            Number(
              baseline.classABSources||0
            ) ||
          currentMetrics.criticalGaps <
            Number(
              baseline.criticalGaps||0
            );

        history=[
          ...history,
          {
            pass,
            queries:
              (checkpoint.gapQueries||[])
                .map(
                  (q:Record<string, unknown>)=>
                    String(q?.query||"")
                )
                .filter(Boolean),
            baseline,
            after:currentMetrics,
            newSources:
              (checkpoint.gapRankedSources||[])
                .length,
            newEvidence:
              Number(
                checkpoint.gapEvidenceAdded||0
              ),
            improved
          }
        ];
      }

      if(out.dossier.readyForWriting){

        return {handled:true,value:(release(
          {
            ...checkpoint,
            step:"PERSIST",
            dossier:out.dossier,
            usage:nextUsage,
            model:out.model,
            gapClosureHistory:history,
            gapClosureStopReason:
              "READY_FOR_WRITING",

            criticalResolverCompleted:
              Boolean(
                checkpoint.criticalResolverActive
              ) ||
              Boolean(
                checkpoint.criticalResolverCompleted
              ),

            criticalResolverActive:
              false
          },
          97,
          {
            ready_for_writing:true,
            coverage_score:
              out.dossier.coverageScore,
            evidence_score:
              out.dossier.evidenceScore,
            factual_confidence_score:
              out.dossier
                .factualConfidenceScore,
            gap_passes:pass,
            gap_closure:
              "READY_FOR_WRITING"
          }
        ))};
      }



      if(researchFirstPassOnly){
        return {handled:true,value:(release(
          {
            ...checkpoint,
            step:"PERSIST",
            dossier:out.dossier,
            usage:nextUsage,
            model:out.model,
            gapClosureHistory:history,
            gapClosureStopReason:"RESEARCH_CREDIT_GUARD_FIRST_PASS_COMPLETE",
            budgetGuard:{
              ...researchBudgetGuard,
              enabled:true,firstPassOnly:true,
              maxCalls:researchMaxCalls,maxQueries:researchMaxQueries,maxSources:researchMaxSources,
              callsUsed:Number(nextUsage?.calls||0),firstPassComplete:true
            }
          },
          97,
          {
            ready_for_writing:false,
            gap_closure:"RESEARCH_CREDIT_GUARD_FIRST_PASS_COMPLETE",
            calls:Number(nextUsage?.calls||0),max_calls:researchMaxCalls,
            sources:out.dossier.sources.length,evidence:out.dossier.evidence.length,
            claims:out.dossier.claims.length,gaps:out.dossier.gaps.length,
            coverage_score:out.dossier.coverageScore,
            evidence_score:out.dossier.evidenceScore,
            factual_confidence_score:out.dossier.factualConfidenceScore
          }
        ))};
      }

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

        return {handled:true,value:(release(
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
        ))};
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
          (value:unknown)=>
            String(value||"")
              .trim()
              .replace(/\s+/g," ")
              .toLowerCase();

        const usedFollowupQueries=
          new Set<string>();

        const rememberFollowupQuery=
          (value:unknown)=>{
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
              (resolution:Record<string, unknown>)=>
                resolution.status!=="RESOLVED" &&
                (
                  resolution.severity==="CRITICAL" ||
                  resolution.severity==="HIGH"
                )
            )
            .sort(
              (a:any,b:any)=>{
                const rank:unknown={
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
              resolution:Record<string, unknown>,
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

              const gap:Record<string, unknown>=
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


        const followupQueries:unknown[]=[];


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
                .replace(/\s+/g," ");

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

            const gap:Record<string, unknown>=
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
          return {handled:true,value:(release(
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
          ))};
        }


        /*
         * Sin queries nuevas:
         * terminar conservadoramente.
         */

        return {handled:true,value:(release(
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
        ))};
      }


      if(
        pass>0 &&
        !improved
      ){

        return {handled:true,value:(release(
          {
            ...checkpoint,
            step:"PERSIST",
            dossier:out.dossier,
            usage:nextUsage,
            model:out.model,
            gapClosureHistory:history,
            gapClosureStopReason:
              "NO_MATERIAL_IMPROVEMENT"
          },
          97,
          {
            ready_for_writing:false,
            gap_passes:pass,
            gap_closure:
              "NO_MATERIAL_IMPROVEMENT"
          }
        ))};
      }

      if(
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
          return {handled:true,value:(release(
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
          ))};
        }

        return {handled:true,value:(release(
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
        ))};
      }


      const gaps=
        out.dossier.gaps||[];

      const criticalGapsForClosure=
        gaps.filter(
          (g:any)=>
            g.severity==="CRITICAL"
        );

      const highGapsForClosure=
        gaps.filter(
          (g:any)=>
            g.severity==="HIGH"
        );

      /*
       * 11D.4:
       * Mientras exista UN gap CRITICAL,
       * toda la ronda se dedica exclusivamente
       * a los CRITICAL.
       *
       * HIGH solo entra cuando CRITICAL=0.
       */
      const eligibleGaps=
        criticalGapsForClosure.length
          ? criticalGapsForClosure
          : highGapsForClosure.length
            ? highGapsForClosure
            : gaps.filter(
                (g:any)=>
                  g.severity==="MEDIUM"
              );

      const nextGapQuestionPass=
        pass+1;

      const gapQuestions=
        eligibleGaps.map(
          (gap:any,index:number)=>({
            id:
              "GQ"+
              nextGapQuestionPass+
              "_"+
              (index+1),

            question:
              String(
                gap?.gap||""
              ),

            importance:
              gap?.severity==="CRITICAL"
                ? "CRITICAL"
                : gap?.severity==="HIGH"
                  ? "HIGH"
                  : "MEDIUM",

            evidenceNeeded:[
              "Direct evidence that specifically resolves this research gap",
              "Exact figures, dates and measurement periods when applicable",
              "Primary or official source whenever available",
              "Current data when the gap explicitly requires current information",
              "Independent corroboration when the factual claim is material"
            ]
          })
        );

      const gapQuestionIdByGap=
        new Map(
          eligibleGaps.map(
            (gap:any,index:number)=>[
              String(
                gap?.id||
                gap?.gap||
                index
              ),

              gapQuestions[index]?.id
            ]
          )
        );

      const usedQueries=
        new Set<string>();

      const normalizeQuery=
        (value:unknown)=>
          String(value||"")
            .trim()
            .replace(/\s+/g," ")
            .toLowerCase();

      for(
        const query of
        checkpoint.queries||[]
      ){
        const normalized=
          normalizeQuery(query?.query);

        if(normalized){
          usedQueries.add(normalized);
        }
      }

      for(
        const entry of history
      ){
        for(
          const query of
          Array.isArray(entry?.queries)
            ? entry.queries
            : []
        ){
          const normalized=
            normalizeQuery(query);

          if(normalized){
            usedQueries.add(normalized);
          }
        }
      }

      for(
        const query of
        checkpoint.gapQueries||[]
      ){
        const normalized=
          normalizeQuery(query?.query);

        if(normalized){
          usedQueries.add(normalized);
        }
      }

      const selectedQueries:unknown[]=[];

      outer:
      for(
        const gap of eligibleGaps
      ){

        const gapQuestionId=
          gapQuestionIdByGap.get(
            String(
              gap?.id||
              gap?.gap||
              ""
            )
          )||"";

        const recommended=
          Array.isArray(
            gap?.recommendedQueries
          )
            ? gap.recommendedQueries
            : [];

        for(
          const rawQuery of recommended
        ){
          const query=
            String(rawQuery||"")
              .trim()
              .replace(/\s+/g," ");

          const normalized=
            normalizeQuery(query);

          if(
            !query ||
            !normalized ||
            usedQueries.has(normalized)
          ){
            continue;
          }

          usedQueries.add(normalized);

          selectedQueries.push({
            query,
            purpose:
              "Close research gap: "+
              String(gap?.gap||"")
                .slice(0,500),
            questionIds:gapQuestionId?[gapQuestionId]:[]
          });

          if(
            selectedQueries.length>=
            MAX_GAP_QUERIES_PER_PASS
          ){
            break outer;
          }
        }
      }

      if(!selectedQueries.length){

        return {handled:true,value:(release(
          {
            ...checkpoint,
            step:"PERSIST",
            dossier:out.dossier,
            usage:nextUsage,
            model:out.model,
            gapClosureHistory:history,
            gapClosureStopReason:
              "NO_ELIGIBLE_GAP_QUERIES"
          },
          97,
          {
            ready_for_writing:false,
            gap_passes:pass,
            gap_closure:
              "NO_ELIGIBLE_GAP_QUERIES"
          }
        ))};
      }

      const nextPass=
        pass+1;

      const gapQueries=
        selectedQueries.map(
          (query:Record<string, unknown>,index:number)=>({
            id:
              "GAP"+
              nextPass+
              "_"+
              (index+1),
            query:query.query,
            purpose:query.purpose,
            questionIds:
              query.questionIds
          })
        );

      return {handled:true,value:(release(
        {
          ...checkpoint,
          step:"GAP_DISCOVER",
          dossier:out.dossier,
          usage:nextUsage,
          model:out.model,

          gapClosurePass:
            nextPass,

          gapClosureHistory:
            history,

          gapClosureStopReason:
            null,

          gapBaseline:
            currentMetrics,

          gapQueries,

          gapQuestions,

          nextGapQueryIndex:0,

          gapSources:[],

          gapRankedSources:[],

          nextGapExtractIndex:0,

          nextGapEvidenceIndex:0,

          gapEvidenceAdded:0
        },
        pass>0?96:94,
        {
          ready_for_writing:false,
          gap_closure:
            "START_PASS",
          gap_pass:
            nextPass,
          gap_queries:
            gapQueries.length,
          critical_gaps:
            criticalGaps,
          high_gaps:
            highGaps,
          coverage_score:
            out.dossier.coverageScore,
          evidence:
            out.dossier.evidence.length,
          claims:
            out.dossier.claims.length
        }
      ))};
    
  return undefined;
}
