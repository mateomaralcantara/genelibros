import { estimateCostUsd } from "./pricing.js";

export type LedgerEntry = {
  seq: number;
  jobId: string;
  chapter?: number;
  task: string;
  agent?: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  usd: number;
  /** true si el modelo no tenía tarifa y se usó el precio conservador. */
  estimated: boolean;
};

export type Budget = { maxUsd?: number; maxCalls?: number };
export type BudgetCheck = { allowed: boolean; reason: "OK" | "BUDGET_USD_EXHAUSTED" | "BUDGET_CALLS_EXHAUSTED"; spentUsd: number; calls: number; remainingUsd: number | null };

export class CostLedger {
  readonly entries: LedgerEntry[] = [];
  private readonly priceOverrideJson?: string;
  constructor(priceOverrideJson?: string) {
    this.priceOverrideJson = priceOverrideJson;
  }

  record(e: { jobId: string; chapter?: number; task: string; agent?: string; model: string; inputTokens: number; outputTokens: number }): LedgerEntry {
    const c = estimateCostUsd(e.model, e.inputTokens, e.outputTokens, this.priceOverrideJson);
    const entry: LedgerEntry = { seq: this.entries.length + 1, ...e, inputTokens: Math.max(0, e.inputTokens), outputTokens: Math.max(0, e.outputTokens), usd: c.usd, estimated: c.estimated };
    this.entries.push(entry);
    return entry;
  }

  private sum(filter: (e: LedgerEntry) => boolean) {
    const rows = this.entries.filter(filter);
    return { calls: rows.length, usd: Math.round(rows.reduce((s, r) => s + r.usd, 0) * 1_000_000) / 1_000_000, tokens: rows.reduce((s, r) => s + r.inputTokens + r.outputTokens, 0), hasEstimated: rows.some((r) => r.estimated) };
  }

  forJob(jobId: string) { return this.sum((e) => e.jobId === jobId); }
  total() { return this.sum(() => true); }
  by(key: "model" | "task" | "agent" | "chapter") {
    const out: Record<string, ReturnType<CostLedger["sum"]>> = {};
    for (const k of new Set(this.entries.map((e) => String(e[key] ?? "-")))) out[k] = this.sum((e) => String(e[key] ?? "-") === k);
    return out;
  }

  /** ¿Se puede hacer OTRA llamada? Se evalúa ANTES de llamar al modelo. */
  check(jobId: string, budget: Budget, nextCallUsd = 0): BudgetCheck {
    const s = this.forJob(jobId);
    const remainingUsd = budget.maxUsd == null ? null : Math.round((budget.maxUsd - s.usd) * 1_000_000) / 1_000_000;
    if (budget.maxCalls != null && s.calls >= budget.maxCalls) return { allowed: false, reason: "BUDGET_CALLS_EXHAUSTED", spentUsd: s.usd, calls: s.calls, remainingUsd };
    if (budget.maxUsd != null && s.usd + nextCallUsd > budget.maxUsd) return { allowed: false, reason: "BUDGET_USD_EXHAUSTED", spentUsd: s.usd, calls: s.calls, remainingUsd };
    return { allowed: true, reason: "OK", spentUsd: s.usd, calls: s.calls, remainingUsd };
  }
}
