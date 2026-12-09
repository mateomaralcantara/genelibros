export type Chapter = { number: number; title: string; text: string };

export type ClaimKind = "NUMERIC" | "ATTRIBUTION" | "TREND";

export type Claim = {
  id: string;
  chapter: number;
  sentence: string;
  kind: ClaimKind;
  keywords: string[];
};

export type ReferenceType = "article" | "book" | "report" | "chapter" | "web" | "other";

export type Author = { family: string; given?: string };

export type Reference = {
  id: string;
  source: "crossref" | "openalex";
  type: ReferenceType;
  title: string;
  authors: Author[];
  year?: number;
  container?: string;
  publisher?: string;
  volume?: string;
  issue?: string;
  pages?: string;
  doi?: string;
  url?: string;
  abstract?: string;
};

/** CANDIDATE = coincidencia léxica pendiente de revisión humana. Nunca se marca "verificado". */
export type MatchStatus = "CANDIDATE";

export type ClaimMatch = {
  claimId: string;
  referenceId: string;
  score: number;
  matchedTerms: string[];
  status: MatchStatus;
};

export type ChapterBibliography = {
  chapter: number;
  title: string;
  references: Array<Reference & { apa: string }>;
  matches: ClaimMatch[];
  /** Afirmaciones que necesitan respaldo y no tienen fuente candidata. */
  pendingClaims: Claim[];
  stats: { claims: number; withCandidate: number; pending: number; references: number; queries: number };
  warnings: string[];
};

export type FetchLike = (url: string, init?: { headers?: Record<string, string>; signal?: AbortSignal }) => Promise<{
  ok: boolean;
  status: number;
  json(): Promise<any>;
}>;
