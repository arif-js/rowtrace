/** The subset of the web fetch API core uses. Browsers, Node 20+, Deno and Bun all provide it. */
export interface RtHeaders {
  get(name: string): string | null;
}
export interface RtResponse {
  readonly ok: boolean;
  readonly status: number;
  readonly headers: RtHeaders;
  text(): Promise<string>;
}
export interface RtRequestInit {
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  signal?: AbortSignal;
}
export type RtFetch = (url: string, init?: RtRequestInit) => Promise<RtResponse>;
