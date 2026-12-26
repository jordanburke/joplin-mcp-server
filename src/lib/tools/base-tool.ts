import { type Either } from "functype"

import type JoplinAPIClient from "../joplin-api-client.js"

/**
 * Thrown by tools to signal an operation failure that should surface to the
 * caller (and the LLM agent) as an MCP error response (isError: true), rather
 * than being silently returned as a "successful" text result.
 */
class ToolError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "ToolError"
  }
}

/**
 * Extract a Joplin-style error message from an API response body. Joplin can
 * return HTTP 200 with `{ error: "..." }` (or `{ error: ..., code: ... }`)
 * when an operation fails — without this check the tool would treat the
 * malformed payload as a success.
 */
const extractJoplinErrorMessage = (data: unknown): string | undefined => {
  if (data !== null && typeof data === "object" && "error" in data) {
    const err = (data as { error: unknown }).error
    if (typeof err === "string" && err.length > 0) return err
  }
  return undefined
}

type JoplinFolder = {
  id: string
  title: string
  parent_id?: string
}

type JoplinNote = {
  id: string
  title: string
  body?: string
  parent_id?: string
  created_time: number
  updated_time: number
  is_todo: boolean
  todo_completed?: boolean
  todo_due?: number
}

abstract class BaseTool {
  protected apiClient: JoplinAPIClient

  constructor(apiClient: JoplinAPIClient) {
    this.apiClient = apiClient
  }

  abstract call(...args: unknown[]): Promise<string>

  protected formatError(error: unknown, context: string): string {
    process.stderr.write(`${context} error: ${error}\n`)
    const message = error instanceof Error ? error.message : "Unknown error"
    return `Error ${context.toLowerCase()}: ${message}`
  }

  protected validateId(id: string, type: "note" | "notebook"): string | null {
    if (!id) {
      return `Please provide a ${type} ID. Example: ${type === "note" ? "read_note" : "read_notebook"} ${type}_id="your-${type}-id"`
    }

    if (id.length < 10 || !id.match(/[a-f0-9]/i)) {
      const searchHint = type === "note" ? "search_notes" : "list_notebooks"
      return `Error: "${id}" does not appear to be a valid ${type} ID. \n\n${type.charAt(0).toUpperCase() + type.slice(1)} IDs are long alphanumeric strings like "58a0a29f68bc4141b49c99f5d367638a".\n\nUse ${searchHint} to ${type === "note" ? "find notes" : "see all available notebooks"} and their IDs.`
    }

    return null
  }

  protected unwrap<T>(result: Either<Error, T>): T {
    return result.fold(
      (err) => {
        throw err
      },
      (val) => val,
    )
  }

  /**
   * Follow Joplin's pages (100 items each) from the first one, until there are no more or `limit` is reached.
   * `has_more` on the result says whether items were left out. A malformed first page is returned as it is.
   */
  protected async collectPages<T, P extends { items: T[]; has_more?: boolean }>(
    fetchPage: (page: number) => Promise<P>,
    limit: number = Number.POSITIVE_INFINITY,
  ): Promise<P> {
    const first = await fetchPage(1)
    if (!Array.isArray(first?.items)) return first

    const follow = async (page: number, items: T[], more: boolean): Promise<P> => {
      if (!more || items.length >= limit) {
        return { ...first, items: items.slice(0, limit), has_more: more || items.length > limit }
      }
      const next = await fetchPage(page)
      if (!Array.isArray(next?.items)) throw new ToolError(`Joplin API returned an unexpected page ${page}.`)
      return follow(page + 1, [...items, ...next.items], next.has_more === true)
    }
    return follow(2, first.items, first.has_more === true)
  }

  protected formatDate(timestamp: number): string {
    return new Date(timestamp).toLocaleString()
  }
}

export default BaseTool
export { extractJoplinErrorMessage, ToolError }
export type { JoplinFolder, JoplinNote }
