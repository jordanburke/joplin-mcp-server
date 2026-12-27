import { Either } from "functype"

import JoplinAPIClient from "./lib/joplin-api-client.js"
import type { JoplinSidecar } from "./lib/joplin-sidecar.js"
import type { AttachFileOptions } from "./lib/tools/attach-file.js"
import type { AttachmentContent } from "./lib/tools/download-attachment.js"
import {
  AttachFile,
  CreateFolder,
  CreateNote,
  DeleteFolder,
  DeleteNote,
  DownloadAttachment,
  EditFolder,
  EditNote,
  EditNoteTags,
  ListNoteAttachments,
  ListNotebooks,
  ListTags,
  ReadMultiNote,
  ReadNote,
  ReadNotebook,
  SearchNotes,
  ToolError,
} from "./lib/tools/index.js"

export type JoplinServerConfig = {
  host: string
  port: number
  token: string
  sidecar?: JoplinSidecar
}

export class JoplinServerManager {
  private apiClient: JoplinAPIClient
  private config: JoplinServerConfig
  private connected: boolean = false
  private tools: {
    listNotebooks: ListNotebooks
    searchNotes: SearchNotes
    readNotebook: ReadNotebook
    readNote: ReadNote
    readMultiNote: ReadMultiNote
    createNote: CreateNote
    createFolder: CreateFolder
    editNote: EditNote
    editFolder: EditFolder
    deleteNote: DeleteNote
    deleteFolder: DeleteFolder
    listTags: ListTags
    editNoteTags: EditNoteTags
    listNoteAttachments: ListNoteAttachments
    downloadAttachment: DownloadAttachment
    attachFile: AttachFile
  }

  constructor(config: JoplinServerConfig) {
    this.config = config
    this.apiClient = new JoplinAPIClient({
      host: config.host,
      port: config.port,
      token: config.token,
    })

    this.tools = {
      listNotebooks: new ListNotebooks(this.apiClient),
      searchNotes: new SearchNotes(this.apiClient),
      readNotebook: new ReadNotebook(this.apiClient),
      readNote: new ReadNote(this.apiClient),
      readMultiNote: new ReadMultiNote(this.apiClient),
      createNote: new CreateNote(this.apiClient),
      createFolder: new CreateFolder(this.apiClient),
      editNote: new EditNote(this.apiClient),
      editFolder: new EditFolder(this.apiClient),
      deleteNote: new DeleteNote(this.apiClient),
      deleteFolder: new DeleteFolder(this.apiClient),
      listTags: new ListTags(this.apiClient),
      editNoteTags: new EditNoteTags(this.apiClient),
      listNoteAttachments: new ListNoteAttachments(this.apiClient),
      downloadAttachment: new DownloadAttachment(this.apiClient),
      attachFile: new AttachFile(this.apiClient),
    }
  }

  async ensureConnected(): Promise<void> {
    if (this.connected) {
      const result = await this.apiClient.serviceAvailable()
      if (Either.isRight(result)) return
      this.connected = false
    }

    const available = await this.apiClient.serviceAvailable()
    if (Either.isRight(available)) {
      this.connected = true
      process.stderr.write(`Connected to Joplin at ${this.config.host}:${this.config.port}\n`)
      return
    }

    // If sidecar exists, try starting it
    if (this.config.sidecar) {
      process.stderr.write("Joplin not available, starting sidecar...\n")
      const startResult = await this.config.sidecar.start()
      if (Either.isLeft(startResult)) {
        const error = startResult.fold(
          (e) => e,
          () => null as never,
        )
        throw new ToolError(`Sidecar failed [${error.code}]: ${error.message}`)
      }
      const retryAvailable = await this.apiClient.serviceAvailable()
      if (Either.isRight(retryAvailable)) {
        this.connected = true
        process.stderr.write(`Connected to Joplin via sidecar at ${this.config.host}:${this.config.port}\n`)
        return
      }
    }

    // A ToolError, because the agent can act on it: it is the user's setup, not a bug in this server.
    throw new ToolError(
      `Joplin is not available at ${this.config.host}:${this.config.port}. ` +
        `Please ensure Joplin is running or configure a sidecar.`,
    )
  }

  // Tool execution methods
  async listNotebooks(): Promise<string> {
    await this.ensureConnected()
    return await this.tools.listNotebooks.call()
  }

  async searchNotes(query: string, limit?: number): Promise<string> {
    await this.ensureConnected()
    return await this.tools.searchNotes.call(query, limit)
  }

