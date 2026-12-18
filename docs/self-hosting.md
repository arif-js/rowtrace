# Self-hosting

rowtrace is a static site. Building it produces a folder of HTML, JavaScript and WebAssembly that
any static file server can serve. There is no backend, database or telemetry.

## Build

```bash
git clone https://github.com/arif-js/rowtrace && cd rowtrace
pnpm install
pnpm build
```

The site is in `packages/web/dist`. It uses relative URLs, so it works from any path
(`https://intranet.example/tools/rowtrace/`), including a plain folder on a file share served by
a web server. Set `ROWTRACE_BASE=/some/path/` at build time for absolute URLs.

Requirements: Node 20+ and pnpm. During the build, `scripts/fetch-duckdb-extensions.mjs`
downloads DuckDB's `json` and `parquet` WebAssembly extensions into the output so the site does
not need DuckDB's extension server at runtime. If that download is not possible, the build still
succeeds; the app then tries DuckDB's default extension repository and, failing that, works
without JSON/Parquet files and lineage (CSV and everything else still work). Copy the
`duckdb-extensions` folder from a build that had network access to make an offline build
complete.

## Serving

Any server that serves static files works. Two details:

- Serve `.wasm` files as `application/wasm` (most servers do).
- The app uses the Origin Private File System for storage, which needs a secure context: HTTPS,
  or `http://localhost`. On plain HTTP over a network the app falls back to IndexedDB.

```bash
# quick local check
pnpm --filter @rowtrace/web exec vite preview --port 8080
# or any static server
python3 -m http.server -d packages/web/dist 8080
```

## Behind a VPN or air-gapped

Nothing in the app calls out except the LLM providers you configure. In a closed network, point
the `openai-compatible` provider at a model server inside the network, or a gateway that you
control, in **Settings**. Data and keys stay between the user's browser and that server.

## Local models

Any server with an OpenAI-compatible `/chat/completions` endpoint works with the
`openai-compatible` provider. For Ollama:

```bash
OLLAMA_ORIGINS="https://arif-js.github.io" ollama serve   # or your self-hosted origin
```

`OLLAMA_ORIGINS` allows the page's origin to call the local server from the browser (CORS).
Then in Settings set the base URL to `http://localhost:11434/v1` and use a model name such as
`llama3.1` in the step. Calls to local models cost nothing; their price shows as unknown unless
you add them to the price table.

For the CLI, set `ROWTRACE_OPENAI_COMPATIBLE_BASE_URL`; no CORS setting is needed there.

## GitHub Pages

`.github/workflows/deploy.yml` builds and publishes `packages/web/dist` on every push to `main`.
In a fork, enable Pages with "GitHub Actions" as the source.
