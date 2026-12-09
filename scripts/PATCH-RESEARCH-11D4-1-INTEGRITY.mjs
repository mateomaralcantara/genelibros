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

function write(file, source) {
  fs.writeFileSync(
    file,
    source,
    "utf8"
  );
}

function getSection(
  source,
  startMarker,
  endMarker,
  label
) {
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
      `No pude localizar sección ${label}.`
    );
  }

  return {
    start,
    end,
    text: source.slice(start, end)
  };
}

let worker =
  read(workerFile);

// ==========================================================
// 1. CORREGIR BUG DE QUERIES: /s+/g -> /\s+/g
// ==========================================================

const dossier =
  getSection(
    worker,
    '    if(checkpoint.step==="DOSSIER"){',
    '    if(checkpoint.step==="PERSIST"){',
    "DOSSIER"
  );

let dossierText =
  dossier.text;

const badWhitespaceCount =
  dossierText
    .split("/s+/g")
    .length - 1;

console.log(
  "Regex /s+/g encontradas en DOSSIER:",
  badWhitespaceCount
);

if (badWhitespaceCount > 0) {

  dossierText =
    dossierText
      .split("/s+/g")
      .join("/\\s+/g");

  console.log(
    "✅ Query sanitizer reparado: /s+/g -> /\\s+/g"
  );

} else {

  if (
    dossierText.includes("/\\s+/g")
  ) {
    console.log(
      "ℹ️ Query sanitizer ya contiene /\\s+/g."
    );
  }
  else {
    throw new Error(
      "No encontré /s+/g ni /\\s+/g dentro de DOSSIER. " +
      "No modificaré el worker a ciegas."
    );
  }
}

worker =
  worker.slice(
    0,
    dossier.start
  ) +
  dossierText +
  worker.slice(
    dossier.end
  );

// ==========================================================
// 2. CONSOLIDADOR DETERMINISTA DE SOURCES + EVIDENCE
// ==========================================================

