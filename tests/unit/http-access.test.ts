import { describe, expect, it } from "vitest"

import {
  authenticateWith,
  corsFor,
  describeHttpAccess,
  readHttpAccess,
  refuseRequest,
} from "../../src/lib/http-access.js"

const generate = () => "generated"

function status(env: NodeJS.ProcessEnv, headers: Record<string, string>, path = "/mcp"): number {
  const request = new Request(`http://127.0.0.1:3000${path}`, { method: "POST", headers })
  return refuseRequest(request, readHttpAccess(env, generate)).fold(
    () => 200,
    (refusal) => refusal.status,
  )
}

describe("HTTP access with a token (the default)", () => {
  it.each([
    ["nothing set", {}],
    ["a blank token", { MCP_HTTP_TOKEN: "" }],
    ["a mistyped opt-out", { HTTP_ALLOW_UNAUTHENTICATED: "1" }],
  ])("requires the generated token with %s", (_label, env: NodeJS.ProcessEnv) => {
    expect(status(env, { host: "localhost:3000" })).toBe(401)
    expect(status(env, { host: "localhost:3000", authorization: "Bearer " })).not.toBe(200)
    expect(status(env, { host: "localhost:3000", authorization: "Bearer generated" })).toBe(200)
  })

  it("accepts only MCP_HTTP_TOKEN when it is set", () => {
    const env = { MCP_HTTP_TOKEN: "secret" }
    expect(status(env, { host: "localhost", authorization: "Bearer secret" })).toBe(200)
    expect(status(env, { host: "localhost", authorization: "Bearer generated" })).toBe(403)
    expect(status(env, { host: "localhost", authorization: "Basic secret" })).toBe(401)
  })

  it("accepts any Host until HTTP_ALLOWED_HOSTS is set", () => {
    const authorization = "Bearer secret"
    expect(status({ MCP_HTTP_TOKEN: "secret" }, { host: "nas.lan:3000", authorization })).toBe(200)
    const env = { MCP_HTTP_TOKEN: "secret", HTTP_ALLOWED_HOSTS: "nas.lan, MCP.example.com:443" }
    expect(status(env, { host: "nas.lan:3000", authorization })).toBe(200)
    expect(status(env, { host: "mcp.example.com", authorization })).toBe(200)
    expect(status(env, { host: "localhost:3000", authorization })).toBe(200)
    expect(status(env, { host: "attacker.example", authorization })).toBe(403)
  })
})

describe("HTTP access with HTTP_ALLOW_UNAUTHENTICATED=true", () => {
  const open = { HTTP_ALLOW_UNAUTHENTICATED: "true" }

  it.each(["localhost:3000", "127.0.0.1:3000", "[::1]:3000"])("accepts a local client on %s", (host) => {
    expect(status(open, { host })).toBe(200)
  })

  it.each(["attacker.example", "attacker.example:3000", "localhost.attacker.example", "127.0.0.1.nip.example", ""])(
    "refuses Host %j",
    (host) => {
      expect(status(open, { host })).toBe(403)
    },
  )

  it("accepts a Host listed in HTTP_ALLOWED_HOSTS", () => {
    expect(status({ ...open, HTTP_ALLOWED_HOSTS: "mcp-server" }, { host: "mcp-server:3000" })).toBe(200)
  })

  it.each(["https://attacker.example", "http://localhost:8080", "null"])("refuses a page from %s", (origin) => {
    expect(status(open, { host: "localhost:3000", origin })).toBe(403)
  })

  it("accepts a page only from a listed origin", () => {
    const env = { ...open, HTTP_ALLOWED_ORIGINS: "http://localhost:6274/" }
    expect(status(env, { host: "localhost:3000", origin: "http://localhost:6274" })).toBe(200)
    expect(status(env, { host: "localhost:3000", origin: "http://localhost:6275" })).toBe(403)
  })

  it.each(["/health/detail", "/%68ealth/detail", "/health%2Fdetail", "/mcp/", "/%6dcp"])("keeps %s closed", (path) => {
    expect(status(open, { host: "localhost:3000" }, path)).toBe(401)
  })
})

describe("allow-list entries that can't be read", () => {
  it("reports a host given as a URL instead of allowing it", () => {
    const access = readHttpAccess({ HTTP_ALLOWED_HOSTS: "https://mcp.example.com, nas.lan" }, generate)
    expect(access.allowedHosts).toEqual(["nas.lan"])
    expect(access.ignored).toEqual(["HTTP_ALLOWED_HOSTS: https://mcp.example.com"])
  })

  it("drops wildcards and entries that aren't origins", () => {
    const env = { HTTP_ALLOWED_ORIGINS: "*, null, example.com, https://app.example.com/path" }
    const access = readHttpAccess(env, generate)
    expect(access.allowedOrigins).toEqual(["https://app.example.com"])
    expect(access.ignored).toHaveLength(3)
  })
})

describe("startup", () => {
  const messages = (env: NodeJS.ProcessEnv, host = "127.0.0.1") =>
    describeHttpAccess(readHttpAccess(env, generate), host, "including deleting", env).join("\n")

  it("prints a generated token, but never one the operator set", () => {
    expect(messages({ MCP_HTTP_TOKEN: " " })).toContain("generated")
    expect(messages({ MCP_HTTP_TOKEN: "secret" })).not.toContain("secret")
  })

  it("warns when the token is off, and again when other machines can reach the port", () => {
    const open = { HTTP_ALLOW_UNAUTHENTICATED: "true" }
    expect(messages(open)).toContain("can use every tool, including deleting")
    expect(messages(open)).not.toContain("listens on")
    expect(messages(open, "0.0.0.0")).toContain("listens on 0.0.0.0")
  })

  it("sends CORS headers only for listed origins", () => {
    expect(corsFor(readHttpAccess({}, generate))).toBe(false)
    const env = { HTTP_ALLOWED_ORIGINS: "https://app.example.com" }
    expect(corsFor(readHttpAccess(env, generate))).toEqual({ origin: ["https://app.example.com"] })
  })

  it("refuses when there is no request to check", async () => {
    await expect(authenticateWith(readHttpAccess({}, generate))(undefined)).rejects.toMatchObject({ status: 401 })
  })
})
