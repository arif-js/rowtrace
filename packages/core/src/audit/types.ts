export type CallStatus = 'ok' | 'cached' | 'invalid_json' | 'policy_blocked' | 'error';

/** One row of the call log (_rowtrace_calls). */
export interface CallRecord {
  run_id: string;
  step_id: string;
  step_signature: string;
  row_key: string;
  row_hash: string;
  provider: string;
  model: string;
  params_json: string;
  /** The prompt exactly as sent, after masking. */
  prompt_text: string;
  pii_masked_count: number;
  response_text: string | null;
  parsed_json: string | null;
  status: CallStatus;
  error_message: string | null;
  input_tokens: number;
  output_tokens: number;
  /** null when the model price is unknown */
  cost_usd: number | null;
  latency_ms: number;
  started_at: string;
  /** preview calls never feed downstream steps */
  mode?: 'full' | 'preview';
}

export const CALL_COLUMNS: { name: keyof CallRecord; type: string }[] = [
  { name: 'run_id', type: 'VARCHAR' },
  { name: 'step_id', type: 'VARCHAR' },
  { name: 'step_signature', type: 'VARCHAR' },
  { name: 'row_key', type: 'VARCHAR' },
  { name: 'row_hash', type: 'VARCHAR' },
  { name: 'provider', type: 'VARCHAR' },
  { name: 'model', type: 'VARCHAR' },
  { name: 'params_json', type: 'VARCHAR' },
  { name: 'prompt_text', type: 'VARCHAR' },
  { name: 'pii_masked_count', type: 'INTEGER' },
  { name: 'response_text', type: 'VARCHAR' },
  { name: 'parsed_json', type: 'VARCHAR' },
  { name: 'status', type: 'VARCHAR' },
  { name: 'error_message', type: 'VARCHAR' },
  { name: 'input_tokens', type: 'INTEGER' },
  { name: 'output_tokens', type: 'INTEGER' },
  { name: 'cost_usd', type: 'DOUBLE' },
  { name: 'latency_ms', type: 'INTEGER' },
  { name: 'started_at', type: 'VARCHAR' },
  { name: 'mode', type: 'VARCHAR' },
];

export interface RunRecord {
  run_id: string;
  pipeline_hash: string;
  started_at: string;
  finished_at: string;
  mode: 'full' | 'preview';
  status: 'ok' | 'failed' | 'blocked' | 'cancelled';
  /** true when draft LLM steps were allowed (non production) */
  allow_draft?: boolean;
  steps_run: string[];
  totals_json: string;
  policy_results_json: string;
}

export const RUN_COLUMNS: { name: keyof RunRecord; type: string }[] = [
  { name: 'run_id', type: 'VARCHAR' },
  { name: 'pipeline_hash', type: 'VARCHAR' },
  { name: 'started_at', type: 'VARCHAR' },
  { name: 'finished_at', type: 'VARCHAR' },
  { name: 'mode', type: 'VARCHAR' },
  { name: 'status', type: 'VARCHAR' },
  { name: 'allow_draft', type: 'BOOLEAN' },
  { name: 'steps_run', type: 'VARCHAR' },
  { name: 'totals_json', type: 'VARCHAR' },
  { name: 'policy_results_json', type: 'VARCHAR' },
];

export interface CachedCall {
  response_text: string;
  parsed_json: string | null;
  input_tokens: number;
  output_tokens: number;
  cost_usd: number | null;
  model: string;
  created_at: string;
}

/** Row level LLM result cache keyed by (row hash, step signature). */
export interface CallCache {
  get(key: string): Promise<CachedCall | undefined>;
  set(key: string, value: CachedCall): Promise<void>;
}

export class MemoryCallCache implements CallCache {
  readonly entries = new Map<string, CachedCall>();
  async get(key: string) {
    return this.entries.get(key);
  }
  async set(key: string, value: CachedCall) {
    this.entries.set(key, value);
  }
}
