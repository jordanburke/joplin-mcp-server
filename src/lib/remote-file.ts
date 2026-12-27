import { lookup } from "node:dns"
import type { IncomingMessage } from "node:http"
import { get as httpGet } from "node:http"
import { get as httpsGet } from "node:https"
import type { LookupFunction } from "node:net"
import { BlockList, isIP } from "node:net"

import { readCapped } from "./read-capped.js"
import { ToolError } from "./tools/base-tool.js"

const MAX_REDIRECTS = 3
const FETCH_TIMEOUT_MS = 60_000

const ipv4Blocked = new BlockList()
const IPV4_BLOCKED = [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 3],
] as const
IPV4_BLOCKED.forEach(([network, prefix]) => ipv4Blocked.addSubnet(network, prefix, "ipv4"))

// Public IPv6 is 2000::/3. Everything outside it is refused, which covers loopback, private, link-local,
// NAT64 and every spelling of an IPv4-mapped address.
const ipv6Global = new BlockList()
ipv6Global.addSubnet("2000::", 3, "ipv6")

// Inside 2000::/3, but these embed an IPv4 address (Teredo, 6to4) or are never routed (documentation).
const ipv6Blocked = new BlockList()
ipv6Blocked.addSubnet("2001::", 23, "ipv6")
ipv6Blocked.addSubnet("2001:db8::", 32, "ipv6")
ipv6Blocked.addSubnet("2002::", 16, "ipv6")

/** True for addresses a public URL must never reach: loopback, private, link-local, and the like. */
const isPrivateAddress = (address: string): boolean => {
  const family = isIP(address)
  if (family === 4) return ipv4Blocked.check(address, "ipv4")
  if (family === 6) return !ipv6Global.check(address, "ipv6") || ipv6Blocked.check(address, "ipv6")
  return true
}

type AddressCheck = (address: string) => boolean

const refusal = (): ToolError =>
  new ToolError("That URL points to a private or local address, which this server refuses to fetch. Use a public URL.")

/** A DNS lookup that fails on a refused address. The socket connects to exactly what this returns. */
const checkedLookup =
  (isRefused: AddressCheck): LookupFunction =>
  (hostname, options, callback) => {
    lookup(hostname, { ...options, all: true }, (error, addresses) => {
      if (error) return callback(new ToolError(`Could not resolve the host "${hostname}".`), "")
      const first = addresses[0]
      if (!first) return callback(new ToolError(`Could not resolve the host "${hostname}".`), "")
      if (addresses.some((a) => isRefused(a.address))) return callback(refusal(), "")
      return options.all ? callback(null, addresses) : callback(null, first.address, first.family)
    })
  }

const parseUrl = (raw: string): URL => {
  if (!URL.canParse(raw)) throw new ToolError(`"${raw}" is not a valid URL.`)
  const url = new URL(raw)
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new ToolError("Only http and https URLs are accepted.")
  }
  return url
}

const request = async (url: URL, isRefused: AddressCheck, signal: AbortSignal): Promise<IncomingMessage> => {
  // Node skips the lookup for a literal address, so check those here.
  const host = url.hostname.replace(/^\[|\]$/g, "")
  if (isIP(host) !== 0 && isRefused(host)) throw refusal()
  const get = url.protocol === "https:" ? httpsGet : httpGet
  return new Promise((resolve, reject) => {
    // agent: false opens a new socket each time, so no pooled connection or proxy skips the lookup.
    get(url, { agent: false, lookup: checkedLookup(isRefused), signal }, resolve).on("error", reject)
  })
}

const nameFromUrl = (url: URL): string | undefined => {
  const last = url.pathname.split("/").pop() ?? ""
  try {
    return decodeURIComponent(last) || undefined
  } catch {
    return last
  }
}

type RemoteFile = { data: Uint8Array; mime: string | undefined; name: string | undefined }

/** Download a public URL. Every redirect is checked again, so a public host cannot bounce to a private one. */
const fetchRemoteFile = async (
  rawUrl: string,
  maxBytes: number,
  isRefused: AddressCheck = isPrivateAddress,
): Promise<RemoteFile> => {
  const signal = AbortSignal.timeout(FETCH_TIMEOUT_MS)
  const tooLarge = `The file is over the ${Math.floor(maxBytes / (1024 * 1024))} MB limit.`

  const follow = async (url: URL, redirectsLeft: number): Promise<RemoteFile> => {
    const response = await request(url, isRefused, signal)
    const status = response.statusCode ?? 0
    const { location } = response.headers
    if (status >= 300 && status < 400 && location) {
      response.destroy()
      if (redirectsLeft === 0) throw new ToolError(`Too many redirects (more than ${MAX_REDIRECTS}).`)
      if (!URL.canParse(location, url)) throw new ToolError("The URL redirects to an invalid address.")
      return follow(parseUrl(new URL(location, url).toString()), redirectsLeft - 1)
    }
    if (status < 200 || status >= 300) {
      response.destroy()
      throw new ToolError(`The URL answered with status ${status}.`)
    }
    if (Number(response.headers["content-length"] ?? "0") > maxBytes) {
      response.destroy()
      throw new ToolError(tooLarge)
    }
    const data = await readCapped(response, maxBytes)
    if (!data) throw new ToolError(tooLarge)
    return { data, mime: response.headers["content-type"]?.split(";")[0]?.trim().toLowerCase(), name: nameFromUrl(url) }
  }
  return follow(parseUrl(rawUrl), MAX_REDIRECTS)
}

export { fetchRemoteFile, isPrivateAddress }
