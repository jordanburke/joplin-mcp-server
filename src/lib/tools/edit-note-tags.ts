import { List } from "functype"

import { statusOf } from "../joplin-api-client.js"
import BaseTool, { ToolError } from "./base-tool.js"
import {
  attachTag,
  cleanTagNames,
  detachTag,
  ensureTag,
  formatNoteTags,
  getNoteTags,
  listAllTags,
} from "./tag-helpers.js"

type EditNoteTagsOptions = {
  note_id: string
  add?: string[] | undefined
  remove?: string[] | undefined
}

class EditNoteTags extends BaseTool {
  async call(options: EditNoteTagsOptions): Promise<string> {
    const idError = this.validateId(options?.note_id, "note")
    if (idError) return idError

    const toAdd = cleanTagNames(options.add)
    const toRemove = cleanTagNames(options.remove)
    if (toAdd.length === 0 && toRemove.length === 0) {
      return 'Please provide at least one tag to add or remove. Example: edit_note_tags {"note_id": "abc...", "add": ["next"], "remove": ["inbox"]}'
    }

    try {
      // Joplin lists no tags for a missing note, so check it first: a wrong ID must not create tags.
      this.unwrap(await this.apiClient.get(`/notes/${options.note_id}`, { query: { fields: "id" } }))

      const known = await listAllTags(this.apiClient)
      const current = await getNoteTags(this.apiClient, options.note_id)
      const currentNames = current.map((t) => t.title.toLowerCase())

      const added = toAdd.filter((name) => !currentNames.includes(name))
      await List(added).mapAsync(async (name) => {
        const tag = await ensureTag(this.apiClient, name, known)
        await attachTag(this.apiClient, tag.id, options.note_id)
      })

      const removedTags = current.filter((t) => toRemove.includes(t.title.toLowerCase()))
      await List(removedTags).mapAsync((tag) => detachTag(this.apiClient, tag.id, options.note_id))
      const removed = removedTags.map((t) => t.title.toLowerCase())

      const lines = [`✅ Tags updated for note ${options.note_id}`]
      if (added.length > 0) lines.push(`   Added: ${added.join(", ")}`)
      if (removed.length > 0) lines.push(`   Removed: ${removed.join(", ")}`)
      if (added.length === 0 && removed.length === 0)
        lines.push("   Nothing to change: the note already had that state.")
      lines.push(`   Tags now: ${await formatNoteTags(this.apiClient, options.note_id)}`)
      return lines.join("\n")
    } catch (error: unknown) {
      if (error instanceof ToolError) throw error
      if (statusOf(error) === 404) {
        throw new ToolError(
          `Note with ID "${options.note_id}" not found. Use search_notes to find notes and their IDs.`,
        )
      }
      const message = error instanceof Error ? error.message : "Unknown error"
      throw new ToolError(`Failed to edit tags: ${message}`)
    }
  }
}

export default EditNoteTags
export type { EditNoteTagsOptions }
