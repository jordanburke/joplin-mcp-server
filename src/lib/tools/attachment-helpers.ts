import { execFile } from "node:child_process"
import { lookup } from "node:dns/promises"
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises"
import { isIP } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { promisify } from "node:util"

import type JoplinAPIClient from "../joplin-api-client.js"
import { ToolError } from "./base-tool.js"

const execFileAsync = promisify(execFile)

type JoplinResource = {
  id: string
  title?: string
  mime?: string
  filename?: string
  file_extension?: string
  size?: number
}

/** Largest file this server moves in either direction. */
const MAX_FILE_BYTES = 25 * 1024 * 1024
const MAX_REDIRECTS = 3
const FETCH_TIMEOUT_MS = 60_000

const RESOURCE_FIELDS = "id,title,mime,filename,file_extension,size"

const MIME_BY_EXTENSION: Record<string, string> = {
  pdf: "application/pdf",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  svg: "image/svg+xml",
  txt: "text/plain",
  md: "text/markdown",
  csv: "text/csv",
  json: "application/json",
  html: "text/html",
  zip: "application/zip",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
}

const mimeFromFilename = (filename: string): string | undefined => {
  const dot = filename.lastIndexOf(".")
  return dot < 0 ? undefined : MIME_BY_EXTENSION[filename.slice(dot + 1).toLowerCase()]
}

const IMAGE_MIMES = new Set(["image/png", "image/jpeg", "image/gif", "image/webp"])
const isReturnableImage = (mime: string): boolean => IMAGE_MIMES.has(mime)

const isTextMime = (mime: string): boolean =>
  mime.startsWith("text/") ||
  ["application/json", "application/xml", "application/x-yaml", "image/svg+xml"].includes(mime)

const formatSize = (bytes: number | undefined): string => {
  if (bytes === undefined) return "unknown size"
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

const validateResourceId = (id: string | undefined): string | null =>
  id && /^[a-f0-9]{32}$/i.test(id)
    ? null
    : `"${id ?? ""}" does not look like an attachment ID. Attachment IDs are 32 hex characters, like the one in a note's link (:/92b33716502a4b34acba715cc6101617). Use list_note_attachments with a note ID to find them.`

const getNoteResources = async (apiClient: JoplinAPIClient, noteId: string): Promise<JoplinResource[]> => {
  const result = await apiClient.getAllItems<JoplinResource>(`/notes/${noteId}/resources`, {
    query: { fields: RESOURCE_FIELDS },
  })
  return result.fold(
    (error) => {
      throw error
    },
    (items) => items,
  )
}

const getResource = async (apiClient: JoplinAPIClient, resourceId: string): Promise<JoplinResource> => {
  const result = await apiClient.get<JoplinResource>(`/resources/${resourceId}`, {
    query: { fields: RESOURCE_FIELDS },
  })
  return result.fold(
    (error) => {
      throw error
    },
    (resource) => resource,
  )
}

/** True for addresses a public URL must never resolve to: loopback, private, link-local, and the like. */
const isPrivateAddress = (address: string): boolean => {
  const family = isIP(address)
  if (family === 4) {
    const [a = 0, b = 0] = address.split(".").map(Number)
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 198 && (b === 18 || b === 19)) ||
      a >= 224
    )
  }
  if (family === 6) {
    const lower = address.toLowerCase()
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(lower)
    if (mapped?.[1]) return isPrivateAddress(mapped[1])
    return lower === "::" || lower === "::1" || /^f[cd]/.test(lower) || /^fe[89ab]/.test(lower)
  }
  return true
}

const assertPublicUrl = async (raw: string): Promise<URL> => {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    throw new ToolError(`"${raw}" is not a valid URL.`)
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new ToolError("Only http and https URLs are accepted.")
  }
  const host = url.hostname.replace(/^\[|\]$/g, "")
  const addresses = isIP(host) ? [{ address: host }] : await lookup(host, { all: true }).catch(() => [])
  if (addresses.length === 0) throw new ToolError(`Could not resolve the host "${host}".`)
  if (addresses.some((a) => isPrivateAddress(a.address))) {
    throw new ToolError(
      "That URL points to a private or local address, which this server refuses to fetch. Use a public URL.",
    )
  }
  return url
}

