/**
 * Editable model and price table (USD per 1M tokens). Update this one file when providers
 * change prices or release models. Models not listed here show cost as unknown, never zero.
 * Prices last reviewed: 2026-12.
 */
export interface ModelPrice {
  provider: string;
  model: string;
  input_per_mtok: number;
  output_per_mtok: number;
  /** Display note, e.g. a tier condition. */
  note?: string;
}

export const MODEL_PRICES: ModelPrice[] = [
  // anthropic
  {
    provider: 'anthropic',
    model: 'claude-haiku-5-5',
    input_per_mtok: 0.1,
    output_per_mtok: 0.5,
    note: 'prompts up to 100K tokens',
  },
  { provider: 'anthropic', model: 'claude-haiku-4-5', input_per_mtok: 1, output_per_mtok: 5 },
  { provider: 'anthropic', model: 'claude-sonnet-5-5', input_per_mtok: 2, output_per_mtok: 10 },
  { provider: 'anthropic', model: 'claude-sonnet-5', input_per_mtok: 2, output_per_mtok: 10 },
  { provider: 'anthropic', model: 'claude-sonnet-4-6', input_per_mtok: 3, output_per_mtok: 15 },
  { provider: 'anthropic', model: 'claude-opus-5-5', input_per_mtok: 4, output_per_mtok: 20 },
  { provider: 'anthropic', model: 'claude-opus-5', input_per_mtok: 5, output_per_mtok: 25 },
  { provider: 'anthropic', model: 'claude-opus-4-8', input_per_mtok: 5, output_per_mtok: 25 },
  { provider: 'anthropic', model: 'claude-fable-5-2', input_per_mtok: 8, output_per_mtok: 40 },
  // openai (verify against the provider's current price page before relying on estimates)
  { provider: 'openai', model: 'gpt-4o-mini', input_per_mtok: 0.15, output_per_mtok: 0.6 },
  { provider: 'openai', model: 'gpt-4o', input_per_mtok: 2.5, output_per_mtok: 10 },
  { provider: 'openai', model: 'gpt-4.1-mini', input_per_mtok: 0.4, output_per_mtok: 1.6 },
  { provider: 'openai', model: 'gpt-4.1', input_per_mtok: 2, output_per_mtok: 8 },
];

export function findPrice(model: string, provider?: string): ModelPrice | undefined {
  return MODEL_PRICES.find(
    (p) =>
      p.model === model &&
      (!provider || p.provider === provider || provider === 'openai-compatible'),
  );
}

/** USD cost for a usage, or null if the price is unknown. */
export function priceFor(
  model: string,
  usage: { input_tokens: number; output_tokens: number },
  provider?: string,
): number | null {
  const p = findPrice(model, provider);
  if (!p) return null;
  return (
    (usage.input_tokens * p.input_per_mtok + usage.output_tokens * p.output_per_mtok) / 1_000_000
  );
}

export function modelsFor(provider: string): string[] {
  return MODEL_PRICES.filter((p) => p.provider === provider).map((p) => p.model);
}

/** Rough token estimate used before a run (about 4 characters per token). */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}
