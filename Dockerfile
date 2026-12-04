# Builds the server from this checkout, so no prebuilt dist/ is needed.
# Installs the `joplin-mcp-server` command globally, next to the Joplin CLI used by the sidecar.
FROM node:22-alpine AS build
WORKDIR /src
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm build && mkdir -p /out && npm pack --pack-destination /out

FROM node:22-alpine
COPY --from=build /out/*.tgz /tmp/
# poppler-utils: pdftotext and pdftoppm, so download_attachment can read PDFs
RUN apk add --no-cache poppler-utils
RUN npm install -g joplin /tmp/*.tgz && rm -f /tmp/*.tgz

ENV JOPLIN_TOKEN=""
ENV JOPLIN_SYNC_TARGET=""
ENV JOPLIN_SYNC_PATH=""
ENV JOPLIN_SYNC_USERNAME=""
ENV JOPLIN_SYNC_PASSWORD=""
# Listen on every interface inside the container, as before. Set JOPLIN_MCP_HTTP_HOST to narrow it (e.g. ::1).
ENV JOPLIN_MCP_HTTP_HOST="0.0.0.0"

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/health || exit 1

ENTRYPOINT ["joplin-mcp-server", "--transport", "http"]
