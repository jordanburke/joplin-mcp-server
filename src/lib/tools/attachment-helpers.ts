import { execFile } from "node:child_process"
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { promisify } from "node:util"

import type JoplinAPIClient from "../joplin-api-client.js"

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

const IMAGE_MIMES = ["image/png", "image/jpeg", "image/gif", "image/webp"]
const isReturnableImage = (mime: string): boolean => IMAGE_MIMES.includes(mime)

const isTextMime = (mime: string): boolean =>
  mime.startsWith("text/") ||
  ["application/json", "application/xml", "application/x-yaml", "image/svg+xml"].includes(mime)

/** The first value that is set and not blank. Joplin sends "" for a missing name or type. */
const firstNonEmpty = (...values: ReadonlyArray<string | undefined>): string | undefined =>
  values.find((value) => value !== undefined && value !== "")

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

type PdfContent = { text: string; pages: Uint8Array[]; note?: string }

const MAX_TEXT_CHARS = 50_000
const MAX_PAGE_IMAGES = 3
/** Longest side of a page image. A fixed size, so a PDF with a huge page cannot exhaust memory. */
const PAGE_IMAGE_PIXELS = 1400
/** Poppler can hang on a malformed file, so each run is killed after this long. */
const POPPLER_LIMITS = { timeout: 30_000, killSignal: "SIGKILL" } as const

/** The PDF's text layer, or why it could not be read. */
const readTextLayer = async (file: string): Promise<{ text: string } | { problem: string }> => {
  try {
    const { stdout } = await execFileAsync("pdftotext", ["-layout", file, "-"], {
      ...POPPLER_LIMITS,
      maxBuffer: 64 * 1024 * 1024,
    })
    return { text: stdout.trim() }
  } catch (error: unknown) {
    return (error as NodeJS.ErrnoException).code === "ENOENT"
      ? { problem: "pdftotext is not installed on the server (package poppler-utils)." }
      : { problem: "The PDF could not be read as text." }
  }
}

/**
 * Read a PDF with poppler: the text layer with pdftotext and, when there is almost none (a scan),
 * the first pages as PNG with pdftoppm. When poppler is not installed the result says so.
 */
const extractPdf = async (data: Uint8Array): Promise<PdfContent> => {
  const dir = await mkdtemp(join(tmpdir(), "joplin-pdf-"))
  try {
    const file = join(dir, "in.pdf")
    await writeFile(file, data)
    const layer = await readTextLayer(file)
    if ("problem" in layer) return { text: "", pages: [], note: layer.problem }
    const { text } = layer
    const truncated = text.length > MAX_TEXT_CHARS
    const shown = truncated ? text.slice(0, MAX_TEXT_CHARS) : text
    if (text.replace(/\s/g, "").length >= 50) {
      return { text: shown, pages: [], ...(truncated ? { note: `Text cut at ${MAX_TEXT_CHARS} characters.` } : {}) }
    }
    try {
      await execFileAsync(
        "pdftoppm",
        [
          "-png",
          "-scale-to",
          String(PAGE_IMAGE_PIXELS),
          "-f",
          "1",
          "-l",
          String(MAX_PAGE_IMAGES),
          file,
          join(dir, "page"),
        ],
        POPPLER_LIMITS,
      )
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
  const base = (name.split(/[\\/]/).pop() ?? "").replace(/\p{Cc}/gu, "").trim()
  return base.length > 0 ? base : "attachment"
}

export {
  cleanFilename,
  extractPdf,
  firstNonEmpty,
  formatSize,
  getNoteResources,
  getResource,
  isReturnableImage,
  isTextMime,
  MAX_FILE_BYTES,
  mimeFromFilename,
  validateResourceId,
}
export type { JoplinResource, PdfContent }
