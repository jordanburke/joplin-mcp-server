import { statusOf } from "../joplin-api-client.js"
import {
  extractPdf,
  firstNonEmpty,
  formatSize,
  getResource,
  isReturnableImage,
  isTextMime,
  MAX_FILE_BYTES,
  mimeFromFilename,
  validateResourceId,
} from "./attachment-helpers.js"
import BaseTool, { ToolError } from "./base-tool.js"

type AttachmentImage = { data: string; mimeType: string }
type AttachmentContent = { text: string; images: AttachmentImage[] }

const MAX_TEXT_CHARS = 50_000
const toBase64 = (bytes: Uint8Array): string => Buffer.from(bytes).toString("base64")

class DownloadAttachment extends BaseTool {
  /** The attachment as text plus any images, for the server to send back as MCP content parts. */
  async read(resourceId: string): Promise<AttachmentContent> {
    const idError = validateResourceId(resourceId)
    if (idError) throw new ToolError(idError)

    try {
      const resource = await getResource(this.apiClient, resourceId)
      const name = firstNonEmpty(resource.filename, resource.title) ?? resourceId
      const mime = (firstNonEmpty(resource.mime, mimeFromFilename(name)) ?? "application/octet-stream").toLowerCase()
      const header = `Attachment: ${name} (${mime}, ${formatSize(resource.size)})`

      if ((resource.size ?? 0) > MAX_FILE_BYTES) {
        return { text: `${header}\n\nToo large to download here (limit ${formatSize(MAX_FILE_BYTES)}).`, images: [] }
      }

      const file = await this.apiClient.getBinary(`/resources/${resourceId}/file`, MAX_FILE_BYTES)
      const { data } = file.fold(
        (error) => {
          throw error
        },
        (value) => value,
      )

      if (isReturnableImage(mime)) {
        return { text: header, images: [{ data: toBase64(data), mimeType: mime }] }
      }

      if (mime === "application/pdf") {
        const pdf = await extractPdf(data)
        const parts = [header]
        if (pdf.note) parts.push(pdf.note)
        if (pdf.text) parts.push("", pdf.text)
        return { text: parts.join("\n"), images: pdf.pages.map((p) => ({ data: toBase64(p), mimeType: "image/png" })) }
      }

      if (isTextMime(mime)) {
        const text = new TextDecoder("utf-8").decode(data)
        const shown =
          text.length > MAX_TEXT_CHARS
            ? `${text.slice(0, MAX_TEXT_CHARS)}\n[cut at ${MAX_TEXT_CHARS} characters]`
            : text
        return { text: `${header}\n\n${shown}`, images: [] }
      }

      return {
        text: `${header}\n\nThis file type cannot be shown as text or image. Only metadata is available.`,
        images: [],
      }
    } catch (error: unknown) {
      if (error instanceof ToolError) throw error
      if (statusOf(error) === 404) {
        throw new ToolError(
          `Attachment "${resourceId}" not found. Use list_note_attachments with a note ID to find attachment IDs.`,
        )
      }
      const message = error instanceof Error ? error.message : "Unknown error"
      throw new ToolError(`Failed to download attachment: ${message}`)
    }
  }

  async call(resourceId: string): Promise<string> {
    return (await this.read(resourceId)).text
  }
}

export default DownloadAttachment
export type { AttachmentContent, AttachmentImage }
