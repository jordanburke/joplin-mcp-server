import { Set } from "functype"

import type JoplinAPIClient from "../joplin-api-client.js"
import { extractJoplinErrorMessage, ToolError } from "./base-tool.js"

type JoplinTag = {
  id: string
  title: string
}

/** Joplin stores tag titles in lowercase, so lookups compare them that way. */
const normalizeTag = (title: string): string => title.trim().toLowerCase()

/** Unique, non-empty, normalized tag names, in the order they were given. */
const cleanTagNames = (names: readonly string[] | undefined): string[] => [
  ...Set.of(...(names ?? []).map(normalizeTag).filter((n) => n.length > 0)),
]

const listAllTags = async (api: JoplinAPIClient): Promise<JoplinTag[]> => {
  const result = await api.getAllItems<JoplinTag>("/tags", { query: { fields: "id,title", limit: 100 } })
  return result.fold(
    (err) => {
      throw err
    },
    (tags) => tags,
  )
}

const getNoteTags = async (api: JoplinAPIClient, noteId: string): Promise<JoplinTag[]> => {
  const result = await api.getAllItems<JoplinTag>(`/notes/${noteId}/tags`, {
    query: { fields: "id,title", limit: 100 },
  })
  return result.fold(
    (err) => {
      throw err
    },
    (tags) => tags,
  )
}

/** Finds a tag by name, creating it when it does not exist. `known` is a tag list already fetched. */
const ensureTag = async (api: JoplinAPIClient, name: string, known: JoplinTag[]): Promise<JoplinTag> => {
  const existing = known.find((t) => normalizeTag(t.title) === name)
  if (existing) return existing
  const created = (await api.post<JoplinTag>("/tags", { title: name })).fold(
    (err) => {
      throw err
    },
    (tag) => tag,
  )
  const error = extractJoplinErrorMessage(created)
  if (error !== undefined) throw new ToolError(`Failed to create tag "${name}": ${error}`)
  if (!created?.id) throw new ToolError(`Failed to create tag "${name}": Joplin returned no tag id.`)
  known.push(created)
  return created
}

const attachTag = async (api: JoplinAPIClient, tagId: string, noteId: string): Promise<void> => {
  const result = (await api.post<unknown>(`/tags/${tagId}/notes`, { id: noteId })).fold(
    (err) => {
      throw err
    },
    (data) => data,
  )
  const error = extractJoplinErrorMessage(result)
  if (error !== undefined) throw new ToolError(`Failed to tag note "${noteId}": ${error}`)
}

const detachTag = async (api: JoplinAPIClient, tagId: string, noteId: string): Promise<void> => {
  const result = (await api.delete<unknown>(`/tags/${tagId}/notes/${noteId}`)).fold(
    (err) => {
      throw err
    },
    (data) => data,
  )
  const error = extractJoplinErrorMessage(result)
  if (error !== undefined) throw new ToolError(`Failed to untag note "${noteId}": ${error}`)
}

/** The tags of a note as a display line, or "(none)". Never throws: a note is still readable without its tags. */
const formatNoteTags = async (api: JoplinAPIClient, noteId: string): Promise<string> => {
  try {
    const tags = await getNoteTags(api, noteId)
    return tags.length > 0 ? tags.map((t) => t.title).join(", ") : "(none)"
  } catch (err: unknown) {
    process.stderr.write(`Error fetching tags for note ${noteId}: ${err}\n`)
    return "(unavailable)"
  }
}

export { attachTag, cleanTagNames, detachTag, ensureTag, formatNoteTags, getNoteTags, listAllTags, normalizeTag }
export type { JoplinTag }
