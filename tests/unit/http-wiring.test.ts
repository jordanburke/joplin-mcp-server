import type * as SomaNode from "somamcp/node"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const { started } = vi.hoisted(() => ({ started: vi.fn() }))
// The real somamcp server, except that start() records its options instead of opening a port.
vi.mock("somamcp/node", async (original) => {
  const soma = await original<typeof SomaNode>()
  return {
    ...soma,
    createServer: (config: Parameters<typeof soma.createServer>[0]) => {
      const server = soma.createServer(config)
      server.start = (options) => {
        started(server, options)
        return Promise.resolve()
      }
      return server
    },
  }
})
vi.stubGlobal("__VERSION__", "9.9.9")

const { startHttpServer, startStdioServer } = await import("../../src/server.js")
const manager = {} as Parameters<typeof startHttpServer>[0]

/** Ask the server that was just started for its tools. */
const listTools = (headers: Record<string, string> = {}): Promise<Response> => {
  const server = started.mock.calls[0]?.[0] as SomaNode.SomaServerInstance
  return Promise.resolve(
    server.fetch(
      new Request("http://localhost:3000/mcp", {
        method: "POST",
        headers: {
          host: "localhost:3000",
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
          ...headers,
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }),
      }),
    ),
  )
}

describe("who may call the server", () => {
  beforeEach(() => {
    vi.spyOn(process.stderr, "write").mockReturnValue(true)
    vi.stubEnv("MCP_HTTP_TOKEN", "")
    vi.stubEnv("HTTP_ALLOW_UNAUTHENTICATED", "")
    vi.stubEnv("HTTP_ALLOWED_HOSTS", "")
    vi.stubEnv("HTTP_ALLOWED_ORIGINS", "")
  })
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
    started.mockClear()
  })

  it("lists the tools over HTTP only with the token", async () => {
    vi.stubEnv("MCP_HTTP_TOKEN", "a-long-enough-secret")
    await startHttpServer(manager)
    expect((await listTools()).status).toBe(401)
    expect((await listTools({ authorization: "Bearer wrong" })).status).toBe(403)
    const allowed = await listTools({ authorization: "Bearer a-long-enough-secret" })
    expect(allowed.status).toBe(200)
    expect(await allowed.text()).toContain("list_notebooks")
  })

  it("requires a generated token, and prints it, when none is set", async () => {
    await startHttpServer(manager)
    expect((await listTools()).status).toBe(401)
    const printed = vi
      .mocked(process.stderr.write)
      .mock.calls.map(([line]) => String(line))
      .join("")
    const token = /new at every start: (\S+)/.exec(printed)?.[1] ?? ""
    expect(token.length).toBeGreaterThan(30)
    expect((await listTools({ authorization: `Bearer ${token}` })).status).toBe(200)
  })

  it("refuses a foreign host when the token is off", async () => {
    vi.stubEnv("HTTP_ALLOW_UNAUTHENTICATED", "true")
    await startHttpServer(manager)
    expect((await listTools()).status).toBe(200)
    expect((await listTools({ host: "attacker.example" })).status).toBe(403)
  })

  it("listens on localhost and lets no website in by default", async () => {
    await startHttpServer(manager)
    expect(started.mock.calls[0]?.[1]).toMatchObject({
      httpStream: { cors: false, endpoint: "/mcp", host: "localhost" },
    })
  })

  it("adds no check on stdio", async () => {
    await startStdioServer(manager)
    expect((await listTools()).status).toBe(200)
  })
})
