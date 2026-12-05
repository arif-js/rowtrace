import { useEffect, useRef } from 'react';
import Editor, { type OnMount } from '@monaco-editor/react';
import { completionWords, monaco } from './monaco';

export interface CodeEditorProps {
  value: string;
  onChange?: (v: string) => void;
  language: 'sql' | 'yaml' | 'json' | 'rowtrace-prompt' | 'plaintext';
  height?: number | string;
  readOnly?: boolean;
  placeholders?: string[];
  sqlWords?: string[];
  testId?: string;
}

export default function CodeEditor({
  value,
  onChange,
  language,
  height = 200,
  readOnly,
  placeholders,
  sqlWords,
  testId,
}: CodeEditorProps) {
  const uri = useRef<string | null>(null);
  useEffect(() => {
    if (uri.current)
      completionWords.set(uri.current, {
        ...(placeholders ? { placeholders } : {}),
        ...(sqlWords ? { sql: sqlWords } : {}),
      });
  }, [placeholders, sqlWords]);
  useEffect(
    () => () => {
      if (uri.current) completionWords.delete(uri.current);
    },
    [],
  );
  const onMount: OnMount = (editor) => {
    const model = editor.getModel();
    if (model) {
      uri.current = model.uri.toString();
      completionWords.set(uri.current, {
        ...(placeholders ? { placeholders } : {}),
        ...(sqlWords ? { sql: sqlWords } : {}),
      });
    }
  };
  return (
    <div className="overflow-hidden rounded-md border border-slate-300" data-testid={testId}>
      <Editor
        height={height}
        language={language === 'json' ? 'plaintext' : language}
        theme="rowtrace"
        value={value}
        onChange={(v) => onChange?.(v ?? '')}
        onMount={onMount}
        options={{
          readOnly,
          minimap: { enabled: false },
          fontSize: 12,
          fontFamily: "'Geist Mono Variable', 'Geist Mono', ui-monospace, Menlo, monospace",
          lineNumbers: language === 'rowtrace-prompt' ? 'off' : 'on',
          wordWrap: 'on',
          scrollBeyondLastLine: false,
          renderLineHighlight: 'none',
          folding: false,
          tabSize: 2,
          automaticLayout: true,
          quickSuggestions: language !== 'rowtrace-prompt',
          padding: { top: 6, bottom: 6 },
        }}
      />
    </div>
  );
}

export { monaco };