/** Download a public URL. Each redirect is checked again, so a public host cannot bounce to a private one. */
const fetchRemoteFile = async (
  rawUrl: string,
  fetchImpl: typeof globalThis.fetch = globalThis.fetch,
): Promise<{ data: Uint8Array; mime: string | undefined; name: string | undefined }> => {
  let current = rawUrl
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const url = await assertPublicUrl(current)
    const response = await fetchImpl(url, { redirect: "manual", signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) })
    const location = response.headers.get("location")
    if (response.status >= 300 && response.status < 400 && location) {
      current = new URL(location, url).toString()
      continue
    }
    if (!response.ok) throw new ToolError(`The URL answered with status ${response.status}.`)
    const declared = Number(response.headers.get("content-length") ?? "0")
    if (declared > MAX_FILE_BYTES) throw new ToolError(`The file is over the ${formatSize(MAX_FILE_BYTES)} limit.`)
    const data = new Uint8Array(await response.arrayBuffer())
    if (data.byteLength > MAX_FILE_BYTES)
      throw new ToolError(`The file is over the ${formatSize(MAX_FILE_BYTES)} limit.`)
    const mime = response.headers.get("content-type")?.split(";")[0]?.trim() || undefined
    const name = decodeURIComponent(url.pathname.split("/").pop() ?? "") || undefined
    return { data, mime, name }
  }
  throw new ToolError(`Too many redirects (more than ${MAX_REDIRECTS}).`)
}

type PdfContent = { text: string; pages: Uint8Array[]; note?: string }

const MAX_TEXT_CHARS = 50_000
const MAX_PAGE_IMAGES = 3

/**
 * Read a PDF with poppler: the text layer with pdftotext and, when there is almost none (a scan),
 * the first pages as PNG with pdftoppm. When poppler is not installed the result says so.
 */
const extractPdf = async (data: Uint8Array): Promise<PdfContent> => {
  const dir = await mkdtemp(join(tmpdir(), "joplin-pdf-"))
  try {
    const file = join(dir, "in.pdf")
    await writeFile(file, data)
    let text = ""
    try {
      const { stdout } = await execFileAsync("pdftotext", ["-layout", file, "-"], { maxBuffer: 64 * 1024 * 1024 })
      text = stdout.trim()
    } catch (error: unknown) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") {
        return { text: "", pages: [], note: "pdftotext is not installed on the server (package poppler-utils)." }
      }
      return { text: "", pages: [], note: "The PDF could not be read as text." }
    }
    const truncated = text.length > MAX_TEXT_CHARS
    const shown = truncated ? text.slice(0, MAX_TEXT_CHARS) : text
    if (text.replace(/\s/g, "").length >= 50) {
      return { text: shown, pages: [], ...(truncated ? { note: `Text cut at ${MAX_TEXT_CHARS} characters.` } : {}) }
    }
    try {
      await execFileAsync("pdftoppm", [
        "-png",
        "-r",
        "100",
        "-f",
        "1",
        "-l",
        String(MAX_PAGE_IMAGES),
        file,
        join(dir, "page"),
      ])
      const names = (await readdir(dir)).filter((n) => n.startsWith("page") && n.endsWith(".png")).sort()
      const pages = await Promise.all(names.map((n) => readFile(join(dir, n)).then((b) => new Uint8Array(b))))
      return {
        text: shown,
        pages,
        note: "The PDF has almost no text layer, so the first pages are attached as images.",
      }
    } catch {
      return { text: shown, pages: [], note: "The PDF has almost no text layer and its pages could not be rendered." }
    }
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

/** A file name safe to store: no path parts, no control characters. */
const cleanFilename = (name: string): string => {
  const base = (name.split(/[\\/]/).pop() ?? "").replace(/[\u0000-\u001f]/g, "").trim()
  return base.length > 0 ? base : "attachment"
}

export {
  assertPublicUrl,
  cleanFilename,
  extractPdf,
  fetchRemoteFile,
  formatSize,
  getNoteResources,
  getResource,
  isPrivateAddress,
  isReturnableImage,
  isTextMime,
  MAX_FILE_BYTES,
  mimeFromFilename,
  validateResourceId,
}
export type { JoplinResource, PdfContent }
