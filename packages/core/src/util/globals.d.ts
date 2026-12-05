// Minimal declarations for the web-standard globals that exist in every runtime rowtrace
// supports (browsers, Node 20+, Deno, Bun). Core deliberately does not depend on DOM or
// Node type libraries so platform specific APIs cannot slip in.
declare class TextEncoder {
  encode(input?: string): Uint8Array;
}
declare class TextDecoder {
  constructor(label?: string);
  decode(input?: Uint8Array): string;
}
interface AbortSignal {
  readonly aborted: boolean;
  readonly reason: unknown;
  addEventListener(type: 'abort', listener: () => void, options?: { once?: boolean }): void;
  removeEventListener(type: 'abort', listener: () => void): void;
  throwIfAborted(): void;
}
declare class AbortController {
  readonly signal: AbortSignal;
  abort(reason?: unknown): void;
}
declare const fetch: import('./fetch.js').RtFetch | undefined;
declare function setTimeout(handler: () => void, ms?: number): unknown;
declare function clearTimeout(id: unknown): void;
declare const console: { warn(...args: unknown[]): void; error(...args: unknown[]): void };
