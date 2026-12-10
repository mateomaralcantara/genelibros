// Generado desde research-worker.ts (paso CRITICAL_RESOLVE). Lógica sin cambios; ctx trae el estado del handler.
import { resolveBlockingResearchGaps, addUsage } from "../research-intelligence-runtime.js";
import type { StepCtx, StepResult } from "./context.js";

export async function runCriticalResolveStep(ctx: StepCtx): Promise<StepResult> {
  const { heartbeat, checkpoint, job, MAX_CRITICAL_RESOLVER_QUERIES, release } = ctx;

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
            .replace(/\s+/g," ")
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
        return {handled:true,value:(release(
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
        ))};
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

      return {handled:true,value:(release(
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
      ))};
    
  return undefined;
}
