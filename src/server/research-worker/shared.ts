// Utilidades compartidas del Research worker (extraídas de research-worker.ts sin cambios de lógica).
export type VercelRequest = {
  method?: string;
  headers: Record<string, string | string[] | undefined>;
  query: Record<string, string | string[] | undefined>;
  body?: any;
};

export type VercelResponse = {
  status(code: number): VercelResponse;
  json(body: unknown): unknown;
};




export const SUPABASE_URL=process.env.SUPABASE_URL||process.env.VITE_SUPABASE_URL||"";

export const SUPABASE_SERVICE_ROLE_KEY=process.env.SUPABASE_SERVICE_ROLE_KEY||"";

export const WORKER_SECRET=process.env.RESEARCH_WORKER_SECRET||process.env.DEEP_WORKER_SECRET||process.env.REFINERY_WORKER_SECRET||process.env.OS4_WORKER_SECRET||"";

export const json=(res:VercelResponse,status:number,body:unknown)=>res.status(status).json(body);

export const workerToken=(req:VercelRequest)=>String(req.headers["x-research-worker-secret"]||req.headers.authorization||"").replace(/^Bearer\s+/i,"");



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

export function canonicalResearchUrl(raw:any){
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
          /\/+$/g,
          ""
        );
    }

    return url.toString();

  }catch{
    return value.toLowerCase();
  }
}


export function sourceIntegrityScore(
  source:any
){
  const sourceClassScore:unknown={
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


export function uniqueStrings(
  values:unknown[]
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


export function normalizeEvidenceFingerprint(
  value:any
){
  return String(value||"")
    .normalize("NFKD")
    .replace(
      /[\u0300-\u036f]/g,
      ""
    )
    .toLowerCase()
    .replace(
      /[^a-z0-9%$€£¥.,:/ -]+/g,
      " "
    )
    .replace(
      /\s+/g,
      " "
    )
    .trim();
}


export function consolidateResearchInputs(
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
