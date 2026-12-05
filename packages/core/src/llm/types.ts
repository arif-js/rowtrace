export interface LlmUsage {
  input_tokens: number;
  output_tokens: number;
}

export interface LlmRequest {
  model: string;
  prompt: string;
  system?: string;
  params: Record<string, unknown>;
  /** JSON Schema the response must satisfy. When set, providers request structured JSON output. */
  jsonSchema?: Record<string, unknown>;
  signal?: AbortSignal;
}

export interface LlmResponse {
  text: string;
  json?: unknown;
  usage: LlmUsage;
  raw_status: number;
  latency_ms: number;
}

export interface ProviderContext {
  apiKey?: string;
  config: Record<string, unknown>;
  fetch: import('../util/fetch.js').RtFetch;
}

/** Thrown by providers for HTTP failures so retry logic can inspect the status. */
export class ProviderHttpError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly retryAfterMs?: number,
    readonly body?: string,
  ) {
    super(message);
    this.name = 'ProviderHttpError';
  }
}

export interface LlmProviderDefinition {
  id: string;
  label: string;
  /** Whether an API key is required. Local endpoints usually do not need one. */
  requiresApiKey: boolean;
  /** Known models to offer in pickers. Free text is always allowed. */
  models?: string[];
  /** Extra config fields (e.g. base URL) shown in settings. */
  configFields?: { key: string; label: string; placeholder?: string }[];
  complete(request: LlmRequest, ctx: ProviderContext): Promise<LlmResponse>;
  /** USD cost, or null when the model price is unknown. */
  estimateCost?(model: string, usage: LlmUsage): number | null;
}
