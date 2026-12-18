# Self-hosting the web app

The web app is a static site: HTML, JS, WASM and DuckDB extensions. Serve the contents of
`packages/web/dist` from any static host (GitHub Pages, S3, Netlify, nginx). There is no server
component and no data leaves the browser.

## Build

```bash
pnpm install
pnpm build            # builds core, cli and web
# the site is in packages/web/dist
```

`pnpm build` also runs `packages/web/scripts/fetch-duckdb-extensions.mjs`, which downloads the
DuckDB `json` and `parquet` extensions for the bundled DuckDB version into
`packages/web/public/duckdb-extensions/<version>/` so the app serves them itself, with no runtime
request to `extensions.duckdb.org`.

- If the download succeeds, a `manifest.json` records the version. At startup the app checks it
  against the running DuckDB and points DuckDB's extension repository at that folder.
- If the download fails (e.g. a build with no network), the build still succeeds and the app
  falls back to DuckDB's default extension repository. CSV pipelines keep working; Parquet, JSON
  and column lineage show a warning until extensions load.
- To rebuild the extensions or pick a different DuckDB version: `FORCE=1 pnpm --filter
@rowtrace/web build`, or set `DUCKDB_VERSION=1.33.0` before the build.

The download is best-effort and the files are git-ignored
(`packages/web/public/duckdb-extensions/`), so a fresh checkout re-downloads them on build.

## Base path

Assets use relative URLs by default (`base: './'`), so `dist` can be served from any path. For
GitHub Pages, set the base to the repository path at build time:

```bash
ROWTRACE_BASE=/my-repo/ pnpm --filter @rowtrace/web build
```

`deploy.yml` does this automatically for the `main` branch.

## Content Security Policy

The production build includes a Content Security Policy as a `<meta>` tag (see `CSP` in
`packages/web/vite.config.ts`). It only allows same-origin scripts (plus WebAssembly compilation
for DuckDB) and blocks plugins and form posts. `connect-src` allows any `https:` origin and
`localhost`, because the OpenAI-compatible provider can be pointed at any endpoint.

If your deployment only uses fixed providers, you can tighten it, either by editing `CSP` before
building or by sending a stricter `Content-Security-Policy` response header from your host (a
header and the meta tag both apply; the browser enforces both). For example, Anthropic only:

```
connect-src 'self' blob: data: https://api.anthropic.com https://extensions.duckdb.org
```

Response headers can also set `frame-ancestors`, which a meta tag cannot.

## Requirements for the browser

rowtrace needs WebAssembly, Web Workers and, for persistence across reloads, the Origin Private
File System or IndexedDB. Current Chrome, Edge, Firefox and Safari provide all of these. With no
persistent storage the app runs in memory and warns that projects are lost on reload.

Single-page routing is hash-based (`#demo`), so the static host needs no rewrite rules.

## Serving

Any server that serves static files works. Two details:

- Serve `.wasm` files as `application/wasm` (most servers do).
- The Origin Private File System needs a secure context: HTTPS, or `http://localhost`. On plain
  HTTP over a network the app falls back to IndexedDB.

```bash
# quick local check
pnpm --filter @rowtrace/web exec vite preview --port 8080
# or any static server
python3 -m http.server -d packages/web/dist 8080
```

## Behind a VPN or air-gapped

Nothing in the app calls out except the LLM providers you configure (and DuckDB's extension
repository if the build could not bundle the extensions). In a closed network, copy
`packages/web/public/duckdb-extensions/` from a build that had network access, and point the
`openai-compatible` provider at a model server or gateway inside the network in **Settings**.
Data and keys then stay between the user's browser and that server.

## Local models

Any server with an OpenAI-compatible `/chat/completions` endpoint works with the
`openai-compatible` provider. For Ollama:

```bash
OLLAMA_ORIGINS="https://arif-js.github.io" ollama serve   # or your self-hosted origin
```

`OLLAMA_ORIGINS` lets the page's origin call the local server from the browser (CORS). Then set
the base URL to `http://localhost:11434/v1` in Settings and use a model name such as `llama3.1`
in the step. The default Content Security Policy allows `http://localhost:*` and
`http://127.0.0.1:*`. Local model prices show as unknown.

For the CLI, set `ROWTRACE_OPENAI_COMPATIBLE_BASE_URL`; no CORS setting is needed there.
