import fs from "node:fs";

const workerFile =
  "api/research-worker.ts";

const testsFile =
  "scripts/research-11d-tests.mjs";

function read(file) {
  return fs
    .readFileSync(file, "utf8")
    .replace(/\r\n/g, "\n");
}

function write(file, value) {
  fs.writeFileSync(
    file,
    value,
    "utf8"
  );
}

function occurrences(source, needle) {
  return source.split(needle).length - 1;
}

function replaceOnce(
  source,
  oldValue,
  newValue,
  label
) {
  const count =
    occurrences(source, oldValue);

  if (count !== 1) {
    throw new Error(
      `${label}: esperaba 1 coincidencia; encontré ${count}.`
    );
  }

  return source.replace(
    oldValue,
    newValue
  );
}

function replaceWithinStep(
  source,
  step,
  nextStep,
  oldValue,
  newValue
) {
  const startMarker =
    `    if(checkpoint.step==="${step}"){`;

  const endMarker =
    `    if(checkpoint.step==="${nextStep}"){`;

  const start =
    source.indexOf(startMarker);

  const end =
    source.indexOf(
      endMarker,
      start + startMarker.length
    );

  if (
    start < 0 ||
    end < 0 ||
    end <= start
  ) {
    throw new Error(
      `No pude aislar etapa ${step}.`
    );
  }

  const before =
    source.slice(0, start);

  let section =
    source.slice(start, end);

  const after =
    source.slice(end);

  if (section.includes(newValue)) {
    return source;
  }

  if (!section.includes(oldValue)) {
    throw new Error(
      `No encontré patrón esperado dentro de ${step}.`
    );
  }

  section =
    section.replace(
      oldValue,
      newValue
    );

  return before + section + after;
}

let worker =
  read(workerFile);

// ==========================================================
// 1. CONSTANTES DE SEGURIDAD 11D.3
// ==========================================================

if (
  !worker.includes(
    "MAX_GAP_CLOSURE_PASSES"
  )
) {

  const adminMatch =
    worker.match(
      /^\s*let admin[^\n]*$/m
    );

  if (
    !adminMatch ||
    adminMatch.index == null
  ) {
    throw new Error(
      "No encontré declaración let admin para insertar constantes."
    );
  }

  const constants = `
const MAX_GAP_CLOSURE_PASSES = 2;
const MAX_GAP_QUERIES_PER_PASS = 12;
const MAX_GAP_SOURCES_PER_PASS = 6;
`;

  worker =
    worker.slice(
      0,
      adminMatch.index
    ) +
    constants +
    "\n" +
    worker.slice(
      adminMatch.index
    );

  console.log(
    "✅ Límites 11D.3 instalados."
  );
}

// ==========================================================
// 2. EVITAR REGRESIÓN VISUAL DEL PROGRESO
//    DURANTE REANÁLISIS GAP CLOSURE
// ==========================================================

worker = replaceWithinStep(
  worker,
  "CLAIMS",
  "CONTRADICTIONS",
  "},79,{claims:out.claims.length});",
  "},Number(checkpoint.gapClosurePass||0)>0?96:79,{claims:out.claims.length});"
);

worker = replaceWithinStep(
  worker,
  "CONTRADICTIONS",
  "VERIFY",
  "},83,{contradictions:out.contradictions.length});",
  "},Number(checkpoint.gapClosurePass||0)>0?96:83,{contradictions:out.contradictions.length});"
);

worker = replaceWithinStep(
  worker,
  "VERIFY",
  "CITATIONS",
  "},87);",
  "},Number(checkpoint.gapClosurePass||0)>0?96:87);"
);

worker = replaceWithinStep(
  worker,
  "CITATIONS",
  "GAPS",
  "},90);",
  "},Number(checkpoint.gapClosurePass||0)>0?96:90);"
);

worker = replaceWithinStep(
  worker,
  "GAPS",
  "DOSSIER",
  "},93,{gaps:out.gaps.length});",
  "},Number(checkpoint.gapClosurePass||0)>0?96:93,{gaps:out.gaps.length});"
);

console.log(
  "✅ Progreso durable adaptado a gap closure."
);

// ==========================================================
// 3. NUEVAS ETAPAS GAP_*
// ==========================================================

