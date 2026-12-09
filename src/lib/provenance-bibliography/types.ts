export type ProvenanceClaimStatus =
  | "VERIFIED"
  | "UNSUPPORTED"
  | "AUTHORIAL"
  | "COMMON_KNOWLEDGE";

export type ProvenanceAuditStatus = "PASS" | "WAIT" | "FAILED";

export type ProvenanceAudit = {
  id?: string;
  project_id: string;
  chapter_number?: number | null;
  total_claims: number;
  verifiable_claims: number;
  verified_claims: number;
  unsupported_claims: number;
  critical_unsupported: number;
  orphan_citations: number;
  invalid_sources: number;
  coverage_percent: number;
  bibliography_count: number;
  gate_passed: boolean;
  status?: ProvenanceAuditStatus | string;
  snapshot?: Record<string, unknown> | null;
  created_at?: string;
};

export type ProvenanceBibliographyEntry = {
  id?: string;
  project_id: string;
  research_source_id: string;
  citation_style: "APA7" | string;
  formatted_entry: string;
  valid: boolean;
  metadata?: Record<string, unknown> | null;
};

export type ProvenanceJob = {
  id: string;
  project_id: string;
  chapter_number?: number | null;
  status: string;
  attempts?: number;
  max_attempts?: number;
  checkpoint?: Record<string, unknown> | null;
  result?: Record<string, unknown> | null;
  error?: string | null;
  created_at?: string;
  updated_at?: string;
};

export type ProvenanceSnapshot = {
  ok: boolean;
  audit: ProvenanceAudit | null;
  bibliography: ProvenanceBibliographyEntry[];
  jobs: ProvenanceJob[];
};

export type ProvenanceGate = {
  ok: boolean;
  allowed: boolean;
  reason: string;
  audit: ProvenanceAudit | null;
};