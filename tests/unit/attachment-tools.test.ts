import { Left, Right } from "functype"
import { beforeEach, describe, expect, it, vi } from "vitest"

import JoplinAPIClient from "../../src/lib/joplin-api-client.js"
import { isPrivateAddress } from "../../src/lib/remote-file.js"
import { mimeFromFilename } from "../../src/lib/tools/attachment-helpers.js"
import AttachFile from "../../src/lib/tools/attach-file.js"
import DownloadAttachment from "../../src/lib/tools/download-attachment.js"
import ListNoteAttachments from "../../src/lib/tools/list-note-attachments.js"

const mockApiClient = {
  get: vi.fn(),
  put: vi.fn(),
  getAllItems: vi.fn(),
  getBinary: vi.fn(),
  postFile: vi.fn(),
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
const RES_ID = "92b33716502a4b34acba715cc6101617"

describe("Attachment tools", () => {
  let client: JoplinAPIClient

  beforeEach(() => {
    vi.clearAllMocks()
    client = new JoplinAPIClient({ token: "test-token" })
  })

  it("lists a note's attachments", async () => {
    mockApiClient.getAllItems.mockResolvedValue(
      Right([{ id: RES_ID, title: "t", filename: "ticket.pdf", mime: "application/pdf", size: 2048 }]),
    )
    const result = await new ListNoteAttachments(client).call(NOTE_ID)
    expect(mockApiClient.getAllItems).toHaveBeenCalledWith(`/notes/${NOTE_ID}/resources`, expect.anything())
    expect(result).toContain("ticket.pdf")
    expect(result).toContain(RES_ID)
  })

  it("says so when a note has no attachments", async () => {
    mockApiClient.getAllItems.mockResolvedValue(Right([]))
    expect(await new ListNoteAttachments(client).call(NOTE_ID)).toContain("no attachments")
  })

  it("downloads an image as an image part", async () => {
    mockApiClient.get.mockResolvedValue(Right({ id: RES_ID, filename: "a.png", mime: "image/png", size: 3 }))
    mockApiClient.getBinary.mockResolvedValue(Right({ data: new Uint8Array([1, 2, 3]), mime: "image/png" }))
    const result = await new DownloadAttachment(client).read(RES_ID)
    expect(result.images).toEqual([{ data: "AQID", mimeType: "image/png" }])
  })

  it("downloads a text file as text", async () => {
    mockApiClient.get.mockResolvedValue(Right({ id: RES_ID, filename: "a.txt", mime: "text/plain", size: 5 }))
    mockApiClient.getBinary.mockResolvedValue(Right({ data: new TextEncoder().encode("olá!"), mime: "text/plain" }))
    const result = await new DownloadAttachment(client).read(RES_ID)
    expect(result.text).toContain("olá!")
    expect(result.images).toEqual([])
  })

  it("rejects a malformed attachment ID", async () => {
    await expect(new DownloadAttachment(client).read("nope")).rejects.toThrow("does not look like an attachment ID")
  })

  it("attaches base64 data and appends a link to the note", async () => {
    mockApiClient.get.mockResolvedValue(Right({ id: NOTE_ID, title: "Aquário", body: "texto" }))
    mockApiClient.postFile.mockResolvedValue(Right({ id: RES_ID }))
    mockApiClient.put.mockResolvedValue(Right({}))
    const result = await new AttachFile(client).call({
      note_id: NOTE_ID,
      filename: "ingresso.pdf",
      data_base64: Buffer.from("%PDF-1.4").toString("base64"),
    })
    expect(mockApiClient.postFile).toHaveBeenCalledWith(
      "/resources",
      expect.objectContaining({ filename: "ingresso.pdf", mime: "application/pdf" }),
      expect.objectContaining({ filename: "ingresso.pdf" }),
    )
    expect(mockApiClient.put).toHaveBeenCalledWith(`/notes/${NOTE_ID}`, {
      body: `texto\n\n[ingresso.pdf](:/${RES_ID})`,
    })
    expect(result).toContain(RES_ID)
  })

  it("embeds an image with the image syntax", async () => {
    mockApiClient.get.mockResolvedValue(Right({ id: NOTE_ID, title: "n", body: "" }))
    mockApiClient.postFile.mockResolvedValue(Right({ id: RES_ID }))
    mockApiClient.put.mockResolvedValue(Right({}))
    await new AttachFile(client).call({ note_id: NOTE_ID, filename: "f.png", data_base64: "AQID" })
    expect(mockApiClient.put).toHaveBeenCalledWith(`/notes/${NOTE_ID}`, { body: `![f.png](:/${RES_ID})` })
  })

  it("keeps edits made to the note while the file was uploading", async () => {
    mockApiClient.get
      .mockResolvedValueOnce(Right({ id: NOTE_ID, title: "n", body: "old" }))
      .mockResolvedValueOnce(Right({ id: NOTE_ID, title: "n", body: "edited meanwhile" }))
    mockApiClient.postFile.mockResolvedValue(Right({ id: RES_ID }))
    mockApiClient.put.mockResolvedValue(Right({}))
    await new AttachFile(client).call({ note_id: NOTE_ID, filename: "a.txt", data_base64: "AQID" })
    expect(mockApiClient.put).toHaveBeenCalledWith(`/notes/${NOTE_ID}`, {
      body: `edited meanwhile\n\n[a.txt](:/${RES_ID})`,
    })
  })

  it("does not write the note when its text cannot be read", async () => {
    mockApiClient.get.mockResolvedValue(Right({ error: "locked" }))
    mockApiClient.postFile.mockResolvedValue(Right({ id: RES_ID }))
    await expect(
      new AttachFile(client).call({ note_id: NOTE_ID, filename: "a.txt", data_base64: "AQID" }),
    ).rejects.toThrow("The note was not changed")
    expect(mockApiClient.put).not.toHaveBeenCalled()
  })

  it("requires exactly one source", async () => {
    await expect(new AttachFile(client).call({ note_id: NOTE_ID, filename: "x.txt" })).rejects.toThrow("exactly one")
  })

  it("refuses a private URL", async () => {
    mockApiClient.get.mockResolvedValue(Right({ id: NOTE_ID, title: "n", body: "" }))
    await expect(
      new AttachFile(client).call({ note_id: NOTE_ID, source_url: "http://127.0.0.1:41184/ping" }),
    ).rejects.toThrow("private or local")
    expect(mockApiClient.postFile).not.toHaveBeenCalled()
  })

  it("reports a Joplin failure when uploading", async () => {
    mockApiClient.get.mockResolvedValue(Right({ id: NOTE_ID, title: "n", body: "" }))
    mockApiClient.postFile.mockResolvedValue(Left(new Error("boom")))
    await expect(
      new AttachFile(client).call({ note_id: NOTE_ID, filename: "x.txt", data_base64: "AQID" }),
    ).rejects.toThrow("Failed to attach file: boom")
  })
})

describe("attachment helpers", () => {
  it("classifies private addresses", () => {
    for (const a of [
      "127.0.0.1",
      "10.0.0.5",
      "192.168.1.1",
      "172.16.0.1",
      "169.254.169.254",
      "100.64.0.1",
      "::1",
      "fd00::1",
      "::ffff:10.0.0.1",
      "::ffff:7f00:1",
      "64:ff9b::7f00:1",
      "2002:7f00:1::",
      "::",
      "fe80::1",
      "not-an-address",
    ]) {
      expect(isPrivateAddress(a)).toBe(true)
    }
    for (const a of ["8.8.8.8", "1.1.1.1", "172.32.0.1", "2606:4700:4700::1111"])
      expect(isPrivateAddress(a)).toBe(false)
  })

  it("guesses a MIME type from the extension", () => {
    expect(mimeFromFilename("Ticket.PDF")).toBe("application/pdf")
    expect(mimeFromFilename("noext")).toBeUndefined()
  })
})