if (
  !worker.includes(
    'checkpoint.step==="GAP_DISCOVER"'
  )
) {

  const dossierMarker =
    '    if(checkpoint.step==="DOSSIER"){';

  const dossierIndex =
    worker.indexOf(dossierMarker);

  if (dossierIndex < 0) {
    throw new Error(
      "No encontré etapa DOSSIER."
    );
  }

  const gapStages = `
    if(checkpoint.step==="GAP_DISCOVER"){
      const queries=checkpoint.gapQueries||[];
      const index=Number(checkpoint.nextGapQueryIndex||0);

      if(index>=queries.length){
        return release(
          {...checkpoint,step:"GAP_RANK"},
          96,
          {
            gap_pass:Number(checkpoint.gapClosurePass||0),
            gap_queries:queries.length,
            discovered_gap_sources:(checkpoint.gapSources||[]).length
          }
        );
      }

      await heartbeat();

      try{
        const out=await discoverGroundedSources({
          query:queries[index]
        });

        const merged=mergeSources(
          checkpoint.gapSources||[],
          out.sources
        );

        return release(
          {
            ...checkpoint,
            step:"GAP_DISCOVER",
            nextGapQueryIndex:index+1,
            gapSources:merged,
            usage:addUsage(
              checkpoint.usage,
              out.usage
            ),
            model:out.model
          },
          96,
          {
            gap_pass:Number(checkpoint.gapClosurePass||0),
            gap_query:index+1,
            gap_queries:queries.length,
            gap_sources:merged.length
          }
        );

      }catch(error:any){

        const warnings=[
          ...(checkpoint.warnings||[]),
          "Gap search query "+
            (index+1)+
            ": "+
            (error?.message||
              "grounding search failed")
        ];

        return release(
          {
            ...checkpoint,
            step:"GAP_DISCOVER",
            nextGapQueryIndex:index+1,
            warnings
          },
          96,
          {
            gap_pass:Number(checkpoint.gapClosurePass||0),
            gap_query:index+1,
            gap_search_failed:true
          }
        );
      }
    }

    if(checkpoint.step==="GAP_RANK"){
      const existing=
        checkpoint.rankedSources||[];

      const knownUrls=
        new Set(
          existing
            .map((s:any)=>
              String(s?.url||"").trim()
            )
            .filter(Boolean)
        );

      const candidates=
        (checkpoint.gapSources||[])
          .filter(
            (s:any)=>
              !knownUrls.has(
                String(s?.url||"").trim()
              )
          );

      const remainingCapacity=
        Math.max(
          0,
          30-existing.length
        );

      const sourceLimit=
        Math.min(
          MAX_GAP_SOURCES_PER_PASS,
          remainingCapacity
        );

      const ranked=
        sourceLimit>0
          ? rankSources(
              candidates,
              sourceLimit
            )
          : [];

      if(!ranked.length){

        const history=[
          ...(checkpoint.gapClosureHistory||[]),
          {
            pass:
              Number(
                checkpoint.gapClosurePass||0
              ),
            queries:
              (checkpoint.gapQueries||[])
                .map(
                  (q:any)=>
                    String(q?.query||"")
                )
                .filter(Boolean),
            baseline:
              checkpoint.gapBaseline||null,
            stopped:
              "NO_NEW_SOURCES"
          }
        ];

        return release(
          {
            ...checkpoint,
            step:"PERSIST",
            gapClosureHistory:history,
            gapClosureStopReason:
              "NO_NEW_SOURCES"
          },
          97,
          {
            gap_closure:
              "NO_NEW_SOURCES",
            gap_pass:
              Number(
                checkpoint.gapClosurePass||0
              )
          }
        );
      }

      const allSources=
        mergeSources(
          existing,
          ranked
        );

      return release(
        {
          ...checkpoint,
          step:"GAP_EXTRACT",
          rankedSources:allSources,
          gapRankedSources:ranked,
          nextGapExtractIndex:0
        },
        96,
        {
          gap_pass:
            Number(
              checkpoint.gapClosurePass||0
            ),
          new_sources:ranked.length,
          total_sources:allSources.length
        }
      );
    }

    if(checkpoint.step==="GAP_EXTRACT"){
      const gapSources=
        checkpoint.gapRankedSources||[];

      const index=
        Number(
          checkpoint.nextGapExtractIndex||0
        );

      if(index>=gapSources.length){
        return release(
          {
            ...checkpoint,
            step:"GAP_EVIDENCE",
            nextGapEvidenceIndex:0,
            gapEvidenceAdded:0
          },
          96
        );
      }

      await heartbeat();

      const updatedGap=[
        ...gapSources
      ];

      try{
        updatedGap[index]=
          await extractSource(
            updatedGap[index]
          );

      }catch(error:any){

        updatedGap[index]={
          ...updatedGap[index],
          extractionStatus:"FAILED",
          extractionError:
            error?.message||
            "No se pudo extraer la fuente."
        };
      }

      const updatedSource=
        updatedGap[index];

      const allSources=
        (checkpoint.rankedSources||[])
          .map(
            (source:any)=>
              source.id===updatedSource.id
                ? updatedSource
                : source
          );

      return release(
        {
          ...checkpoint,
          step:"GAP_EXTRACT",
          rankedSources:allSources,
          gapRankedSources:updatedGap,
          nextGapExtractIndex:index+1
        },
        96,
        {
          gap_pass:
            Number(
              checkpoint.gapClosurePass||0
            ),
          extracted:index+1,
          gap_sources:gapSources.length,
          status:
            updatedSource.extractionStatus
        }
      );
    }

    if(checkpoint.step==="GAP_EVIDENCE"){
      const gapSources=
        checkpoint.gapRankedSources||[];

      const index=
        Number(
          checkpoint.nextGapEvidenceIndex||0
        );

      if(index>=gapSources.length){

        return release(
          {
            ...checkpoint,
            step:"CLAIMS"
          },
          96,
          {
            gap_pass:
              Number(
                checkpoint.gapClosurePass||0
              ),
            gap_evidence_added:
              Number(
                checkpoint.gapEvidenceAdded||0
              ),
            evidence_total:
              (checkpoint.evidence||[])
                .length
          }
        );
      }

      const source=
        gapSources[index];

      if(
        source.extractionStatus!=="EXTRACTED" &&
        !String(
          source.groundingExcerpt||""
        ).trim()
      ){
        return release(
          {
            ...checkpoint,
            step:"GAP_EVIDENCE",
            nextGapEvidenceIndex:index+1
          },
          96,
          {
            gap_pass:
              Number(
                checkpoint.gapClosurePass||0
              ),
            skipped:index+1
          }
        );
      }

      await heartbeat();

      const out=
        await analyzeEvidence({
          source,
          questions:
            checkpoint.strategy
              ?.questions||[]
        });

      const beforeCount=
        (checkpoint.evidence||[])
          .length;

      const evidenceMap=
        new Map<string,any>();

      for(
        const item of [
          ...(checkpoint.evidence||[]),
          ...out.evidence
        ]
      ){
        if(item?.id){
          evidenceMap.set(
            item.id,
            item
          );
        }
      }

      const evidence=
        Array.from(
          evidenceMap.values()
        );

      const added=
        Math.max(
          0,
          evidence.length-beforeCount
        );

      return release(
        {
          ...checkpoint,
          step:"GAP_EVIDENCE",
          nextGapEvidenceIndex:index+1,
          evidence,
          gapEvidenceAdded:
            Number(
              checkpoint.gapEvidenceAdded||0
            )+added,
          usage:addUsage(
            checkpoint.usage,
            out.usage
          ),
          model:out.model
        },
        96,
        {
          gap_pass:
            Number(
              checkpoint.gapClosurePass||0
            ),
          analyzed:index+1,
          gap_sources:gapSources.length,
          evidence_total:evidence.length,
          evidence_added:added
        }
      );
    }

`;

  worker =
    worker.slice(0,dossierIndex) +
    gapStages +
    worker.slice(dossierIndex);

  console.log(
    "✅ GAP_DISCOVER / RANK / EXTRACT / EVIDENCE instalados."
  );
}

