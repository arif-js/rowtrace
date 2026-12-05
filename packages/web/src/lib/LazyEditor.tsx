import { lazy, Suspense } from 'react';
import type { CodeEditorProps } from './CodeEditor';

const Inner = lazy(() => import('./CodeEditor'));

/** Monaco loads on first use so the landing page stays light. */
export function LazyEditor(props: CodeEditorProps) {
  return (
    <Suspense
      fallback={
        <textarea
          className="input font-mono text-[12px]"
          style={{ height: props.height ?? 200 }}
          value={props.value}
          readOnly={props.readOnly}
          onChange={(e) => props.onChange?.(e.target.value)}
        />
      }
    >
      <Inner {...props} />
    </Suspense>
  );
}
