export type TokenPrice = { inputPerMillionUsd: number; outputPerMillionUsd: number };

/** Precios publicados conocidos. No se inventan precios para modelos nuevos: ver UNKNOWN_MODEL_PRICE. */
export const KNOWN_PRICES: Record<string, TokenPrice> = {
  "gemini-2.5-flash": { inputPerMillionUsd: 0.3, outputPerMillionUsd: 2.5 },
  "gemini-2.5-pro": { inputPerMillionUsd: 1.25, outputPerMillionUsd: 10 },
};

/** Precio CONSERVADOR (clase "pro") para modelos sin tarifa registrada. Nunca 0: sobreestimar es seguro, subestimar no. */
export const UNKNOWN_MODEL_PRICE: TokenPrice = { inputPerMillionUsd: 1.25, outputPerMillionUsd: 10 };

export type CostEstimate = { usd: number; estimated: boolean; model: string; price: TokenPrice };

export function priceTable(overrideJson?: string): Record<string, TokenPrice> {
  if (!overrideJson?.trim()) return KNOWN_PRICES;
  try {
    return { ...KNOWN_PRICES, ...(JSON.parse(overrideJson) || {}) };
  } catch {
    return KNOWN_PRICES;
  }
}

export function estimateCostUsd(model: string, inputTokens: number, outputTokens: number, overrideJson?: string): CostEstimate {
  const table = priceTable(overrideJson);
  const known = table[model];
  const price = known || UNKNOWN_MODEL_PRICE;
  const usd = (Math.max(0, inputTokens || 0) / 1_000_000) * price.inputPerMillionUsd + (Math.max(0, outputTokens || 0) / 1_000_000) * price.outputPerMillionUsd;
  return { usd: Math.round(usd * 1_000_000) / 1_000_000, estimated: !known, model, price };
}