// ==========================================================
// 4. REEMPLAZAR DOSSIER POR QUALITY-GATED LOOP
// ==========================================================

{
  const startMarker =
    '    if(checkpoint.step==="DOSSIER"){';

  const endMarker =
    '    if(checkpoint.step==="PERSIST"){';

  const start =
    worker.indexOf(startMarker);

  const end =
    worker.indexOf(
      endMarker,
      start + startMarker.length
    );

  if (
    start < 0 ||
    end < 0 ||
    end <= start
  ) {
    throw new Error(
      "No pude aislar DOSSIER -> PERSIST."
    );
  }

  const currentBlock =
    worker.slice(start,end);

  if (
    !currentBlock.includes(
      "gapClosureStopReason"
    )
  ) {

    const newDossierBlock = `
    if(checkpoint.step==="DOSSIER"){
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
              c.status==="VERIFIED" ||
              c.status==="PARTIALLY_VERIFIED"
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
                  (q:any)=>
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

        return release(
          {
            ...checkpoint,
            step:"PERSIST",
            dossier:out.dossier,
            usage:nextUsage,
            model:out.model,
            gapClosureHistory:history,
            gapClosureStopReason:
              "READY_FOR_WRITING"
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
        );
      }

      if(
        pass>0 &&
        !improved
      ){

        return release(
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
        );
      }

      if(
        pass>=
        MAX_GAP_CLOSURE_PASSES
      ){

        return release(
          {
            ...checkpoint,
            step:"PERSIST",
            dossier:out.dossier,
            usage:nextUsage,
            model:out.model,
            gapClosureHistory:history,
            gapClosureStopReason:
              "MAX_PASSES_REACHED"
          },
          97,
          {
            ready_for_writing:false,
            gap_passes:pass,
            gap_closure:
              "MAX_PASSES_REACHED"
          }
        );
      }

      const gaps=
        out.dossier.gaps||[];

      const primaryGaps=
        gaps.filter(
          (g:any)=>
            g.severity==="CRITICAL" ||
            g.severity==="HIGH"
        );

      const eligibleGaps=
        primaryGaps.length
          ? primaryGaps
          : gaps.filter(
              (g:any)=>
                g.severity==="MEDIUM"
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

      const selectedQueries:any[]=[];

      outer:
      for(
        const gap of eligibleGaps
      ){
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
            questionIds:[]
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

        return release(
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
        );
      }

      const nextPass=
        pass+1;

      const gapQueries=
        selectedQueries.map(
          (query:any,index:number)=>({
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

      return release(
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
      );
    }

`;

    worker =
      worker.slice(0,start) +
      newDossierBlock +
      worker.slice(end);

    console.log(
      "✅ DOSSIER convertido en quality-gated autonomous loop."
    );
  }else{
    console.log(
      "ℹ️ DOSSIER 11D.3 ya estaba parcheado."
    );
  }
}

