// Token accounting → cost. Prices are public list-price estimates (USD / 1M tokens).
// A model that is not in the table is reported as "cost unknown", never guessed.
const USD_PER_NPR = 1 / 133; // ~ NPR 133 = USD 1 (Sept 2026)

const PRICE: Record<string, { in: number; out: number }> = {
  // Off-peak DeepSeek list price (peak is double). Check before quoting.
  'deepseek-v4.1-flash': { in: 0.15, out: 0.6 },
  'gpt-5.5': { in: 1.25, out: 10 },
  'deepseek-v4-flash': { in: 0.1, out: 0.3 },
  'deepseek-v4-pro': { in: 0.55, out: 2.2 },
};

export function priceOf(model: string): { in: number; out: number } | null {
  const m = model.toLowerCase();
  if (m.endsWith(':free')) return { in: 0, out: 0 };
  const name = m.slice(m.lastIndexOf('/') + 1);
  return PRICE[name] ?? (name.startsWith('gpt-5.5') ? PRICE['gpt-5.5'] : null);
}

export interface Meter {
  promptTokens: number;
  completionTokens: number;
  usd: number;
  calls: number;
  unknownPrice: boolean;
}

export function newMeter(): Meter {
  return { promptTokens: 0, completionTokens: 0, usd: 0, calls: 0, unknownPrice: false };
}

export function addUsage(
  meter: Meter,
  model: string,
  usage?: { prompt_tokens?: number; completion_tokens?: number },
) {
  const p = usage?.prompt_tokens ?? 0;
  const c = usage?.completion_tokens ?? 0;
  const price = priceOf(model);
  if (price) meter.usd += (p * price.in + c * price.out) / 1_000_000;
  else meter.unknownPrice = true;
  meter.promptTokens += p;
  meter.completionTokens += c;
  meter.calls += 1;
}

export const npr = (usd: number) => usd / USD_PER_NPR;

/** Rupees to store, or null when any call used a model with no known price. */
export const costNpr = (meter: Meter) =>
  meter.unknownPrice ? null : Math.round(npr(meter.usd) * 100) / 100;

export const costLabel = (meter: Meter) => {
  const c = costNpr(meter);
  return c == null ? 'cost unknown' : `NPR ${c.toFixed(2)}`;
};
