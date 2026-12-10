import crypto from "node:crypto";
import { validateGraph, type EvidenceGraph } from "../lib/harness/evidence-contract.js";
type Db = any;
type Row = Record<string, any>;

const str = (row: Row | null | undefined, keys: string[]) => {
  if (!row) return "";
  for (const key of keys) {
    const value = row[key];
    if (typeof value === "string" && value.trim()) return value.trim();
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
  }
  return "";
};

const idOf = (row: Row) =>
  str(row, ["id", "claim_id", "claimId", "evidence_id", "evidenceId", "source_id", "sourceId", "url", "doi", "title"]);

const arrayIds = (row: Row, keys: string[]) => {
  const out = new Set<string>();
  for (const key of keys) {
    const value = row[key];
    if (Array.isArray(value)) {
      for (const item of value) {
        if (typeof item === "string" || typeof item === "number") out.add(String(item));
        else if (item && typeof item === "object") {
          const id = idOf(item);
          if (id) out.add(id);
        }
      }
    } else if (typeof value === "string" || typeof value === "number") {
      out.add(String(value));
    }
  }
  return [...out];
};

const sourceTitle = (row: Row) =>
  str(row, ["title", "name", "document_title", "documentTitle", "page_title"]);
const sourceUrl = (row: Row) =>
  str(row, ["url", "source_url", "sourceUrl", "canonical_url", "canonicalUrl"]);
const sourceAuthor = (row: Row) =>
  str(row, ["author", "authors", "organization", "publisher", "domain"]);
const sourceYear = (row: Row) => {
  const raw = str(row, ["year", "publication_year", "publicationYear", "published_at", "publishedAt", "date"]);
  return raw.match(/\b(19|20)\d{2}\b/)?.[0] || "";
};
const sourceClass = (row: Row) =>
  str(row, ["source_class", "sourceClass", "class", "authority_class", "authorityClass"]);
const claimText = (row: Row) =>
  str(row, ["claim_text", "claim", "statement", "text", "content"]);

function claimKind(row: Row) {
  const raw = str(row, ["claim_type", "claimType", "type", "category"]).toUpperCase();
  if (raw.includes("AUTHOR") || raw.includes("OPINION") || raw.includes("ANALYSIS")) return "AUTHORIAL";
  if (raw.includes("COMMON") || raw.includes("GENERAL")) return "COMMON_KNOWLEDGE";
  return "VERIFIABLE";
}

function isCriticalClaim(row: Row) {
  if (row?.critical === true || row?.is_critical === true) return true;
  const severity = str(row, ["severity", "priority", "risk"]).toUpperCase();
  if (["CRITICAL", "HIGH", "ALTA", "CRITICO", "CRÃTICO"].includes(severity)) return true;
  const text = claimText(row);
  return /\b\d+(?:[.,]\d+)?%?\b|\b(19|20)\d{2}\b/.test(text);
}

function bibliographyEntry(source: Row) {
  const author = sourceAuthor(source);
  const year = sourceYear(source);
  const title = sourceTitle(source);
  const doi = str(source, ["doi"]);
  const isbn = str(source, ["isbn"]);
  const url = sourceUrl(source);
  return [
    author,
    year ? `(${year})` : "",
    title,
    doi ? `DOI: ${doi}` : "",
    !doi && isbn ? `ISBN: ${isbn}` : "",
    url,
  ].filter(Boolean).join(". ").replace(/\.\s+\./g, ".").trim();
}

async function selectProjectRows(db: Db, table: string, projectId: string) {
  const { data, error } = await db
    .from(table)
    .select("*")
    .eq("project_id", projectId)
    .limit(10000);
  if (error) throw new Error(`${table}: ${error.message || error.code || error}`);
  return Array.isArray(data) ? data : [];
}

async function assertResearchOwnership(db: Db, userId: string, projectId: string) {
  const { data, error } = await db
    .from("research_jobs")
    .select("id")
    .eq("project_id", projectId)
    .eq("user_id", userId)
    .limit(1);
  if (error) throw new Error(`research_jobs ownership: ${error.message || error.code || error}`);
  if (!Array.isArray(data) || data.length === 0) {
    throw new Error("PBI 12B: no existe Research 11D del usuario para este proyecto.");
  }
}

async function replaceProjectRows(
  db: Db,
  table: string,
  userId: string,
  projectId: string,
  rows: Row[],
) {
  const { error: deleteError } = await db
    .from(table)
    .delete()
    .eq("project_id", projectId)
    .eq("user_id", userId);
  if (deleteError) throw new Error(`${table} delete: ${deleteError.message || deleteError}`);

  if (!rows.length) return;
  const { error: insertError } = await db.from(table).insert(rows);
  if (insertError) throw new Error(`${table} insert: ${insertError.message || insertError}`);
}