// ==========================================================
// 5. PERSISTIR GROUNDING EVIDENCE DE 11D.2
// ==========================================================

{
  const oldPersist =
    'metadata:{queryIds:s.queryIds,grounded:s.grounded,extractionStatus:s.extractionStatus,extractionError:s.extractionError},excerpt:s.excerpt?String(s.excerpt).slice(0,4000):null';

  const newPersist =
    'metadata:{queryIds:s.queryIds,grounded:s.grounded,extractionStatus:s.extractionStatus,extractionError:s.extractionError,groundingSupportCount:s.groundingSupportCount||0,groundingEvidenceAvailable:Boolean(s.groundingExcerpt),evidenceFallback:!s.excerpt&&s.groundingExcerpt?"GOOGLE_SEARCH_GROUNDING_SUPPORT":null},excerpt:(s.excerpt||s.groundingExcerpt)?String(s.excerpt||s.groundingExcerpt).slice(0,4000):null';

  if (
    worker.includes(newPersist)
  ) {
    console.log(
      "ℹ️ Persistencia grounding ya actualizada."
    );

  } else if (
    worker.includes(oldPersist)
  ) {

    worker =
      replaceOnce(
        worker,
        oldPersist,
        newPersist,
        "Persistencia grounding"
      );

    console.log(
      "✅ Grounding evidence se persistirá en research_sources."
    );

  } else {

    throw new Error(
      "No pude localizar persistencia research_sources."
    );
  }
}

// ==========================================================
// 6. RESULT FINAL: TELEMETRÍA GAP CLOSURE
// ==========================================================

if (
  !worker.includes(
    "gapClosurePass:Number(checkpoint.gapClosurePass||0)"
  )
) {

  const oldResultEnd =
    'gaps:dossier.gaps.length,usage:checkpoint.usage,model:checkpoint.model};';

  const newResultEnd =
    'gaps:dossier.gaps.length,usage:checkpoint.usage,model:checkpoint.model,gapClosurePass:Number(checkpoint.gapClosurePass||0),gapClosureStopReason:checkpoint.gapClosureStopReason||null};';

  if (
    worker.includes(oldResultEnd)
  ) {
    worker =
      replaceOnce(
        worker,
        oldResultEnd,
        newResultEnd,
        "Telemetría final"
      );

    console.log(
      "✅ Resultado final incluye gapClosurePass/StopReason."
    );
  }
}

