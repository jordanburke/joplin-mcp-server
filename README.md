# Joplin MCP Server

[![npm version](https://img.shields.io/npm/v/joplin-mcp-server)](https://www.npmjs.com/package/joplin-mcp-server)
[![CI](https://github.com/jordanburke/joplin-mcp-server/actions/workflows/ci.yml/badge.svg)](https://github.com/jordanburke/joplin-mcp-server/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![joplin-mcp-server MCP server](https://glama.ai/mcp/servers/jordanburke/joplin-mcp-server/badges/score.svg)](https://glama.ai/mcp/servers/jordanburke/joplin-mcp-server)

A self-contained MCP (Model Context Protocol) server for [Joplin](https://joplinapp.org/). Bundles the Joplin Terminal CLI as a dependency — no desktop app, no global installs, no external processes to manage. Coexists with Joplin Desktop via automatic port negotiation.

## Quick Start

```bash
npx joplin-mcp-server --token your_joplin_token
```

That's it. The server spawns its own Joplin Terminal instance (sidecar mode), syncs to your configured backend, and exposes your notes via MCP.

## Architecture

### Sidecar Mode (Default)

The server bundles `joplin` as an npm dependency and manages its own Joplin Terminal process. No Joplin desktop app needed — the sidecar handles everything: data storage, sync, and the REST API.

If Joplin Desktop is already running, the sidecar automatically finds a free port (scanning 41184-41193) and runs alongside it. Both instances stay in sync if configured with the same sync target.

```bash
# Basic usage — sidecar starts automatically
npx joplin-mcp-server --token your_token

# With cloud sync
npx joplin-mcp-server --token your_token \
  --sync-target joplin-cloud \
  --sync-username user@example.com --sync-password pass

# With filesystem sync (e.g. OneDrive folder)
npx joplin-mcp-server --token your_token \
  --sync-target filesystem \
  --sync-path /mnt/c/Users/you/OneDrive/Joplin
```

The Joplin CLI is resolved in this order: `JOPLIN_CLI` env var > `node_modules/.bin/joplin` (bundled) > global install > `npx` fallback.

Data is stored in `~/.config/joplin-mcp` by default (separate from any desktop Joplin install).

### External Mode

Connects to an existing Joplin instance instead of spawning a sidecar. Activated by setting `JOPLIN_HOST` or `JOPLIN_PORT`.

```bash
# Connect to Joplin desktop on another machine or Windows host
JOPLIN_HOST=192.168.0.40 JOPLIN_PORT=41184 npx joplin-mcp-server --token your_token
```

## Configuration

### Environment Variables

| Variable                       | Description                                                                                              | Default                |
| ------------------------------ | -------------------------------------------------------------------------------------------------------- | ---------------------- |
| `JOPLIN_TOKEN`                 | API token (required)                                                                                     | --                     |
| `JOPLIN_HOST`                  | Connect to existing Joplin at this host (skips sidecar)                                                  | --                     |
| `JOPLIN_PORT`                  | Connect to existing Joplin on this port (skips sidecar)                                                  | --                     |
| `JOPLIN_CLI`                   | Path to joplin CLI binary (overrides auto-detection)                                                     | --                     |
| `JOPLIN_PROFILE`               | Joplin data directory for sidecar mode                                                                   | `~/.config/joplin-mcp` |
| `JOPLIN_SYNC_TARGET`           | Sync target type                                                                                         | `none`                 |
| `JOPLIN_SYNC_PATH`             | Sync target URL/path                                                                                     | --                     |
| `JOPLIN_SYNC_USERNAME`         | Sync username/email                                                                                      | --                     |
| `JOPLIN_SYNC_PASSWORD`         | Sync password                                                                                            | --                     |
| `JOPLIN_SYNC_REGION`           | S3 region                                                                                                | `us-east-1`            |
| `JOPLIN_SYNC_ENDPOINT`         | S3 endpoint URL (for non-AWS providers)                                                                  | AWS S3                 |
| `JOPLIN_SYNC_FORCE_PATH_STYLE` | Use path-style S3 URLs (`true`/`false`)                                                                  | `false`                |
| `LOG_LEVEL`                    | Log level: debug, info, warn, error                                                                      | `info`                 |
| `JOPLIN_MCP_HTTP_HOST`         | HTTP interface to listen on (`--http-host` wins)                                                         | `localhost`            |
| `MCP_HTTP_TOKEN`               | Bearer token HTTP clients must send. Unset = a new one, printed at every start. Not the Joplin API token | -- (generated)         |
| `HTTP_ALLOWED_ORIGINS`         | Comma-separated web origins whose pages may call the HTTP server                                         | --                     |
| `HTTP_ALLOWED_HOSTS`           | Comma-separated host names the HTTP server answers to. Unset with a token = any                          | --                     |
| `HTTP_ALLOW_UNAUTHENTICATED`   | `true` turns the HTTP token off if `MCP_HTTP_TOKEN` is unset. Not recommended                            | `false`                |

### Command Line Options

```
OPTIONS:
  --env-file <file>          Load environment variables from file
  --token <token>            Joplin API token
  --transport <type>         Transport type: stdio (default) or http
  --http-port <port>         HTTP server port (default: 3000, only with --transport http)
  --http-host <host>         HTTP interface to listen on (default: localhost; the Docker image uses 0.0.0.0)
  --profile <dir>            Joplin data directory (default: ~/.config/joplin-mcp)
  --sync-target <type>       Sync target: none, filesystem, webdav, nextcloud,
                             joplin-cloud, joplin-server, s3, dropbox, onedrive
  --sync-path <url>          URL or path for sync target
  --sync-username <user>     Username/email for sync
  --sync-password <pass>     Password for sync
  --help, -h                 Show help message
```

### Path Expansion

The `--profile` option and the `--sync-path` of a `filesystem` sync target support `~` and environment variable expansion for cross-platform compatibility. Other targets take a URL or bucket name in `--sync-path`, so it is passed through untouched:

```bash
# Tilde expands to home directory (Linux, macOS, Windows)
--sync-path ~/OneDrive/Apps/Joplin

# Environment variables (both forms supported)
--sync-path ${HOME}/OneDrive/Apps/Joplin
--sync-path $HOME/OneDrive/Apps/Joplin

# Windows example using USERPROFILE
--sync-path ${USERPROFILE}/OneDrive/Apps/Joplin
```

This works in MCP client configs (`.mcp.json`, Claude Desktop) where shell expansion isn't available.

**WSL auto-detection:** On WSL, if a `~/` path is empty or missing, the server automatically checks the corresponding Windows path at `/mnt/c/Users/<user>/...`. This means `--sync-path ~/OneDrive/Apps/Joplin` just works on WSL without needing the full `/mnt/c/...` path.

### Sync Targets

| Target          | Required Options                                                                     |
| --------------- | ------------------------------------------------------------------------------------ |
| `none`          | (default, no sync)                                                                   |
| `filesystem`    | `--sync-path /path/to/dir`                                                           |
| `webdav`        | `--sync-path <url>` `--sync-username` `--sync-password`                              |
| `nextcloud`     | `--sync-path <url>` `--sync-username` `--sync-password`                              |
| `joplin-cloud`  | `--sync-username` `--sync-password`                                                  |
| `joplin-server` | `--sync-path <url>` `--sync-username` `--sync-password`                              |
| `s3`            | `--sync-path <bucket>` `--sync-username <access-key>` `--sync-password <secret-key>` |
| `dropbox`       | (OAuth flow)                                                                         |
| `onedrive`      | (OAuth flow)                                                                         |

#### S3-compatible providers

The `s3` target defaults to AWS (`https://s3.amazonaws.com/`, region `us-east-1`). Point it at any
S3-compatible provider with `--sync-region` and `--sync-endpoint`:

```bash
# Backblaze B2
joplin-mcp-server --token my_token \
  --sync-target s3 --sync-path my-bucket \
  --sync-region us-west-004 \
  --sync-endpoint https://s3.us-west-004.backblazeb2.com \
  --sync-username <access-key> --sync-password <secret-key>

# MinIO / self-hosted: path-style URLs are usually required
joplin-mcp-server --token my_token \
  --sync-target s3 --sync-path my-bucket \
  --sync-endpoint https://minio.example.com \
  --sync-force-path-style true \
  --sync-username <access-key> --sync-password <secret-key>
```

Cloudflare R2 and Wasabi work the same way — set `--sync-endpoint` to the provider's S3 endpoint.

## MCP Client Configuration

### Claude Code

The repository includes a `.mcp.json` that works with Claude Code's env var expansion:

```json
{
  "mcpServers": {
    "joplin": {
      "command": "node",
      "args": ["dist/bin.js"],
      "env": {
        "JOPLIN_TOKEN": "${JOPLIN_TOKEN}"
      }
    }
  }
}
```

Set `JOPLIN_TOKEN` in your shell (add to `~/.bashrc` or `~/.zshrc`):

```bash
export JOPLIN_TOKEN="your_actual_token_here"
```

### Claude Desktop bundle

Each [release](https://github.com/jordanburke/joplin-mcp-server/releases) after 2.5.0 carries a
Claude Desktop bundle for Windows (x64), macOS (Apple Silicon) and Linux (x64), such as
`joplin-mcp-server-<version>-win32-x64.mcpb`. Download the one for your computer and open it. Claude
Desktop installs it and asks for your sync folder and a profile folder. A bundle runs only on the
system it's named for, because it includes compiled modules.

To build one yourself, run `pnpm build:mcpb` on the system that will run it.

### Claude Desktop

Claude Desktop does **not** support `${VAR}` expansion. Provide values directly:

```json
{
  "mcpServers": {
    "joplin": {
      "command": "npx",
      "args": ["joplin-mcp-server", "--token", "your_actual_token_here"]
    }
  }
}
```

### With Sync (Claude Desktop)

```json
{
  "mcpServers": {
    "joplin": {
      "command": "npx",
      "args": [
        "joplin-mcp-server",
        "--token",
        "your_token",
        "--sync-target",
        "filesystem",
        "--sync-path",
        "/path/to/sync/dir"
      ]
    }
  }
}
```

### External Mode

```json
{
  "mcpServers": {
    "joplin": {
      "command": "npx",
      "args": ["joplin-mcp-server"],
      "env": {
        "JOPLIN_TOKEN": "your_actual_token_here",
        "JOPLIN_HOST": "192.168.0.40",
        "JOPLIN_PORT": "41184"
      }
    }
  }
}
```

### Docker

```bash
docker build -t joplin-mcp .
docker run -e JOPLIN_TOKEN=your_token -e MCP_HTTP_TOKEN=your-secret-token -p 127.0.0.1:3000:3000 joplin-mcp
```

Connect to `http://localhost:3000/mcp` with the header `Authorization: Bearer your-secret-token`. To let other machines connect, publish the port as `-p 3000:3000`.

### HTTP access

HTTP mode requires a bearer token. stdio, the default, needs none.

- **Set a token:** `MCP_HTTP_TOKEN=$(openssl rand -hex 32)`. Without one, the server creates a new token at every start and prints it to stderr.
- **Send it:** `Authorization: Bearer <token>` on every request to `/mcp`. A request without it gets 401, and a wrong token gets 403. The server warns at startup if the token is under 16 characters. `/health` stays open for health checks.
- **Browser clients:** list each web origin in `HTTP_ALLOWED_ORIGINS`, such as `http://localhost:6274`. No website may call the server by default.
- **Turn the token off:** `HTTP_ALLOW_UNAUTHENTICATED=true`, with `MCP_HTTP_TOKEN` unset. A token that is set always counts. Anyone who can reach the port can then read, change and delete your notes. Requests must still name localhost or a host in `HTTP_ALLOWED_HOSTS`, which keeps websites out but not other machines.

## WSL Setup

Running in WSL? The sidecar architecture makes this straightforward — no Windows port forwarding needed. The server auto-detects WSL and handles path resolution between Linux and Windows filesystems.

### Filesystem Sync via OneDrive (Recommended)

Both your Windows Joplin desktop and the WSL sidecar sync to the same OneDrive folder. They see the same notes without needing to talk to each other directly.

```bash
# Uses ~/OneDrive — automatically resolves to /mnt/c/Users/YourName/OneDrive on WSL
npx joplin-mcp-server --token your_token \
  --sync-target filesystem \
  --sync-path ~/OneDrive/Apps/Joplin

# Or specify the Windows path explicitly
npx joplin-mcp-server --token your_token \
  --sync-target filesystem \
  --sync-path /mnt/c/Users/YourName/OneDrive/Apps/Joplin
```

In your Joplin desktop app, configure sync to the same OneDrive folder: **Tools > Options > Synchronisation > File system > /Users/YourName/OneDrive/Apps/Joplin**

> **Joplin Desktop coexistence:** If Desktop is running on port 41184, the sidecar automatically uses the next available port. A warning is logged at startup reminding you that both instances use separate databases and need the same sync target to stay in sync.

### Cloud Sync

Alternatively, both instances can sync to Joplin Cloud or any other cloud backend:

```bash
npx joplin-mcp-server --token your_token \
  --sync-target joplin-cloud \
  --sync-username user@example.com --sync-password pass
```

### External Mode (Port Forwarding)

If you prefer to connect directly to Windows Joplin instead of running a sidecar:

**On Windows (PowerShell as Administrator):**

```powershell
netsh interface portproxy add v4tov4 listenport=41184 listenaddress=0.0.0.0 connectport=41184 connectaddress=127.0.0.1
```

**In WSL:**

```bash
JOPLIN_HOST=192.168.0.40 JOPLIN_PORT=41184 npx joplin-mcp-server --token your_token
```

Find your Windows IP with `ipconfig` on Windows or `cat /etc/resolv.conf | grep nameserver` from WSL.

## Available Tools

| Tool                    | Description                                                                         |
| ----------------------- | ----------------------------------------------------------------------------------- |
| `list_notebooks`        | Retrieve the complete notebook hierarchy                                            |
| `search_notes`          | Search for notes by query string (first 100 matches; `limit` goes up to 1,000)      |
| `read_notebook`         | Read contents of a specific notebook (all notes)                                    |
| `read_note`             | Read full content of a specific note, with its tags                                 |
| `read_multinote`        | Read multiple notes at once                                                         |
| `create_note`           | Create a new note, optionally with tags                                             |
| `create_folder`         | Create a new notebook                                                               |
| `edit_note`             | Edit an existing note                                                               |
| `edit_folder`           | Edit an existing notebook                                                           |
| `delete_note`           | Delete a note (requires confirmation)                                               |
| `delete_folder`         | Delete a notebook (requires confirmation)                                           |
| `list_tags`             | List all tags                                                                       |
| `edit_note_tags`        | Add or remove tags on a note (missing tags are created)                             |
| `list_note_attachments` | List the files attached to a note                                                   |
| `download_attachment`   | Read an attachment: text, image, or PDF (text, or page images for scans)            |
| `attach_file`           | Attach a file from a public URL or small base64 data, linked at the end of the note |
| `sync`                  | Trigger sync (auto-syncs every 5 min by default)                                    |

PDF reading uses `pdftotext` and `pdftoppm` from poppler-utils, which the Docker image includes. Elsewhere,
install poppler to read PDFs; the other tools work without it.

## Development

```bash
pnpm install          # Install dependencies
pnpm build            # Build to dist/
pnpm test             # Run tests
pnpm validate         # Format + lint + typecheck + test + build
pnpm run ci           # validate's checks without fixing, as CI runs them (type `run`: `pnpm ci` is a clean install)
pnpm serve:dev        # Dev mode with hot reload (stdio)
pnpm serve:dev:http   # Dev mode with hot reload (HTTP)
pnpm inspect          # Build and open MCP Inspector
```

## License

MIT

---

Maintained by [Jordan Burke](https://github.com/jordanburke) · **Affiliated with <a href="https://sapientsai.com/"><img src="https://sapientsai.com/images/logo.svg" alt="SapientsAI logo" width="18" align="absmiddle"></a> <a href="https://sapientsai.com/">SapientsAI</a>**