export async function runProvenanceAudit(args: {
  db: Db;
  userId: string;
  projectId: string;
  chapterNumber?: number | null;
}) {
  const { db, userId, projectId } = args;
  await assertResearchOwnership(db, userId, projectId);

  const [sources, evidence, claims] = await Promise.all([
    selectProjectRows(db, "research_sources", projectId),
    selectProjectRows(db, "research_evidence", projectId),
    selectProjectRows(db, "research_claims", projectId),
  ]);

  const sourceMap = new Map<string, Row>();
  for (const source of sources) {
    for (const key of [
      idOf(source),
      str(source, ["source_id", "sourceId"]),
      sourceUrl(source),
    ].filter(Boolean)) sourceMap.set(key, source);
  }

  const evidenceMap = new Map<string, Row>();
  for (const item of evidence) {
    for (const key of [
      idOf(item),
      str(item, ["evidence_id", "evidenceId"]),
    ].filter(Boolean)) evidenceMap.set(key, item);
  }

  const pbiClaims: Row[] = [];
  const links: Row[] = [];
  const usedSourceIds = new Set<string>();

  let verifiable = 0;
  let verified = 0;
  let unsupported = 0;
  let criticalUnsupported = 0;

  for (let index = 0; index < claims.length; index += 1) {
    const claim = claims[index];
    const researchClaimId = idOf(claim) || `research-claim-${index + 1}`;
    const kind = claimKind(claim);
    const critical = kind === "VERIFIABLE" && isCriticalClaim(claim);

    const evidenceIds = arrayIds(claim, [
      "evidence_ids",
      "evidenceIds",
      "evidence_id",
      "evidenceId",
      "supporting_evidence_ids",
      "supportingEvidenceIds",
    ]);
    const sourceIds = new Set(arrayIds(claim, [
      "source_ids",
      "sourceIds",
      "source_id",
      "sourceId",
    ]));

    const linkedEvidence = evidenceIds
      .map((id) => evidenceMap.get(id))
      .filter(Boolean) as Row[];

    for (const item of linkedEvidence) {
      const sid = str(item, ["source_id", "sourceId", "source", "source_uuid"]);
      if (sid) sourceIds.add(sid);
    }

    const linkedSources = [...sourceIds]
      .map((id) => sourceMap.get(id))
      .filter(Boolean) as Row[];

    const isVerified = kind !== "VERIFIABLE" || (linkedEvidence.length > 0 && linkedSources.length > 0);
    if (kind === "VERIFIABLE") {
      verifiable += 1;
      if (isVerified) verified += 1;
      else {
        unsupported += 1;
        if (critical) criticalUnsupported += 1;
      }
    }

    const pbiClaimId = crypto.randomUUID();
    const status =
      kind === "AUTHORIAL"
        ? "AUTHORIAL"
        : kind === "COMMON_KNOWLEDGE"
          ? "COMMON_KNOWLEDGE"
          : isVerified
            ? "VERIFIED"
            : "UNSUPPORTED";

    pbiClaims.push({
      id: pbiClaimId,
      user_id: userId,
      project_id: projectId,
      chapter_number: Number(claim?.chapter_number ?? claim?.chapterNumber ?? 0) || null,
      research_claim_id: researchClaimId,
      claim_text: claimText(claim) || `Claim ${index + 1}`,
      claim_type: kind,
      critical,
      status,
      confidence: Number(claim?.confidence ?? claim?.score ?? 0) || null,
      source_ids: [...sourceIds],
      evidence_ids: evidenceIds,
      metadata: claim,
    });

    for (const item of linkedEvidence) {
      const evidenceId = idOf(item);
      const sourceId = str(item, ["source_id", "sourceId", "source", "source_uuid"]);
      const source = sourceId ? sourceMap.get(sourceId) : null;
      if (sourceId && source) usedSourceIds.add(sourceId);

      links.push({
        user_id: userId,
        project_id: projectId,
        pbi_claim_id: pbiClaimId,
        research_claim_id: researchClaimId,
        research_evidence_id: evidenceId || null,
        research_source_id: sourceId || null,
        relationship: "SUPPORT",
        source_locator: str(item, ["locator", "source_locator", "page", "section", "heading"]) || null,
        excerpt: str(item, ["excerpt", "groundingExcerpt", "grounding_excerpt", "quote", "text", "content", "passage"]) || null,
        confidence: Number(item?.confidence ?? item?.score ?? 0) || null,
      });
    }

    for (const sid of sourceIds) {
      if (sourceMap.has(sid)) usedSourceIds.add(sid);
    }
  }

  const usedSources = [...usedSourceIds]
    .map((id) => sourceMap.get(id))
    .filter(Boolean) as Row[];

  const bibliographyRows: Row[] = [];
  let invalidSources = 0;

  for (const source of usedSources) {
    const title = sourceTitle(source);
    const locator = sourceUrl(source) || str(source, ["doi", "isbn"]);
    const valid = Boolean(title && locator);
    if (!valid) invalidSources += 1;
    bibliographyRows.push({
      user_id: userId,
      project_id: projectId,
      research_source_id: idOf(source) || sourceUrl(source) || crypto.randomUUID(),
      citation_style: "APA7",
      formatted_entry: valid ? bibliographyEntry(source) : "",
      valid,
      source_class: sourceClass(source) || null,
      metadata: source,
    });
  }

  // HARNESS: contrato común de evidencia. Detecta huérfanos, enlaces rotos y "verificaciones" sin cita textual.
  const contractSources = new Map<string, EvidenceGraph["sources"][number]>();
  for (const source of usedSources) {
    const sid = idOf(source) || sourceUrl(source);
    if (sid && !contractSources.has(sid)) contractSources.set(sid, { id: sid, title: sourceTitle(source), apa: "", url: sourceUrl(source) || undefined, origin: "research-11d" });
  }
  const contractGraph: EvidenceGraph = {
    bookId: projectId,
    claims: pbiClaims
      .filter((c) => c.claim_type === "VERIFIABLE")
      .map((c) => ({ id: String(c.id), chapter: Number(c.chapter_number || 0), text: String(c.claim_text || ""), status: c.status === "VERIFIED" ? ("VERIFIED" as const) : ("UNSUPPORTED" as const), citationReady: c.status === "VERIFIED" })),
    sources: [...contractSources.values()],
    links: links
      .filter((l) => l.research_source_id && contractSources.has(String(l.research_source_id)))
      .map((l) => ({ claimId: String(l.pbi_claim_id), sourceId: String(l.research_source_id), quote: l.excerpt ? String(l.excerpt) : undefined })),
  };
  const contractIssues = validateGraph(contractGraph);
  const contractCounts: Record<string, number> = {};
  for (const issue of contractIssues) contractCounts[issue.code] = (contractCounts[issue.code] || 0) + 1;

  const coverage = verifiable > 0
    ? Math.round((verified / verifiable) * 1000) / 10
    : 0;

  const gatePassed =
    verifiable > 0 &&
    criticalUnsupported === 0 &&
    invalidSources === 0;

  await replaceProjectRows(db, "pbi_claim_evidence", userId, projectId, []);
  await replaceProjectRows(db, "pbi_claims", userId, projectId, pbiClaims);
  await replaceProjectRows(db, "pbi_claim_evidence", userId, projectId, links);
  await replaceProjectRows(db, "pbi_bibliography_entries", userId, projectId, bibliographyRows);

  const auditRow = {
    user_id: userId,
    project_id: projectId,
    chapter_number: args.chapterNumber ?? null,
    total_claims: claims.length,
    verifiable_claims: verifiable,
    verified_claims: verified,
    unsupported_claims: unsupported,
    critical_unsupported: criticalUnsupported,
    orphan_citations: contractCounts.ORPHAN_SOURCE || 0,
    invalid_sources: invalidSources,
    coverage_percent: coverage,
    bibliography_count: bibliographyRows.filter((x) => x.valid).length,
    gate_passed: gatePassed,
    status: gatePassed ? "PASS" : "WAIT",
    snapshot: {
      family: "PROVENANCE_BIBLIOGRAPHY_12B",
      research_sources: sources.length,
      research_evidence: evidence.length,
      research_claims: claims.length,
      evidence_contract: { issues_total: contractIssues.length, by_code: contractCounts },
      rules: {
        publishing_blocks_on_critical_unsupported: true,
        publishing_blocks_on_invalid_sources: true,
        bibliography_invented_references: false,
      },
    },
  };

  const { data: audit, error: auditError } = await db
    .from("pbi_audits")
    .insert(auditRow)
    .select("*")
    .single();
  if (auditError) throw new Error(`pbi_audits insert: ${auditError.message || auditError}`);

  return {
    audit,
    bibliography: bibliographyRows,
    counts: {
      sources: sources.length,
      evidence: evidence.length,
      claims: claims.length,
    },
  };
}