import { createServer } from "node:http"
import type { RequestListener, Server } from "node:http"
import type { AddressInfo } from "node:net"

import { afterEach, describe, expect, it } from "vitest"

import { fetchRemoteFile } from "../../src/lib/remote-file.js"

const LIMIT = 1024 * 1024
const allowAll = () => false

describe("fetchRemoteFile", () => {
  let server: Server | undefined
  let hits = 0

  const listen = async (handler: RequestListener): Promise<number> => {
    hits = 0
    server = createServer((req, res) => {
      hits++
      handler(req, res)
    })
    await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve))
    return (server.address() as AddressInfo).port
  }

  afterEach(() => {
    server?.closeAllConnections()
    server?.close()
    server = undefined
  })

  it("downloads a file with its type and name", async () => {
    const port = await listen((_, res) => res.setHeader("content-type", "text/plain; charset=utf-8").end("hello"))
    const file = await fetchRemoteFile(`http://127.0.0.1:${port}/a%20b.txt`, LIMIT, allowAll)
    expect(new TextDecoder().decode(file.data)).toBe("hello")
    expect(file).toMatchObject({ mime: "text/plain", name: "a b.txt" })
  })

  it.each(["127.0.0.1", "[::ffff:127.0.0.1]", "localhost", "2130706433"])(
    "refuses %s without connecting",
    async (host) => {
      const port = await listen((_, res) => res.end("internal"))
      await expect(fetchRemoteFile(`http://${host}:${port}/`, LIMIT)).rejects.toThrow("private or local")
      expect(hits).toBe(0)
    },
  )

  it("connects through the checked lookup for a host name", async () => {
    const port = await listen((_, res) => res.end("ok"))
    const seen: string[] = []
    const file = await fetchRemoteFile(`http://localhost:${port}/`, LIMIT, (address) => {
      seen.push(address)
      return false
    })
    expect(new TextDecoder().decode(file.data)).toBe("ok")
    expect(seen).toContain("127.0.0.1")
  })

  it("checks the address again on a redirect", async () => {
    const port = await listen((_, res) => res.writeHead(302, { location: "http://10.0.0.1/" }).end())
    await expect(
      fetchRemoteFile(`http://127.0.0.1:${port}/`, LIMIT, (address) => address === "10.0.0.1"),
    ).rejects.toThrow("private or local")
  })

  it("refuses a redirect to another protocol, and too many redirects", async () => {
    const port = await listen((req, res) =>
      res.writeHead(302, { location: req.url === "/file" ? "file:///etc/hosts" : "/loop" }).end(),
    )
    await expect(fetchRemoteFile(`http://127.0.0.1:${port}/file`, LIMIT, allowAll)).rejects.toThrow("Only http")
    await expect(fetchRemoteFile(`http://127.0.0.1:${port}/loop`, LIMIT, allowAll)).rejects.toThrow("Too many")
  })

  it("stops an endless body with no declared size at the limit", async () => {
    const port = await listen((_, res) => {
      const timer = setInterval(() => res.write(Buffer.alloc(256 * 1024)), 1)
      res.on("close", () => clearInterval(timer))
    })
    await expect(fetchRemoteFile(`http://127.0.0.1:${port}/`, LIMIT, allowAll)).rejects.toThrow("over the 1 MB limit")
  })
})