if (
  !worker.includes(
    "function consolidateResearchInputs("
  )
) {

  const marker =
    "export default async function handler";

  const index =
    worker.indexOf(marker);

  if (index < 0) {
    throw new Error(
      "No encontré export default async function handler."
    );
  }

  const helper = `
/**
 * 11D.4.1 RESEARCH INTEGRITY
 *
 * El discovery puede recibir dos redirects Grounding distintos
 * que después de EXTRACT terminan en la misma URL final.
 *
 * Antes de construir claims:
 * - consolida fuentes por URL final canónica;
 * - remapea evidence.sourceId al source ganador;
 * - elimina evidencia semánticamente duplicada de la misma fuente;
 * - evita que una misma noticia cuente como corroboración independiente.
 */

function canonicalResearchUrl(raw:any){
  const value=
    String(raw||"").trim();

  if(!value){
    return "";
  }

  try{
    const url=
      new URL(value);

    url.hash="";

    const tracking=[
      "fbclid",
      "gclid",
      "dclid",
      "msclkid",
      "mc_cid",
      "mc_eid"
    ];

    for(
      const key
      of [...url.searchParams.keys()]
    ){
      const lower=
        key.toLowerCase();

      if(
        lower.startsWith("utm_") ||
        tracking.includes(lower)
      ){
        url.searchParams.delete(key);
      }
    }

    url.hostname=
      url.hostname.toLowerCase();

    if(
      url.pathname.length>1
    ){
      url.pathname=
        url.pathname.replace(
          /\\/+$/g,
          ""
        );
    }

    return url.toString();

  }catch{
    return value.toLowerCase();
  }
}

function sourceIntegrityScore(
  source:any
){
  const sourceClassScore:any={
    A:40,
    B:30,
    C:20,
    D:10
  };

  return (
    (
      source?.extractionStatus==="EXTRACTED"
        ? 100
        : 0
    ) +

    (
      sourceClassScore[
        String(source?.sourceClass||"")
      ] || 0
    ) +

    Number(
      source?.credibilityScore||0
    ) +

    Math.min(
      20,
      String(
        source?.excerpt||
        source?.groundingExcerpt||
        ""
      ).length/1000
    )
  );
}

function uniqueStrings(
  values:any[]
){
  return Array.from(
    new Set(
      (values||[])
        .map(
          value=>
            String(value||"").trim()
        )
        .filter(Boolean)
    )
  );
}

function normalizeEvidenceFingerprint(
  value:any
){
  return String(value||"")
    .normalize("NFKD")
    .replace(
      /[\\u0300-\\u036f]/g,
      ""
    )
    .toLowerCase()
    .replace(
      /[^a-z0-9%$€£¥.,:/ -]+/g,
      " "
    )
    .replace(
      /\\s+/g,
      " "
    )
    .trim();
}

function consolidateResearchInputs(
  sources:any[],
  evidence:any[]
){
  const groups=
    new Map();

  for(
    const source
    of sources||[]
  ){
    const canonical=
      canonicalResearchUrl(
        source?.url
      );

    const key=
      canonical ||
      ("id:"+
        String(source?.id||""));

    const current=
      groups.get(key)||[];

    current.push(source);

    groups.set(
      key,
      current
    );
  }

  const aliases=
    new Map();

  const consolidatedSources=[];

  for(
    const [canonical,group]
    of groups.entries()
  ){
    const sorted=[
      ...group
    ].sort(
      (a,b)=>
        sourceIntegrityScore(b)-
        sourceIntegrityScore(a)
    );

    const winner=
      sorted[0];

    if(!winner){
      continue;
    }

    for(
      const source
      of sorted
    ){
      aliases.set(
        String(source?.id||""),
        String(winner?.id||"")
      );
    }

    const merged={
      ...winner,

      url:
        canonical.startsWith("id:")
          ? winner.url
          : canonical,

      queryIds:
        uniqueStrings(
          sorted.flatMap(
            item=>
              Array.isArray(item?.queryIds)
                ? item.queryIds
                : []
          )
        ),

      groundingSupportCount:
        sorted.reduce(
          (sum,item)=>
            sum+
            Number(
              item?.groundingSupportCount||0
            ),
          0
        ),

      excerpt:
        sorted
          .map(
            item=>
              String(item?.excerpt||"")
          )
          .filter(Boolean)
          .sort(
            (a,b)=>
              b.length-a.length
          )[0] ||
        winner.excerpt ||
        null,

      groundingExcerpt:
        sorted
          .map(
            item=>
              String(
                item?.groundingExcerpt||""
              )
          )
          .filter(Boolean)
          .sort(
            (a,b)=>
              b.length-a.length
          )[0] ||
        winner.groundingExcerpt ||
        null
    };

    consolidatedSources.push(
      merged
    );
  }

  const evidenceGroups=
    new Map();

  for(
    const item
    of evidence||[]
  ){
    const sourceId=
      aliases.get(
        String(item?.sourceId||"")
      ) ||
      String(item?.sourceId||"");

    const normalized={
      ...item,
      sourceId
    };

    const fingerprint=
      sourceId+
      "::"+
      normalizeEvidenceFingerprint(
        item?.evidence
      );

    const existing=
      evidenceGroups.get(
        fingerprint
      );

    if(!existing){

      evidenceGroups.set(
        fingerprint,
        normalized
      );

      continue;
    }

    const existingScore=
      Number(
        existing?.confidenceScore||0
      )*100+
      Number(
        existing?.relevanceScore||0
      );

    const incomingScore=
      Number(
        normalized?.confidenceScore||0
      )*100+
      Number(
        normalized?.relevanceScore||0
      );

    const winner=
      incomingScore>
      existingScore
        ? normalized
        : existing;

    const loser=
      winner===normalized
        ? existing
        : normalized;

    evidenceGroups.set(
      fingerprint,
      {
        ...winner,

        questionIds:
          uniqueStrings([
            ...(
              Array.isArray(
                winner?.questionIds
              )
                ? winner.questionIds
                : []
            ),
            ...(
              Array.isArray(
                loser?.questionIds
              )
                ? loser.questionIds
                : []
            )
          ]),

        supports:
          uniqueStrings([
            ...(
              Array.isArray(
                winner?.supports
              )
                ? winner.supports
                : []
            ),
            ...(
              Array.isArray(
                loser?.supports
              )
                ? loser.supports
                : []
            )
          ]),

        limitations:
          uniqueStrings([
            ...(
              Array.isArray(
                winner?.limitations
              )
                ? winner.limitations
                : []
            ),
            ...(
              Array.isArray(
                loser?.limitations
              )
                ? loser.limitations
                : []
            )
          ])
      }
    );
  }

  const consolidatedEvidence=
    Array.from(
      evidenceGroups.values()
    );

  return {
    sources:
      consolidatedSources,

    evidence:
      consolidatedEvidence,

    sourceAliases:
      Object.fromEntries(
        aliases.entries()
      ),

    removedSources:
      Math.max(
        0,
        (sources||[]).length-
        consolidatedSources.length
      ),

    removedEvidence:
      Math.max(
        0,
        (evidence||[]).length-
        consolidatedEvidence.length
      )
  };
}

`;

  worker =
    worker.slice(0,index) +
    helper +
    worker.slice(index);

  console.log(
    "✅ Consolidación canónica de sources/evidence instalada."
  );

} else {

  console.log(
    "ℹ️ Consolidación 11D.4.1 ya instalada."
  );
}

// ==========================================================
// 3. CLAIMS DEBE OPERAR SOBRE EL GRAFO CONSOLIDADO
// ==========================================================

const claims =
  getSection(
    worker,
    '    if(checkpoint.step==="CLAIMS"){',
    '    if(checkpoint.step==="CONTRADICTIONS"){',
    "CLAIMS"
  );

