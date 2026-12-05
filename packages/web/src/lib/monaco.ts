import * as monaco from 'monaco-editor/esm/vs/editor/editor.api';
import 'monaco-editor/esm/vs/basic-languages/sql/sql.contribution';
import 'monaco-editor/esm/vs/basic-languages/yaml/yaml.contribution';
import 'monaco-editor/esm/vs/editor/contrib/suggest/browser/suggestController';
import 'monaco-editor/esm/vs/editor/contrib/hover/browser/hoverContribution';
import 'monaco-editor/esm/vs/editor/contrib/find/browser/findController';
import 'monaco-editor/esm/vs/editor/contrib/comment/browser/comment';
import 'monaco-editor/esm/vs/editor/contrib/wordHighlighter/browser/wordHighlighter';
import EditorWorker from 'monaco-editor/esm/vs/editor/editor.worker?worker';
import { loader } from '@monaco-editor/react';

// Monaco is bundled with the app (no CDN), so self hosted and offline installs work.
(self as unknown as { MonacoEnvironment: unknown }).MonacoEnvironment = {
  getWorker: () => new EditorWorker(),
};
loader.config({ monaco });

/** Words offered by autocomplete, keyed by model URI. Updated by the editor component. */
export const completionWords = new Map<string, { placeholders?: string[]; sql?: string[] }>();

monaco.languages.register({ id: 'rowtrace-prompt' });
monaco.languages.setMonarchTokensProvider('rowtrace-prompt', {
  tokenizer: {
    root: [
      [/\{\{\s*[^{}]+?\s*\}\}/, 'variable'],
      [/./, ''],
    ],
  },
});
monaco.editor.defineTheme('rowtrace', {
  base: 'vs',
  inherit: true,
  rules: [{ token: 'variable', foreground: '7c3aed', fontStyle: 'bold' }],
  colors: { 'editor.background': '#ffffff' },
});

monaco.languages.registerCompletionItemProvider('rowtrace-prompt', {
  triggerCharacters: ['{'],
  provideCompletionItems(model, position) {
    const words = completionWords.get(model.uri.toString())?.placeholders ?? [];
    const line = model.getLineContent(position.lineNumber).slice(0, position.column - 1);
    const open = line.lastIndexOf('{{');
    const inside = open >= 0 && line.indexOf('}}', open) < 0;
    const startCol = inside ? open + 1 : position.column;
    const range = new monaco.Range(
      position.lineNumber,
      startCol,
      position.lineNumber,
      position.column,
    );
    return {
      suggestions: words.map((w) => ({
        label: `{{${w}}}`,
        kind: monaco.languages.CompletionItemKind.Variable,
        insertText: `{{${w}}}`,
        detail: 'input column',
        range,
      })),
    };
  },
});

monaco.languages.registerCompletionItemProvider('sql', {
  provideCompletionItems(model, position) {
    const words = completionWords.get(model.uri.toString())?.sql ?? [];
    const word = model.getWordUntilPosition(position);
    const range = new monaco.Range(
      position.lineNumber,
      word.startColumn,
      position.lineNumber,
      word.endColumn,
    );
    return {
      suggestions: words.map((w) => ({
        label: w,
        kind: monaco.languages.CompletionItemKind.Field,
        insertText: /^[A-Za-z_][A-Za-z0-9_]*$/.test(w) ? w : `"${w}"`,
        range,
      })),
    };
  },
});

export { monaco };
