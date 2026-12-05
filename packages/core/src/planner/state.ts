/** What the last successful (or failed) run of each node produced. Persisted between sessions. */
export interface StepState {
  hash: string;
  status: 'done' | 'error';
  runId: string;
  finishedAt: string;
  rowCount?: number;
  error?: string;
  /** LLM steps: signature used */
  signature?: string;
  /** physical table holding the output */
  table?: string;
}

export interface RunState {
  version: 1;
  steps: Record<string, StepState>;
}

export function emptyRunState(): RunState {
  return { version: 1, steps: {} };
}
