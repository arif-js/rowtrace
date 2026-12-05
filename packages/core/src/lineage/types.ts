export interface ColumnRef {
  dataset: string;
  column: string;
}

export type LineageKind = 'direct' | 'expression' | 'aggregate' | 'llm' | 'source' | 'unknown';

export interface ColumnLineage {
  column: string;
  kind: LineageKind;
  /** Upstream columns this column is computed from. */
  sources: ColumnRef[];
  /** True when the resolver could not fully determine the sources. */
  partial?: boolean;
  /** For LLM outputs: the step signature and prompt version. */
  signature?: string;
  /** Short human readable description, e.g. the expression. */
  detail?: string;
}

export interface LineageNode {
  dataset: string;
  column: string;
  stepId?: string;
  stepType?: string;
  kind: LineageKind;
  detail?: string;
  signature?: string;
  /** For source datasets: the file path. */
  file?: string;
  partial?: boolean;
}

export interface LineageEdge {
  from: string; // node key dataset.column
  to: string;
}

export interface LineageGraph {
  root: string;
  nodes: Record<string, LineageNode>;
  edges: LineageEdge[];
  partial: boolean;
}
