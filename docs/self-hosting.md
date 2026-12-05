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
