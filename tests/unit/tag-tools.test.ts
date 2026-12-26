import { Left, Right } from "functype"
import { beforeEach, describe, expect, it, vi } from "vitest"

import JoplinAPIClient, { JoplinRequestError } from "../../src/lib/joplin-api-client.js"
import CreateNote from "../../src/lib/tools/create-note.js"
import EditNoteTags from "../../src/lib/tools/edit-note-tags.js"
import ListTags from "../../src/lib/tools/list-tags.js"
import ReadNote from "../../src/lib/tools/read-note.js"

const mockApiClient = {
  get: vi.fn(),
  post: vi.fn(),
  delete: vi.fn(),
  getAllItems: vi.fn(),
}

vi.mock("../../src/lib/joplin-api-client.js", async function (importOriginal) {
  return {
    ...(await importOriginal<typeof import("../../src/lib/joplin-api-client.js")>()),
    default: vi.fn(function () {
      return mockApiClient
    }),
  }
})

const NOTE_ID = "58a0a29f68bc4141b49c99f5d367638a"

describe("Tag tools", () => {
  let client: JoplinAPIClient

  beforeEach(() => {
    vi.clearAllMocks()
    client = new JoplinAPIClient({ token: "test-token" })
  })

  describe("ListTags", () => {
    it("lists tag names sorted", async () => {
      mockApiClient.getAllItems.mockResolvedValue(
        Right([
          { id: "t2", title: "next" },
          { id: "t1", title: "inbox" },
        ]),
      )
      const result = await new ListTags(client).call()
      expect(mockApiClient.getAllItems).toHaveBeenCalledWith("/tags", expect.anything())
      expect(result.indexOf("- inbox")).toBeLessThan(result.indexOf("- next"))
    })

    it("says so when there are no tags", async () => {
      mockApiClient.getAllItems.mockResolvedValue(Right([]))
      expect(await new ListTags(client).call()).toContain("No tags")
    })
  })

  describe("EditNoteTags", () => {
    beforeEach(() => mockApiClient.get.mockResolvedValue(Right({ id: NOTE_ID })))

    it("creates no tag when the note does not exist", async () => {
      mockApiClient.get.mockResolvedValue(Left(new JoplinRequestError("Not found", `/notes/${NOTE_ID}`, 404)))
      await expect(new EditNoteTags(client).call({ note_id: NOTE_ID, add: ["new"] })).rejects.toThrow("not found")
      expect(mockApiClient.post).not.toHaveBeenCalled()
    })

    it("adds an existing tag, creates a missing one, and removes one", async () => {
      mockApiClient.getAllItems.mockImplementation((path: string) =>
        Promise.resolve(
          Right(
            path === "/tags"
              ? [
                  { id: "t1", title: "inbox" },
                  { id: "t2", title: "next" },
                ]
              : [{ id: "t1", title: "inbox" }],
          ),
        ),
      )
      mockApiClient.post.mockImplementation((path: string) =>
        Promise.resolve(Right(path === "/tags" ? { id: "t3", title: "novo" } : {})),
      )
      mockApiClient.delete.mockResolvedValue(Right(""))

      const result = await new EditNoteTags(client).call({
        note_id: NOTE_ID,
        add: ["Next", "novo"],
        remove: ["INBOX"],
      })

      expect(mockApiClient.post).toHaveBeenCalledWith("/tags", { title: "novo" })
      expect(mockApiClient.post).toHaveBeenCalledWith("/tags/t2/notes", { id: NOTE_ID })
      expect(mockApiClient.post).toHaveBeenCalledWith("/tags/t3/notes", { id: NOTE_ID })
      expect(mockApiClient.delete).toHaveBeenCalledWith(`/tags/t1/notes/${NOTE_ID}`)
      expect(result).toContain("Added: next, novo")
      expect(result).toContain("Removed: inbox")
    })

    it("does nothing for a tag the note already has", async () => {
      mockApiClient.getAllItems.mockResolvedValue(Right([{ id: "t1", title: "inbox" }]))
      const result = await new EditNoteTags(client).call({ note_id: NOTE_ID, add: ["inbox"] })
      expect(mockApiClient.post).not.toHaveBeenCalled()
      expect(result).toContain("Nothing to change")
    })

    it("asks for something to do when add and remove are empty", async () => {
      const result = await new EditNoteTags(client).call({ note_id: NOTE_ID })
      expect(result).toContain("at least one tag")
    })

    it("rejects an invalid note id", async () => {
      const result = await new EditNoteTags(client).call({ note_id: "x", add: ["a"] })
      expect(result).toContain("does not appear to be a valid note ID")
    })
  })

  describe("CreateNote with tags", () => {
    it("applies tags after creating the note", async () => {
      mockApiClient.post.mockImplementation((path: string) => {
        if (path === "/notes") {
          return Promise.resolve(
            Right({ id: NOTE_ID, title: "N", created_time: 1, updated_time: 1, is_todo: false, parent_id: undefined }),
          )
        }
        return Promise.resolve(Right(path === "/tags" ? { id: "t9", title: "next" } : {}))
      })
      mockApiClient.getAllItems.mockResolvedValue(Right([]))

      const result = await new CreateNote(client).call({ title: "N", tags: ["Next"] })

      expect(mockApiClient.post).toHaveBeenCalledWith("/notes", { title: "N" })
      expect(mockApiClient.post).toHaveBeenCalledWith("/tags/t9/notes", { id: NOTE_ID })
      expect(result).toContain("Tags: next")
    })

    it("still reports the note as created when tagging fails", async () => {
      mockApiClient.post.mockImplementation((path: string) =>
        Promise.resolve(
          path === "/notes"
            ? Right({ id: NOTE_ID, title: "N", created_time: 1, updated_time: 1, is_todo: false })
            : Left(new Error("boom")),
        ),
      )
      mockApiClient.getAllItems.mockResolvedValue(Right([]))

      const result = await new CreateNote(client).call({ title: "N", tags: ["x"] })
      expect(result).toContain("Successfully created note")
      expect(result).toContain("FAILED to apply tags")
    })
  })

  describe("ReadNote", () => {
    it("shows the note's tags", async () => {
      mockApiClient.get.mockResolvedValue(
        Right({ id: NOTE_ID, title: "N", body: "b", created_time: 1, updated_time: 1, is_todo: false }),
      )
      mockApiClient.getAllItems.mockResolvedValue(
        Right([
          { id: "t1", title: "inbox" },
          { id: "t2", title: "next" },
        ]),
      )
      const result = await new ReadNote(client).call(NOTE_ID)
      expect(result).toContain("Tags: inbox, next")
    })
  })
})
