# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

This is a TypeScript MCP (Model Context Protocol) server for Joplin note-taking application. It provides tools to interact with Joplin via its REST API, allowing users to search, read, create, edit, delete, and navigate notes and notebooks.

## Key Commands

- **Build**: `pnpm build` - Compiles TypeScript to dist/ (ESM)
- **Development**: `pnpm serve:dev:http` - Run in HTTP mode with hot reload
- **Type checking**: `pnpm typecheck` - Validate TypeScript types
- **Formatting**: `pnpm format` - Format code with oxfmt
- **Linting**: `pnpm lint` - Run Oxlint with auto-fix (`oxlint.config.ts`)
- **Testing**: `pnpm test` - Run all Vitest tests
- **Validation**: `pnpm validate` - Run format + lint + test + build
- **CI**: `pnpm run ci` - The same checks without fixing, as CI runs them (type `run`: `pnpm ci` is a clean install)
- **CLI Usage**: `npx joplin-mcp-server --help` - Get help

## Architecture

### Core Components

- **Main server** (`src/index.ts`): Entry point supporting stdio and HTTP transports
- **Server** (`src/server.ts`): one somamcp server with every tool registered (`createJoplinServer`), served over stdio (`startStdioServer`) or Streamable HTTP (`startHttpServer`: stateless, bearer token required unless `HTTP_ALLOW_UNAUTHENTICATED=true` (somamcp's `createHttpAccess`), public `/health`, localhost unless `--http-host`)
- **Manager** (`src/server-core.ts`): `JoplinServerManager` connects to Joplin (starting the sidecar if needed) and runs the tools
- **API Client** (`src/lib/joplin-api-client.ts`): functype `Http` client for the Joplin REST API with pagination; failures are a `JoplinRequestError` (read with `statusOf` / `joplinErrorOf` / `pathOf`)
- **Tools** (`src/lib/tools/`): 16 Joplin tools following consistent BaseTool pattern, plus `sync` in the manager
  - list-notebooks, search-notes, read-notebook, read-note, read-multinote
  - create-note, create-folder, edit-note, edit-folder, delete-note, delete-folder
  - list-tags, edit-note-tags (shared code in `tag-helpers.ts`)
  - list-note-attachments, download-attachment, attach-file (shared code in `attachment-helpers.ts`)
- **CLI** (`src/bin.ts`): CLI entry point for npx execution
- **Utilities**:
  - `src/lib/parse-args.ts`: Command-line argument and environment variable parsing
  - `src/lib/logger.ts`: Configurable logging with file output

### Tool Pattern

Each tool follows a consistent pattern:

- Extends from `BaseTool` class (`lib/tools/base-tool.ts`)
- Implements a `call()` method that takes typed parameters and returns formatted text
- Uses the JoplinAPIClient to make API requests
- Returns user-friendly formatted text responses
- Validates parameters using Zod schemas in the server registration
- Includes parameter validation with helpful error messages (e.g., `validateId()`)

### Build Configuration

- **Format**: ESM (`.js` files in dist/)
- **TypeScript**: Target ES2022, strict mode enabled
- **Builder**: tsdown with two entry points (index and bin)
- **Output**: `dist/` directory
- **Source maps**: Generated for debugging

### Environment Configuration

Environment variables (all optional with sensible defaults):

- `JOPLIN_HOST`: Joplin hostname/IP (default: 127.0.0.1)
- `JOPLIN_PORT`: Joplin port (default: 41184)
- `JOPLIN_TOKEN`: API token from Joplin Web Clipper (required)
- `LOG_LEVEL`: Logging verbosity (debug, info, warn, error)
- `MCP_HTTP_TOKEN`, `HTTP_ALLOWED_ORIGINS`, `HTTP_ALLOWED_HOSTS`, `HTTP_ALLOW_UNAUTHENTICATED`: who may call the HTTP server (see the README)

Can be set via `.env` file, shell environment, or command-line arguments.

### Testing Strategy

- **Framework**: Vitest
- **Configuration**: `vitest.config.ts`
- **Test Structure**:
  - Unit tests: `tests/unit/` - Test individual functions and classes
  - Integration tests: `tests/integration/` - Test API interactions
  - Manual tests: `tests/manual/` - Interactive testing of each tool (excluded from automated tests)
- **Setup**: `vitest.setup.ts` loads environment variables
- **Coverage**: V8 provider with HTML and text reporting

### Logging

- Diagnostics go to stderr; stdout carries only the MCP stream
- Nothing is written to disk: tool inputs and outputs are the user's notes

### Development Workflow

1. Make changes to TypeScript files in `src/`
2. Run `pnpm validate` to check everything (format + lint + test + build)
3. Test HTTP mode: `pnpm serve:dev:http`
4. Test with MCP Inspector at `http://localhost:3000/mcp`, sending `Authorization: Bearer <token>` (the server prints a token at startup unless `MCP_HTTP_TOKEN` is set)
5. Link for local testing: `npm link && npx joplin-mcp-server --help`

### Code Style

oxfmt formats in the shared `ts-builds/oxfmt` style:

- No semicolons
- Trailing commas
- Double quotes
- 120 character line width
- 2 space indentation
