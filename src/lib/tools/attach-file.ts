import { statusOf } from "../joplin-api-client.js"
import { fetchRemoteFile } from "../remote-file.js"
import type { JoplinResource } from "./attachment-helpers.js"
import {
  cleanFilename,
  firstNonEmpty,
  formatSize,
  isReturnableImage,
  MAX_FILE_BYTES,
  mimeFromFilename,
} from "./attachment-helpers.js"
import type { JoplinNote } from "./base-tool.js"
import BaseTool, { ToolError } from "./base-tool.js"

type AttachFileOptions = {
  note_id: string
  filename?: string | undefined
  source_url?: string | undefined
  data_base64?: string | undefined
  mime_type?: string | undefined
}

class AttachFile extends BaseTool {
  async call(options: AttachFileOptions): Promise<string> {
    const idError = this.validateId(options?.note_id, "note")
    if (idError) return idError

    const { source_url, data_base64 } = options
    if (!source_url === !data_base64) {
      throw new ToolError(
        "Provide exactly one source: source_url (a public http/https link, best for anything but tiny files) or data_base64 (small files only).",
      )
    }

    try {
      const readNote = async (): Promise<JoplinNote> =>
        this.unwrap(
          await this.apiClient.get<JoplinNote>(`/notes/${options.note_id}`, { query: { fields: "id,title,body" } }),
        )

      // Fail on a wrong note ID before downloading or uploading anything.
      await readNote()

      const remote = source_url ? await fetchRemoteFile(source_url, MAX_FILE_BYTES) : undefined
      const data =
        remote?.data ?? new Uint8Array(Buffer.from((data_base64 ?? "").replace(/^data:[^,]*,/, ""), "base64"))
      if (data.byteLength === 0) throw new ToolError("The file is empty.")
      if (data.byteLength > MAX_FILE_BYTES)
        throw new ToolError(`The file is over the ${formatSize(MAX_FILE_BYTES)} limit.`)

      const filename = cleanFilename(options.filename ?? remote?.name ?? "")
      const mime =
        firstNonEmpty(options.mime_type, mimeFromFilename(filename), remote?.mime) ?? "application/octet-stream"

      const created = (
        await this.apiClient.postFile<JoplinResource>(
          "/resources",
          { title: filename, filename, mime },
          { data, filename, mime },
        )
      ).fold(
        (error) => {
          throw error
        },
        (value) => value,
      )
      if (!created?.id) throw new ToolError("Joplin did not return an ID for the new attachment.")

      const link = `${isReturnableImage(mime) ? "!" : ""}[${filename.replace(/[[\]]/g, "")}](:/${created.id})`
      // Read the note again: the transfer can take a minute, and the note may have been edited meanwhile.
      const note = await readNote()
      // Without the current text, writing the note back would erase it.
      const { body } = note
      if (typeof body !== "string") {
        throw new ToolError(
          `Uploaded "${filename}" (attachment_id: ${created.id}), but could not read the note's text to add the link. The note was not changed.`,
        )
      }
      const newBody = body.length === 0 ? link : `${body.replace(/\s+$/, "")}\n\n${link}`
      ;(await this.apiClient.put(`/notes/${options.note_id}`, { body: newBody })).fold(
        (error) => {
          throw error
        },
        () => undefined,
      )

      return [
        `✅ Attached "${filename}" (${mime}, ${formatSize(data.byteLength)}) to note "${note.title}"`,
        `   attachment_id: ${created.id}`,
        "   A link to it was added at the end of the note.",
      ].join("\n")
    } catch (error: unknown) {
      if (error instanceof ToolError) throw error
      if (statusOf(error) === 404) {
        throw new ToolError(
          `Note with ID "${options.note_id}" not found. Use search_notes to find notes and their IDs.`,
        )
      }
      const message = error instanceof Error ? error.message : "Unknown error"
      throw new ToolError(`Failed to attach file: ${message}`)
    }
  }
}

export default AttachFile
export type { AttachFileOptions }
