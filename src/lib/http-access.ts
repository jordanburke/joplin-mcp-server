import crypto from "node:crypto"

import { Option } from "functype"

/** Who may call the HTTP transport. `token` is none only when the operator turned the token off. */
export type HttpAccess = {
  readonly token: Option<string>
  readonly allowedHosts: ReadonlyArray<string>
  readonly allowedOrigins: ReadonlyArray<string>
  /** List entries that could not be read, as `NAME: entry`, so startup can warn about them. */
  readonly ignored: ReadonlyArray<string>
}

export const MCP_ENDPOINT = "/mcp"

const LOOPBACK_HOSTS: ReadonlyArray<string> = ["localhost", "127.0.0.1", "[::1]"]

/** A blank value counts as unset, because Docker and copied `.env` files pass empty strings. */
function readEnv(name: string, env: NodeJS.ProcessEnv): Option<string> {
  return Option(env[name])
    .map((value) => value.trim())
    .filter((value) => value !== "")
}

/** Hostname of a `Host` header or an allow-list entry: lower case, no port, IPv6 in brackets. */
function hostname(host: string): Option<string> {
  const url = `http://${host}`
  return !host.includes("/") && URL.canParse(url) ? Option(new URL(url).hostname) : Option.none()
}

/** Whole origin, compared exactly. "*" and anything else that isn't an origin gives none. */
function webOrigin(value: string): Option<string> {
  return URL.canParse(value) ? Option(new URL(value).origin).filter((origin) => origin !== "null") : Option.none()
}

function readList(name: string, env: NodeJS.ProcessEnv): ReadonlyArray<string> {
  return readEnv(name, env)
    .getOrElse(() => "")
    .split(",")
    .map((item) => item.trim())
    .filter((item) => item !== "")
}

/** Read the HTTP access rules. A bearer token is required unless `HTTP_ALLOW_UNAUTHENTICATED=true`. */
export function readHttpAccess(env: NodeJS.ProcessEnv, generateToken: () => string): HttpAccess {
  const open = readEnv("HTTP_ALLOW_UNAUTHENTICATED", env).getOrElse(() => "false") === "true"
  const hosts = readList("HTTP_ALLOWED_HOSTS", env)
  const origins = readList("HTTP_ALLOWED_ORIGINS", env)
  return {
    token: open ? Option.none() : Option(readEnv("MCP_HTTP_TOKEN", env).getOrElse(generateToken)),
    allowedHosts: hosts.flatMap((host) => hostname(host).toArray()),
    allowedOrigins: origins.flatMap((origin) => webOrigin(origin).toArray()),
    ignored: [
      ...hosts.filter((host) => hostname(host).isNone()).map((host) => `HTTP_ALLOWED_HOSTS: ${host}`),
      ...origins.filter((origin) => webOrigin(origin).isNone()).map((origin) => `HTTP_ALLOWED_ORIGINS: ${origin}`),
    ],
  }
}

function sha256(value: string): Buffer {
  return crypto.createHash("sha256").update(value).digest()
}

function checkToken(request: Request, token: string): Option<Response> {
  const header = request.headers.get("authorization") ?? ""
  if (!header.startsWith("Bearer ")) return Option(new Response(null, { status: 401 }))
  return crypto.timingSafeEqual(sha256(header.slice(7)), sha256(token))
    ? Option.none()
    : Option(new Response(null, { status: 403 }))
}

function hostAllowed(request: Request, access: HttpAccess): boolean {
  // With a token, the Host check is opt-in: it would break LAN names and reverse proxies, and a
  // rebinding page can't send the token anyway.
  if (access.token.isSome() && access.allowedHosts.length === 0) return true
  return hostname(request.headers.get("host") ?? "")
    .filter((name) => LOOPBACK_HOSTS.includes(name) || access.allowedHosts.includes(name))
    .isSome()
}

function originAllowed(request: Request, access: HttpAccess): boolean {
  if (access.token.isSome()) return true
  const origin = request.headers.get("origin")
  // Only browsers send Origin. A page on another local port is a different origin, so loopback gets no pass.
  return origin === null || access.allowedOrigins.includes(origin)
}

/** The response that refuses this request, or none when it may proceed. */
export function refuseRequest(request: Request, access: HttpAccess): Option<Response> {
  if (!hostAllowed(request, access) || !originAllowed(request, access)) {
    return Option(new Response(null, { status: 403 }))
  }
  return access.token.fold<Option<Response>>(
    // Without a token, only the MCP endpoint opens. Name it, rather than the closed paths: the router decodes
    // a path before matching, so /%68ealth/detail reaches /health/detail.
    () =>
      new URL(request.url).pathname === MCP_ENDPOINT
        ? Option.none<Response>()
        : Option(new Response(null, { status: 401 })),
    (token) => checkToken(request, token),
  )
}

/** For somamcp's `authenticate`: resolves when the request may proceed, and rejects with the refusal otherwise. */
export function authenticateWith(access: HttpAccess): (request: Request | undefined) => Promise<{ readonly ok: true }> {
  return (request) =>
    Option(request)
      .fold<Option<Response>>(
        () => Option(new Response(null, { status: 401 })),
        (given) => refuseRequest(given, access),
      )
      .fold<Promise<{ readonly ok: true }>>(
        () => Promise.resolve({ ok: true }),
        // somamcp serves a rejected Response as is
        (refusal) => Promise.reject(refusal),
      )
}

/** The `cors` start option: only the listed origins. Never `true`, which lets any website call the tools. */
export function corsFor(access: HttpAccess) {
  return access.allowedOrigins.length > 0 ? { origin: access.allowedOrigins.slice() } : false
}

/** Startup messages: who may call the server, and what to fix. `risk` finishes "can use every tool". */
export function describeHttpAccess(
  access: HttpAccess,
  host: string,
  risk: string,
  env: NodeJS.ProcessEnv,
): ReadonlyArray<string> {
  const ignored = access.ignored.map((entry) => `[Auth] Warning: ignored an entry that could not be read. ${entry}`)
  return access.token.fold<ReadonlyArray<string>>(
    () => [
      ...ignored,
      "[Auth] Warning: HTTP_ALLOW_UNAUTHENTICATED=true, so no token is required.",
      `[Auth] Warning: anyone who can reach this port can use every tool, ${risk}.`,
      ...(["127.0.0.1", "localhost", "::1"].includes(host)
        ? []
        : [`[Auth] Warning: the server listens on ${host}, so other machines may be able to reach it.`]),
    ],
    (token) => [
      ...ignored,
      ...readEnv("MCP_HTTP_TOKEN", env).fold<ReadonlyArray<string>>(
        () => [
          `[Auth] Generated a token, new at every start: ${token}`,
          "[Auth] Set MCP_HTTP_TOKEN to keep one token across restarts.",
        ],
        () => [],
      ),
      "[Auth] Clients must send: Authorization: Bearer <token>",
    ],
  )
}

export const generateHttpToken = (): string => crypto.randomBytes(32).toString("hex")
