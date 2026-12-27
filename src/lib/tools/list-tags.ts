import BaseTool, { ToolError } from "./base-tool.js"
import { listAllTags } from "./tag-helpers.js"

class ListTags extends BaseTool {
  async call(): Promise<string> {
    try {
      const tags = await listAllTags(this.apiClient)
      if (tags.length === 0) return "No tags found in Joplin."
      const names = tags.map((t) => t.title).sort((a, b) => a.localeCompare(b))
      return [
        `# Tags (${names.length})`,
        "",
        ...names.map((n) => `- ${n}`),
        "",
        'To find notes with a tag: search_notes query="tag:name"',
        'To change the tags of a note: edit_note_tags note_id="..." add=["name"] remove=["name"]',
      ].join("\n")
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : "Unknown error"
      throw new ToolError(`Failed to list tags: ${message}`)
    }
  }
}

export default ListTags