if (
  !claims.text.includes(
    "consolidateResearchInputs("
  )
) {

  const replacement = `
    if(checkpoint.step==="CLAIMS"){

      const consolidated=
        consolidateResearchInputs(
          checkpoint.rankedSources||[],
          checkpoint.evidence||[]
        );

      const out=
        await buildClaims({
          topic:job.topic,
          evidence:
            consolidated.evidence,
          sources:
            consolidated.sources
        });

      const claimsProgress=
        Number(
          checkpoint.gapClosurePass||0
        )>0
          ? 96
          : 79;

      return release(
        {
          ...checkpoint,

          step:
            "CONTRADICTIONS",

          rankedSources:
            consolidated.sources,

          evidence:
            consolidated.evidence,

          sourceAliases:
            consolidated.sourceAliases,

          researchIntegrity:{
            removedDuplicateSources:
              consolidated.removedSources,

            removedDuplicateEvidence:
              consolidated.removedEvidence
          },

          claims:
            out.claims,

          usage:
            addUsage(
              checkpoint.usage,
              out.usage
            ),

          model:
            out.model
        },

        claimsProgress,

        {
          claims:
            out.claims.length,

          sources:
            consolidated.sources.length,

          evidence:
            consolidated.evidence.length,

          duplicate_sources_removed:
            consolidated.removedSources,

          duplicate_evidence_removed:
            consolidated.removedEvidence
        }
      );
    }

`;

  worker =
    worker.slice(
      0,
      claims.start
    ) +
    replacement +
    worker.slice(
      claims.end
    );

  console.log(
    "✅ CLAIM_BUILDER usa grafo consolidado."
  );

} else {

  console.log(
    "ℹ️ CLAIMS ya usa consolidación."
  );
}

// ==========================================================
// 4. VALIDACIONES DEL WORKER
// ==========================================================

const workerChecks = [
  [
    "No debe quedar /s+/g en DOSSIER",
    !getSection(
      worker,
      '    if(checkpoint.step==="DOSSIER"){',
      '    if(checkpoint.step==="PERSIST"){',
      "DOSSIER final"
    ).text.includes("/s+/g")
  ],

  [
    "Debe existir /\\s+/g",
    getSection(
      worker,
      '    if(checkpoint.step==="DOSSIER"){',
      '    if(checkpoint.step==="PERSIST"){',
      "DOSSIER final"
    ).text.includes("/\\s+/g")
  ],

  [
    "canonicalResearchUrl",
    worker.includes(
      "function canonicalResearchUrl("
    )
  ],

  [
    "consolidateResearchInputs",
    worker.includes(
      "function consolidateResearchInputs("
    )
  ],

  [
    "CLAIMS consolidado",
    worker.includes(
      "const consolidated="
    ) &&
    worker.includes(
      "researchIntegrity:"
    )
  ]
];

for(
  const [label,ok]
  of workerChecks
){
  if(!ok){
    throw new Error(
      `11D.4.1 falló validación: ${label}`
    );
  }

  console.log(
    "✅",
    label
  );
}

write(
  workerFile,
  worker
);

// ==========================================================
// 5. TESTS 11D.4.1
// ==========================================================

let tests=
  read(testsFile);

if(
  !tests.includes(
    "11D.4.1 no destruye letra s"
  )
){

  const lines=
    tests.split("\n");

  const insertAt=
    lines.findIndex(
      line=>
        line.includes(
          "Worker secret server-side"
        )
    );

  if(insertAt<0){
    throw new Error(
      "No encontré punto de inserción de tests."
    );
  }

  const additions=[
    'check("11D.4.1 no destruye letra s",!worker.includes(\'replace(/s+/g\'));',

    'check("11D.4.1 whitespace regex correcto",worker.includes(\'/\\\\s+/g\'));',

    'check("11D.4.1 dedupe URL canónica",worker.includes("canonicalResearchUrl")&&worker.includes("consolidateResearchInputs"));',

    'check("11D.4.1 dedupe evidencia semántica",worker.includes("normalizeEvidenceFingerprint"));',

    'check("11D.4.1 CLAIM_BUILDER usa grafo consolidado",worker.includes("researchIntegrity:")&&worker.includes("removedDuplicateSources"));'
  ];

  lines.splice(
    insertAt,
    0,
    ...additions,
    ""
  );

  tests=
    lines.join("\n");

  write(
    testsFile,
    tests
  );

  console.log(
    "✅ 5 tests 11D.4.1 añadidos."
  );

}else{

  console.log(
    "ℹ️ Tests 11D.4.1 ya instalados."
  );
}

console.log("");
console.log(
  "============================================================"
);
console.log(
  " GENELIBROS 11D.4.1 PATCH APLICADO"
);
console.log(
  "============================================================"
);
console.log(
  "✅ Gap queries preservan la letra s"
);
console.log(
  "✅ Sources dedupe por URL final canónica"
);
console.log(
  "✅ Evidence dedupe por fuente + contenido"
);
console.log(
  "✅ CLAIM_BUILDER recibe grafo limpio"
);
console.log(
  "✅ Quality Gate NO modificado"
);
