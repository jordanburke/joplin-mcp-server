import { afterEach, describe, expect, it, vi } from "vitest"

type Config = { readonly authenticate?: (request: Request | undefined) => Promise<unknown> }

const { createServer, start } = vi.hoisted(() => {
  const start = vi.fn((_options: unknown) => Promise.resolve())
  return { start, createServer: vi.fn((_config: unknown) => ({ addTool: () => undefined, start })) }
})
vi.mock("somamcp/node", async (original) => ({
  ...(await original<typeof import("somamcp/node")>()),
  createServer,
}))
vi.stubGlobal("__VERSION__", "9.9.9")

const { startHttpServer, startStdioServer } = await import("../../src/server.js")
const manager = {} as Parameters<typeof startHttpServer>[0]
const config = () => createServer.mock.calls[0]?.[0] as Config
const request = (headers: Record<string, string>) =>
  new Request("http://localhost:3000/mcp", { method: "POST", headers })

describe("who may call the server", () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.clearAllMocks()
  })

  it("requires the token over HTTP and sends no CORS headers", async () => {
    vi.stubEnv("MCP_HTTP_TOKEN", "secret")
    await startHttpServer(manager)
    expect(start.mock.calls[0]?.[0]).toMatchObject({ httpStream: { cors: false, host: "localhost" } })
    await expect(config().authenticate?.(request({}))).rejects.toMatchObject({ status: 401 })
    await expect(config().authenticate?.(request({ authorization: "Bearer secret" }))).resolves.toBeDefined()
  })

  it("adds no check on stdio", async () => {
    await startStdioServer(manager)
    expect(config().authenticate).toBeUndefined()
  })
})
