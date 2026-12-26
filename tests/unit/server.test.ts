import { readFileSync } from "node:fs"

import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { ToolError } from "../../src/lib/tools/index.js"

const manager: Record<string, ReturnType<typeof vi.fn>> = {
  listNotebooks: vi.fn(),
  readNote: vi.fn(),
  searchNotes: vi.fn(),
  downloadAttachment: vi.fn(),
}

vi.stubGlobal("__VERSION__", "9.9.9")

const { createJoplinServer } = await import("../../src/server.js")

const MCP_URL = new URL("http://joplin.test/mcp")

const EXPECTED_TOOLS = [
  "attach_file",
  "create_folder",
  "create_note",
  "delete_folder",
  "delete_note",
  "download_attachment",
  "edit_folder",
  "edit_note",
  "edit_note_tags",
  "list_note_attachments",
  "list_notebooks",
  "list_tags",
  "read_multinote",
  "read_note",
  "read_notebook",
  "search_notes",
  "sync",
]

type TextResult = { content: Array<{ type: string; text?: string }>; isError?: boolean }

describe("Joplin MCP server (somamcp)", () => {
  let server: ReturnType<typeof createJoplinServer>
  let client: Client

  beforeEach(async () => {
    vi.clearAllMocks()
    server = createJoplinServer(manager as unknown as Parameters<typeof createJoplinServer>[0])
    client = new Client({ name: "test", version: "1.0.0" })
    await client.connect(
      new StreamableHTTPClientTransport(MCP_URL, {
        fetch: (input, init) => server.fetch(new Request(input, init)),
      }),
    )
  })

  afterEach(async () => {
    await client.close()
  })

  it("lists the 17 Joplin tools, without somamcp's info tool", async () => {
    const { tools } = await client.listTools()
    expect(tools.map((t) => t.name).sort()).toEqual(EXPECTED_TOOLS)
  })

  it("lists the same tools in the Claude Desktop manifest", () => {
    const manifest = JSON.parse(readFileSync("manifest.json", "utf8")) as { tools: { name: string }[] }
    expect(manifest.tools.map((t) => t.name).sort()).toEqual(EXPECTED_TOOLS)
  })

  it("returns a downloaded attachment as text plus image parts", async () => {
    manager.downloadAttachment.mockResolvedValue({
      text: "Attachment: scan.pdf",
      images: [{ data: "AAAA", mimeType: "image/png" }],
    })

    const result = (await client.callTool({
      name: "download_attachment",
      arguments: { attachment_id: "92b33716502a4b34acba715cc6101617" },
    })) as TextResult

    expect(manager.downloadAttachment).toHaveBeenCalledWith("92b33716502a4b34acba715cc6101617")
    expect(result.content).toEqual([
      { type: "text", text: "Attachment: scan.pdf" },
      { type: "image", data: "AAAA", mimeType: "image/png" },
    ])
  })

  it("passes tool arguments through and returns the tool's text", async () => {
    manager.searchNotes.mockResolvedValue("Found 1 note")

    const result = (await client.callTool({
      name: "search_notes",
      arguments: { query: "kale", limit: 5 },
    })) as TextResult

    expect(manager.searchNotes).toHaveBeenCalledWith("kale", 5)
    expect(result.isError).toBeFalsy()
    expect(result.content).toEqual([{ type: "text", text: "Found 1 note" }])
  })

  it("returns a ToolError as an isError execution failure carrying the tool's message verbatim", async () => {
    manager.readNote.mockRejectedValue(new ToolError('Note with ID "abc" not found.'))

    const result = (await client.callTool({ name: "read_note", arguments: { note_id: "abc" } })) as TextResult

    expect(result.isError).toBe(true)
    // somamcp sends errors as a JSON envelope; a UserError with no suggestions keeps only the message.
    expect(JSON.parse(result.content[0]?.text ?? "")).toEqual({
      errorCategory: "execution",
      message: 'Note with ID "abc" not found.',
      relatedState: { toolName: "read_note" },
    })
  })

  it("rejects missing required arguments before calling the manager", async () => {
    const result = (await client.callTool({ name: "read_note", arguments: {} })) as TextResult

    expect(result.isError).toBe(true)
    expect(manager.readNote).not.toHaveBeenCalled()
  })

  it("accepts a request body over 4 MiB, such as a note with an inline image", async () => {
    manager.createNote = vi.fn().mockResolvedValue("created")
    const image = `data:image/png;base64,${"A".repeat(5 * 1024 * 1024)}`

    const result = (await client.callTool({ name: "create_note", arguments: { image_data_url: image } })) as TextResult

    expect(result.isError).toBeFalsy()
    expect(manager.createNote).toHaveBeenCalled()
  })

  it("answers the public health probe", async () => {
    const response = await server.fetch(new Request("http://joplin.test/health"))
    expect(response.status).toBe(200)
  })
})