// ==========================================================
// 7. VALIDACIÓN DEL WORKER
// ==========================================================

const requiredWorkerMarkers = [
  'checkpoint.step==="GAP_DISCOVER"',
  'checkpoint.step==="GAP_RANK"',
  'checkpoint.step==="GAP_EXTRACT"',
  'checkpoint.step==="GAP_EVIDENCE"',
  "MAX_GAP_CLOSURE_PASSES = 2",
  "MAX_GAP_QUERIES_PER_PASS = 12",
  "MAX_GAP_SOURCES_PER_PASS = 6",
  "gapClosureHistory",
  "gapBaseline",
  "NO_MATERIAL_IMPROVEMENT",
  "NO_NEW_SOURCES",
  "groundingEvidenceAvailable"
];

for (
  const marker of
  requiredWorkerMarkers
) {
  if (!worker.includes(marker)) {
    throw new Error(
      `Worker 11D.3 incompleto: ${marker}`
    );
  }
}

write(
  workerFile,
  worker
);

// ==========================================================
// 8. EXTENDER TESTS 11D -> 11D.3
// ==========================================================

let tests =
  read(testsFile);

if (
  !tests.includes(
    "11D.3 procesa GAP_DISCOVER"
  )
) {

  const lines =
    tests.split("\n");

  const index =
    lines.findIndex(
      line =>
        line.includes(
          "Worker procesa PERSIST"
        )
    );

  if(index<0){
    throw new Error(
      "No encontré Worker procesa PERSIST en tests."
    );
  }

  const additions = [
    "",
    'check("11D.3 procesa GAP_DISCOVER",worker.includes(\'checkpoint.step==="GAP_DISCOVER"\'));',
    'check("11D.3 procesa GAP_RANK",worker.includes(\'checkpoint.step==="GAP_RANK"\'));',
    'check("11D.3 procesa GAP_EXTRACT",worker.includes(\'checkpoint.step==="GAP_EXTRACT"\'));',
    'check("11D.3 procesa GAP_EVIDENCE",worker.includes(\'checkpoint.step==="GAP_EVIDENCE"\'));',
    'check("11D.3 máximo 2 rondas",worker.includes("MAX_GAP_CLOSURE_PASSES = 2"));',
    'check("11D.3 máximo 12 queries por ronda",worker.includes("MAX_GAP_QUERIES_PER_PASS = 12"));',
    'check("11D.3 máximo 6 fuentes nuevas por ronda",worker.includes("MAX_GAP_SOURCES_PER_PASS = 6"));',
    'check("11D.3 conserva historial",worker.includes("gapClosureHistory"));',
    'check("11D.3 frena sin mejora material",worker.includes("NO_MATERIAL_IMPROVEMENT"));',
    'check("11D.3 frena si no aparecen fuentes nuevas",worker.includes("NO_NEW_SOURCES"));',
    'check("11D.3 persiste grounding evidence",worker.includes("groundingEvidenceAvailable")&&worker.includes("s.excerpt||s.groundingExcerpt"));'
  ];

  lines.splice(
    index+1,
    0,
    ...additions
  );

  tests =
    lines.join("\n");

  console.log(
    "✅ 11 tests estructurales 11D.3 añadidos."
  );
}else{
  console.log(
    "ℹ️ Tests 11D.3 ya estaban presentes."
  );
}

write(
  testsFile,
  tests
);

console.log("");
console.log(
  "============================================================"
);
console.log(
  " GENELIBROS 11D.3 PATCH APLICADO"
);
console.log(
  "============================================================"
);
console.log(
  "✅ Autonomous Gap Closure"
);
console.log(
  "✅ Máximo 2 rondas"
);
console.log(
  "✅ 12 queries/ronda"
);
console.log(
  "✅ 6 fuentes nuevas/ronda"
);
console.log(
  "✅ Máximo absoluto 30 fuentes"
);
console.log(
  "✅ Preserva evidencia anterior"
);
console.log(
  "✅ Deduplica queries"
);
console.log(
  "✅ Deduplica URLs"
);
console.log(
  "✅ Freno sin mejora"
);
console.log(
  "✅ Quality Gate intacto"
);
