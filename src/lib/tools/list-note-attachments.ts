import { statusOf } from "../joplin-api-client.js"
import { firstNonEmpty, formatSize, getNoteResources } from "./attachment-helpers.js"
import BaseTool, { ToolError } from "./base-tool.js"

class ListNoteAttachments extends BaseTool {
  async call(noteId: string): Promise<string> {
    const idError = this.validateId(noteId, "note")
    if (idError) return idError

    try {
      const resources = await getNoteResources(this.apiClient, noteId)
      if (resources.length === 0) return `Note ${noteId} has no attachments.`
      const lines = resources.map((r) => {
        const name = firstNonEmpty(r.filename, r.title) ?? "(no name)"
        return `- ${name} | ${r.mime ?? "unknown type"} | ${formatSize(r.size)} | attachment_id: ${r.id}`
      })
      return [
        `Note ${noteId} has ${resources.length} attachment(s):`,
        ...lines,
        "",
        "Use download_attachment to read one.",
      ].join("\n")
    } catch (error: unknown) {
      if (statusOf(error) === 404) {
        throw new ToolError(`Note with ID "${noteId}" not found. Use search_notes to find notes and their IDs.`)
      }
      const message = error instanceof Error ? error.message : "Unknown error"
      throw new ToolError(`Failed to list attachments: ${message}`)
    }
  }
}

export default ListNoteAttachments