  async readNotebook(notebookId: string): Promise<string> {
    await this.ensureConnected()
    return await this.tools.readNotebook.call(notebookId)
  }

  async readNote(noteId: string): Promise<string> {
    await this.ensureConnected()
    return await this.tools.readNote.call(noteId)
  }

  async readMultiNote(noteIds: string[]): Promise<string> {
    await this.ensureConnected()
    return await this.tools.readMultiNote.call(noteIds)
  }

  async createNote(params: {
    title?: string | undefined
    body?: string | undefined
    body_html?: string | undefined
    parent_id?: string | undefined
    is_todo?: boolean | undefined
    image_data_url?: string | undefined
    tags?: string[] | undefined
  }): Promise<string> {
    await this.ensureConnected()
    return await this.tools.createNote.call(params)
  }

  async createFolder(params: { title: string; parent_id?: string | undefined }): Promise<string> {
    await this.ensureConnected()
    return await this.tools.createFolder.call(params)
  }

  async editNote(params: {
    note_id: string
    title?: string | undefined
    body?: string | undefined
    body_html?: string | undefined
    parent_id?: string | undefined
    is_todo?: boolean | undefined
    todo_completed?: boolean | undefined
    todo_due?: number | undefined
  }): Promise<string> {
    await this.ensureConnected()
    return await this.tools.editNote.call(params)
  }

  async editFolder(params: {
    folder_id: string
    title?: string | undefined
    parent_id?: string | undefined
  }): Promise<string> {
    await this.ensureConnected()
    return await this.tools.editFolder.call(params)
  }

  async deleteNote(params: { note_id: string; confirm?: boolean | undefined }): Promise<string> {
    await this.ensureConnected()
    return await this.tools.deleteNote.call(params)
  }

  async deleteFolder(params: {
    folder_id: string
    confirm?: boolean | undefined
    force?: boolean | undefined
  }): Promise<string> {
    await this.ensureConnected()
    return await this.tools.deleteFolder.call(params)
  }

  async listTags(): Promise<string> {
    await this.ensureConnected()
    return await this.tools.listTags.call()
  }

  async editNoteTags(params: {
    note_id: string
    add?: string[] | undefined
    remove?: string[] | undefined
  }): Promise<string> {
    await this.ensureConnected()
    return await this.tools.editNoteTags.call(params)
  }

  async listNoteAttachments(noteId: string): Promise<string> {
    await this.ensureConnected()
    return await this.tools.listNoteAttachments.call(noteId)
  }

  async downloadAttachment(resourceId: string): Promise<AttachmentContent> {
    await this.ensureConnected()
    return await this.tools.downloadAttachment.read(resourceId)
  }

  async attachFile(params: AttachFileOptions): Promise<string> {
    await this.ensureConnected()
    return await this.tools.attachFile.call(params)
  }

  async sync(): Promise<string> {
    await this.ensureConnected()
    const desktopWarning = this.config.sidecar?.isDesktopDetected()
      ? "\n\nNote: Joplin Desktop is also running. The sidecar and Desktop use separate databases. " +
        "Notes sync between them only if both are configured with the same sync target."
      : ""

    // Sidecar mode: the clipper server does not sync on its own, so drive a real
    // sync through the CLI (stop server, sync, restart).
    if (this.config.sidecar) {
      const result = await this.config.sidecar.sync()
      // Re-validate the connection after the stop/restart. The restart reclaims the
      // same freed port, so the existing client keeps working.
      this.connected = false
      await this.ensureConnected()
      return result.fold(
        (error) => `Sync failed: ${error.message}${desktopWarning}`,
        (summary) => `Sync complete. ${summary}${desktopWarning}`,
      )
    }

    // External mode (connected to e.g. Joplin Desktop): trigger via the REST API.
    const result = await this.apiClient.post<Record<string, unknown>>("/services/sync", { action: "start" })
    return result.fold(
      (error) => {
        const msg = error.message || String(error)
        if (msg.includes("404") || msg.includes("No action API") || msg.includes("No such service")) {
          return `On-demand sync is not available on this Joplin instance.${desktopWarning}`
        }
        return `Sync failed: ${msg}${desktopWarning}`
      },
      () => `Sync triggered successfully.${desktopWarning}`,
    )
  }
}

export function initializeJoplinManager(config: JoplinServerConfig): JoplinServerManager {
  return new JoplinServerManager(config)
}
