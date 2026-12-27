# Changelog

All notable changes to this project are documented here.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [2.7.0] - 2026-12-27

### Security

- HTTP mode now requires a bearer token. Up to 2.6.0, anyone who could reach the port could read,
  change and delete notes. stdio, the default, was not affected. Set `MCP_HTTP_TOKEN` and send
  `Authorization: Bearer <token>`. Without it, the server prints a new token at every start.
  `HTTP_ALLOW_UNAUTHENTICATED=true` turns the token off, unless `MCP_HTTP_TOKEN` is set. The check is
  `createHttpAccess` from somamcp 2.22.0.
- With the token off, requests must name localhost or a host in `HTTP_ALLOWED_HOSTS`, and web pages
  may call the server only from `HTTP_ALLOWED_ORIGINS`.
- The Docker examples publish the port on `127.0.0.1` only.

## [2.6.0] - 2026-12-26

### Added

- Each release now carries Claude Desktop bundles (`.mcpb`) for Windows x64, macOS on Apple
  Silicon, and Linux x64. A new workflow builds each one on its own system.
- Tags: `list_tags` and `edit_note_tags`, a `tags` option on `create_note`, and a `Tags:` line in
  `read_note`. Thanks to [@andersonmarcelino](https://github.com/andersonmarcelino) for these, the
  attachment tools and the pagination fix ([#21]).
- Attachments: `list_note_attachments`, `download_attachment` (text, images and PDFs) and
  `attach_file` (from a public URL or base64 data), up to 25 MB. Reading PDFs needs poppler, which
  the Docker image includes ([#21]).
- `search_notes` takes a `limit`, up to 1,000 notes. The default is 100, and the result now says when
  more notes match ([#21]).

### Changed

- Dependencies bumped: functype 2.6.1.
- `pnpm build:mcpb` names the bundle for the system that built it, such as
  `joplin-mcp-server-<version>-darwin-arm64.mcpb`. Its manifest now lists only that system. The build
  also fails if `sqlite3` or `keytar` doesn't load, and it pins the `mcpb` packer to 2.1.2.
- The Docker image builds from source, so `docker build .` no longer needs a prebuilt `dist/`. Set
  `JOPLIN_MCP_HTTP_HOST` to change the address it listens on ([#21]).

### Fixed

- The Docker image exited at startup unless a sync target was set. A blank `JOPLIN_SYNC_*` variable now
  counts as unset ([#21]).
- `read_notebook` stopped at 100 notes. It now lists every note in the notebook ([#21]).

## [2.5.0] - 2026-12-21

### Changed

- Dependencies bumped: functype 2.6.0 and somamcp 2.21.0 ([#23]).
- Node 22.12 or newer is now required (was 22.0). somamcp 2.21 depends on hono 5, which needs
  22.12. Upgrade Node if you run an older 22.x.

### Fixed

- `pnpm build:mcpb` failed on Windows with `spawnSync npm ENOENT`. It now runs npm and npx
  through a shell there. Build the bundle on Windows to get Windows copies of the native modules ([#24]).

## [2.4.0] - 2026-11-26

### Changed

- Node 22 or newer is now required (was 18). The MCP SDK that somamcp builds on needs 20,
  and CI tests 22 and 24.
- Both transports run on [somamcp](https://github.com/sapientsai/SomaMCP), from one tool registry.
  stdio no longer uses the MCP SDK directly, and HTTP no longer uses FastMCP. The server reports
  itself as `joplin-mcp-server` on both.
  - stdio tool errors arrive in the same JSON envelope as HTTP (below) instead of bare text.
  - stdio checks arguments against each tool's schema, so a wrong type or a missing required field
    is a tool error before the tool runs. An unknown tool name is a JSON-RPC error (-32602).
  - A call still in flight when stdin closes runs to completion but gets no reply. MCP hosts keep
    stdin open, so this only affects piped, one-shot use.
  - HTTP mode now uses the sidecar the same way stdio does, so `sync` there drives a real sync
    instead of reporting that on-demand sync is unavailable.
- HTTP mode still serves `/mcp` on `--http-port`, on localhost by default.
  - New `--http-host` flag (or `JOPLIN_MCP_HTTP_HOST`) picks the interface. HTTP mode has no auth,
    so listening beyond localhost is opt-in. The Docker image passes `--http-host 0.0.0.0`.
  - `/health` now answers `{"name":"joplin-mcp-server","status":"running"}`.
  - Tool errors arrive as somamcp's JSON envelope instead of bare text. A tool's own failure, and
    Joplin being unreachable, are `errorCategory: "execution"` with the message unchanged. Other
    errors get a category and suggestion from somamcp.
  - No CORS headers, so a browser page can't call the server directly. FastMCP allowed any origin,
    which with no auth let any web page drive the tools.
  - The legacy SSE endpoint (`/sse`) and HTTP sessions are gone; Streamable HTTP on `/mcp` is
    stateless. Request bodies up to 10 MiB are accepted, as before.
- When Joplin can't be reached, tools report it as a tool error (`errorCategory: "execution"`).
- Requests to Joplin go through functype's `Http` client instead of axios, with the same timeouts.
  Status errors read as before (`Request failed with status code 404`). Connection errors now read
  `fetch failed: connect ECONNREFUSED ...`. The API token is redacted from any error message.
- Dependencies bumped, including functype 2.

### Fixed

- A tool call that arrived while the sidecar was still starting spawned a second Joplin server.
  That one exited because the port was taken, so the call failed with `SPAWN_FAILED` and the first
  server was orphaned. A start in flight is now shared.

### Added

- `npm version` now propagates the new version into `server.json` and `manifest.json`
  automatically, via the `version` lifecycle hook, so the synced files land in the version
  commit. Releasing previously meant hand-editing four version fields across three files,
  and a tagged commit that missed one failed its own `check:versions` gate.

## [2.3.3] - 2026-08-30

### Added

- Published to the [MCP registry](https://registry.modelcontextprotocol.io) on each release.
  `server.json` describes the package and its environment variables; the publish workflow
  authenticates with the same GitHub OIDC identity npm provenance already uses, so no new
  secrets are needed.
- `pnpm check:versions` fails when `server.json` (which carries the version twice),
  `manifest.json`, or `package.json`'s `mcpName` drift out of agreement. Runs in CI and
  before publish.

## [2.3.2] - 2026-08-30

### Added

- CI now fails a build that would publish a package missing a file the previous release
  shipped (`pnpm check:package`). Build-hash suffixes are normalized so a rebuilt chunk
  does not read as a loss, and an unpublished package skips rather than fails. Runs in
  `ci.yml` on pushes and PRs, and in `publish.yml` immediately before `npm publish`.
- This changelog. It ships with the package alongside the README and LICENSE.

## [2.3.1] - 2026-08-30

### Fixed

- `manifest.json` is published again. It was dropped from the `files` array in
  `package.json` and so was absent from the 2.3.0 tarball, breaking the MCPB bundle that
  2.2.2 added. The `build:mcpb` script was lost the same way and is also restored.
- The MCPB manifest's version is now derived from `package.json` at build time instead of
  being copied verbatim. That field was maintained by hand and had already gone stale.

## [2.3.0] - 2026-08-30

### Added

- S3-compatible storage providers — Backblaze B2, MinIO, Cloudflare R2, Wasabi ([#9]).
  Three new options, each with an environment fallback:
  - `--sync-region` / `JOPLIN_SYNC_REGION` (default `us-east-1`)
  - `--sync-endpoint` / `JOPLIN_SYNC_ENDPOINT` (default `https://s3.amazonaws.com/`)
  - `--sync-force-path-style` / `JOPLIN_SYNC_FORCE_PATH_STYLE` (default `false`)

  The `s3` target previously pinned the region to `us-east-1` and never wrote Joplin's
  `sync.8.url`, so every request went to AWS regardless of the bucket. Defaults match
  Joplin's own, so existing AWS setups are unaffected. The endpoint is validated at parse
  time rather than failing later inside a sync run.

### Fixed

- `--sync-path` was variable-expanded for every sync target, so a `$` inside a WebDAV,
  Nextcloud, or Joplin Server URL was rewritten to an empty string. Expansion now applies
  only to the `filesystem` target.
- `npx joplin-mcp-server --help` listed no sync options at all. `bin.ts` carried its own
  abbreviated help that shadowed the full text; both entry points now share one module.

## [2.2.2] - 2026-07-27

### Added

- MCPB bundle: `manifest.json` and a `build:mcpb` script that packs a self-contained
  bundle including the Joplin CLI the sidecar spawns ([#8]).

## [2.2.1] - 2026-07-24

### Fixed

- The `sync` tool now actually syncs in sidecar mode ([#7]).

## [2.2.0] - 2026-07-23

### Changed

- The sidecar runs against the correct profile, shares one Joplin instance across MCP
  clients, and the token workflow is simplified ([#6]).
- CI and publish run on Node 24, which fixes npm OIDC trusted publishing ([#5]).
- Upgraded to ts-builds 3.2.1 and pnpm 11 ([#4]).

## [2.1.1] - 2026-05-25

### Fixed

- Write tools surfaced failures as successful responses containing an error string, so
  agents treated failed writes as having succeeded ([#2]). All tools now raise real MCP
  errors carrying Joplin's own message.

### Changed

- Path expansion and platform detection moved to `functype-os`.

## [2.1.0] - 2026-02-22

Earlier releases predate this changelog; see the
[release history](https://github.com/jordanburke/joplin-mcp-server/releases) for details.

[unreleased]: https://github.com/jordanburke/joplin-mcp-server/compare/v2.7.0...HEAD
[2.7.0]: https://github.com/jordanburke/joplin-mcp-server/compare/v2.6.0...v2.7.0
[2.6.0]: https://github.com/jordanburke/joplin-mcp-server/compare/v2.5.0...v2.6.0
[2.5.0]: https://github.com/jordanburke/joplin-mcp-server/compare/v2.4.0...v2.5.0
[2.4.0]: https://github.com/jordanburke/joplin-mcp-server/compare/v2.3.3...v2.4.0
[2.3.3]: https://github.com/jordanburke/joplin-mcp-server/compare/v2.3.2...v2.3.3
[2.3.2]: https://github.com/jordanburke/joplin-mcp-server/compare/v2.3.1...v2.3.2
[2.3.1]: https://github.com/jordanburke/joplin-mcp-server/compare/v2.3.0...v2.3.1
[2.3.0]: https://github.com/jordanburke/joplin-mcp-server/compare/v2.2.2...v2.3.0
[2.2.2]: https://github.com/jordanburke/joplin-mcp-server/compare/v2.2.1...v2.2.2
[2.2.1]: https://github.com/jordanburke/joplin-mcp-server/compare/v2.2.0...v2.2.1
[2.2.0]: https://github.com/jordanburke/joplin-mcp-server/compare/v2.1.1...v2.2.0
[2.1.1]: https://github.com/jordanburke/joplin-mcp-server/compare/v2.1.0...v2.1.1
[2.1.0]: https://github.com/jordanburke/joplin-mcp-server/releases/tag/v2.1.0
[#2]: https://github.com/jordanburke/joplin-mcp-server/issues/2
[#4]: https://github.com/jordanburke/joplin-mcp-server/pull/4
[#5]: https://github.com/jordanburke/joplin-mcp-server/pull/5
[#6]: https://github.com/jordanburke/joplin-mcp-server/pull/6
[#7]: https://github.com/jordanburke/joplin-mcp-server/pull/7
[#8]: https://github.com/jordanburke/joplin-mcp-server/pull/8
[#9]: https://github.com/jordanburke/joplin-mcp-server/issues/9
[#21]: https://github.com/jordanburke/joplin-mcp-server/pull/21
[#23]: https://github.com/jordanburke/joplin-mcp-server/pull/23
[#24]: https://github.com/jordanburke/joplin-mcp-server/pull/24
