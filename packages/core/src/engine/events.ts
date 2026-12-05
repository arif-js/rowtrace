export type RunMode = 'full' | 'preview';

export type StepRunStatus = 'pending' | 'running' | 'done' | 'skipped' | 'error' | 'blocked';

export type RunEvent =
  | { type: 'run_started'; runId: string; mode: RunMode; steps: string[] }
  | { type: 'step_started'; runId: string; stepId: string }
  | {
      type: 'step_progress';
      runId: string;
      stepId: string;
      rowsTotal: number;
      rowsDone: number;
      rowsCached: number;
      failures: number;
      costUsd: number;
    }
  | {
      type: 'step_finished';
      runId: string;
      stepId: string;
      status: StepRunStatus;
      rowCount?: number;
      error?: string;
      durationMs: number;
    }
  | {
      type: 'policy';
      runId: string;
      stepId?: string;
      policy: string;
      decision: 'allow' | 'transform' | 'block';
      reason?: string;
    }
  | {
      type: 'log';
      runId: string;
      level: 'info' | 'warn' | 'error';
      message: string;
      stepId?: string;
    }
  | {
      type: 'run_finished';
      runId: string;
      status: 'ok' | 'failed' | 'blocked' | 'cancelled';
      costUsd: number;
      durationMs: number;
    };
